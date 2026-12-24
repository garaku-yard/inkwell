/** Desktop vault file-sync engine (path-keyed).
 *
 *  Vault notes are real files on disk (markdown + attachments), not the UUID rows
 *  the DB engine in ./sync handles — so they need their own engine keyed by
 *  vault-relative path. A sync walks the vault and compares size + mtime with
 *  the per-file MANIFEST (vault_manifest: path → hash at last sync, the common
 *  base). Only files that differ are read and hashed, one batch at a time and
 *  only once the server answers, to find what was created / modified / deleted
 *  locally. Only changed files are pushed; the server (apply-then-pull-by-path,
 *  last-sync-wins, server clock) returns the delta since the cursor, paginated.
 *  Pulled files are applied to disk and the manifest is advanced. Because the
 *  manifest records the hash of every file we write, the filesystem watcher
 *  firing on our own applied writes never looks like a fresh local edit (the
 *  file-world echo guard). Conflicts resolve last-sync-wins; an UNSYNCED local
 *  edit is never overwritten by an apply (it's pushed and wins next round). See
 *  SYNC_DESIGN.md ("vault file sync").
 *
 *  This module owns no sync_state I/O — ./sync wraps runVaultSync with status,
 *  cursor, and last_synced_at bookkeeping, so the dependency stays one-way. */

import { exists, mkdir, readFile, remove, stat, writeFile } from "@tauri-apps/plugin-fs"

import { apiClient } from "@/lib/api"
import { allowFsDir } from "@/lib/tauri-scope"
import { getDb, now } from "./shared"
import { joinPath, normaliseRelPath, vault, walkVaultFiles } from "./vault"
import { pushProject, toTs, type Row, type Ts } from "./sync-mappers"

// ─── tuning ──────────────────────────────────────────────────────────────────

/** These budgets exist to keep every request under the transport's ceiling,
 *  which is `grpclimits.MaxMessageBytes` = 32 MiB (server/pkg/grpclimits).
 *
 *  That number used to be a fiction: nothing configured gRPC at all, so the real
 *  cap was grpc-go's 4 MiB default and any vault with more than 4 MiB of changed
 *  files could never sync — every retry rebuilt the same oversized message and
 *  failed identically (Orbit #151). The ceiling is now actually set, so these
 *  budgets mean what they say. Raising any of them requires raising it too:
 *  batching always emits at least one file, so a lone MAX_PUSH_FILE_BYTES file
 *  has to fit on its own. */
const MAX_PUSH_FILE_BYTES = 20 * 1024 * 1024
/** Per-push-batch budgets — many changed files are split across requests so no
 *  single push exceeds the ceiling above. */
const PUSH_BATCH_MAX_FILES = 150
const PUSH_BATCH_MAX_BYTES = 12 * 1024 * 1024
/** Backstop against a runaway push/pull loop. */
const MAX_ROUNDS = 1000

// ─── wire types ────────────────────────────────────────────────────────────────

/** A vault file on the wire (protojson). content is base64 (proto `bytes`). */
interface WireFile {
  path: string
  content?: string
  content_hash?: string
  updated_at?: Ts
  deleted_at?: Ts
}
interface VaultSyncResponse {
  files?: WireFile[]
  cursor?: unknown
  has_more?: boolean
}

/** A file that may need pushing. Its content is not read yet: only one batch of
 *  files is ever held in memory. */
type Candidate =
  | { path: string; deleted: true }
  | { path: string; deleted: false; abs: string }

/** A locally-changed file ready to push. `bytes` is null for a deletion.
 *  mtime/size are the on-disk stats recorded into the manifest so the next sync
 *  can skip re-hashing this file when they're unchanged. */
interface PushItem {
  path: string
  bytes: Uint8Array | null
  hash: string
  mtime: string
  size: number
}

/** A manifest row: the content hash plus the mtime/size last seen, for the
 *  stat-based fast-path (skip re-hashing when mtime+size are unchanged). */
interface ManifestEntry {
  hash: string
  mtime: string
  size: number
}

// ─── byte / hash helpers ───────────────────────────────────────────────────────

function bytesToB64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Cast around the lib.dom BufferSource generic-variance quirk (Uint8Array<
  // ArrayBufferLike> vs ArrayBufferView<ArrayBuffer>); a Uint8Array is a valid
  // digest input at runtime.
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource)
  const arr = new Uint8Array(digest)
  let s = ""
  for (let i = 0; i < arr.length; i++) s += arr[i].toString(16).padStart(2, "0")
  return s
}

// ─── filesystem walk (all non-hidden files, not just .md) ──────────────────────

/** The walk lives in ./vault so the folder picker's warning and this engine
 *  agree on what the vault contains — see walkVaultFiles. */
const walkAllFiles = walkVaultFiles

const isMarkdown = (rel: string) => rel.toLowerCase().endsWith(".md")

// ─── manifest (vault_manifest: path → hash at last successful sync) ─────────────

type DB = Awaited<ReturnType<typeof getDb>>

async function loadManifest(db: DB, projectId: string): Promise<Map<string, ManifestEntry>> {
  const rows = await db.select<Array<{ path: string; synced_hash: string; mtime: string; size: number }>>(
    "SELECT path, synced_hash, mtime, size FROM vault_manifest WHERE project_id = ?",
    [projectId],
  )
  return new Map(rows.map((r) => [r.path, { hash: r.synced_hash, mtime: r.mtime, size: r.size }]))
}

async function setManifest(
  db: DB,
  map: Map<string, ManifestEntry>,
  projectId: string,
  path: string,
  entry: ManifestEntry,
): Promise<void> {
  await db.execute(
    `INSERT INTO vault_manifest (project_id, path, synced_hash, mtime, size) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(project_id, path) DO UPDATE SET synced_hash = ?, mtime = ?, size = ?`,
    [projectId, path, entry.hash, entry.mtime, entry.size, entry.hash, entry.mtime, entry.size],
  )
  map.set(path, entry)
}

/** Stats the on-disk file and records hash + its current mtime/size in the
 *  manifest, so the next sync's fast-path can skip re-hashing it. */
async function recordManifest(
  db: DB,
  map: Map<string, ManifestEntry>,
  projectId: string,
  abs: string,
  path: string,
  hash: string,
): Promise<void> {
  let mtime = ""
  let size = 0
  try {
    const info = await stat(abs)
    size = info.size ?? 0
    mtime = info.mtime ? String(info.mtime.getTime()) : ""
  } catch {
    /* file vanished between write and stat — record hash with empty stats */
  }
  await setManifest(db, map, projectId, path, { hash, mtime, size })
}

async function clearManifest(
  db: DB,
  map: Map<string, ManifestEntry>,
  projectId: string,
  path: string,
): Promise<void> {
  await db.execute("DELETE FROM vault_manifest WHERE project_id = ? AND path = ?", [projectId, path])
  map.delete(path)
}

// ─── vault path resolution ─────────────────────────────────────────────────────

async function vaultPathOrThrow(db: DB, projectId: string): Promise<string> {
  const rows = await db.select<Array<{ vault_path: string | null }>>(
    "SELECT vault_path FROM projects WHERE id = ?",
    [projectId],
  )
  const path = rows[0]?.vault_path
  if (!path) {
    throw new Error("Pick a folder for this vault before syncing it.")
  }
  await allowFsDir(path, true)
  return path
}

// ─── disk vs manifest → candidates → push batches ─────────────────────────────

/** Decide whether a stat/read failure is benign.
 *
 *  A file that genuinely disappeared between the walk and the read is a race —
 *  skipping it is right, the next sync catches it. Every *other* failure
 *  (permission denied, unreadable, plugin command not allowed) is not benign:
 *  swallowing it drops the file from the push while the sync still reports
 *  success, i.e. a green "Synced" that synced nothing. That is exactly how the
 *  missing `fs:allow-stat`/`fs:allow-read-file` capabilities went unnoticed
 *  from the engine's first commit — every file silently vanished from every
 *  push. So: skip only if the file is really gone; otherwise surface it and let
 *  the caller record an error status. */
async function rethrowUnlessVanished(f: { rel: string; abs: string }, err: unknown): Promise<void> {
  let stillThere: boolean
  try {
    stillThere = await exists(f.abs)
  } catch {
    // Can't even ask — treat as a real failure rather than assume it's a race.
    stillThere = true
  }
  if (stillThere) {
    throw new Error(`Vault file "${f.rel}" could not be read: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/** Compares the folder with the manifest by name, size and mtime only. Nothing
 *  is opened here, so finding out what to sync stays cheap in a large folder. */
async function findCandidates(
  vaultRoot: string,
  manifest: Map<string, ManifestEntry>,
): Promise<{ candidates: Candidate[]; skipped: string[] }> {
  const files = await walkAllFiles(vaultRoot)
  const onDisk = new Set(files.map((f) => f.rel))
  const skipped: string[] = []
  const candidates: Candidate[] = []

  // Deletions: in the manifest (we synced it before) but gone from disk. They go
  // first so a page pulled between batches can't bring the file back before its
  // deletion is sent.
  for (const path of manifest.keys()) {
    if (!onDisk.has(path)) candidates.push({ path, deleted: true })
  }

  // Created / modified files.
  for (const f of files) {
    const stats = await fileStats(f)
    if (!stats) continue
    if (stats.size > MAX_PUSH_FILE_BYTES) {
      skipped.push(f.rel)
      continue
    }
    const prev = manifest.get(f.rel)
    // Same size + mtime as last sync ⇒ assume unchanged. Only trusted when we
    // have a real mtime (null mtime → "").
    if (prev && stats.mtime !== "" && prev.size === stats.size && prev.mtime === stats.mtime) continue
    candidates.push({ path: f.rel, deleted: false, abs: f.abs })
  }

  return { candidates, skipped }
}

/** Size + mtime, or null when the file vanished (the next sync catches it). */
async function fileStats(f: { rel: string; abs: string }): Promise<{ size: number; mtime: string } | null> {
  try {
    const info = await stat(f.abs)
    return { size: info.size ?? 0, mtime: info.mtime ? String(info.mtime.getTime()) : "" }
  } catch (err) {
    await rethrowUnlessVanished(f, err)
    return null
  }
}

/** Reads candidates off the front of `remaining` until one request is full.
 *  Files whose content turns out unchanged only get their manifest stats
 *  refreshed, so the size + mtime check keeps working for them. */
async function readBatch(
  db: DB,
  manifest: Map<string, ManifestEntry>,
  projectId: string,
  remaining: Candidate[],
  skipped: string[],
): Promise<PushItem[]> {
  const batch: PushItem[] = []
  let total = 0
  while (remaining.length > 0 && batch.length < PUSH_BATCH_MAX_FILES) {
    const next = remaining[0]
    if (next.deleted) {
      batch.push({ path: next.path, bytes: null, hash: "", mtime: "", size: 0 })
      remaining.shift()
      continue
    }
    const file = { rel: next.path, abs: next.abs }
    // Stats are taken again, before the read: the file may have changed while
    // earlier batches were sent.
    const stats = await fileStats(file)
    if (!stats) {
      remaining.shift()
      continue
    }
    if (stats.size > MAX_PUSH_FILE_BYTES) {
      skipped.push(next.path)
      remaining.shift()
      continue
    }
    if (batch.length > 0 && total + stats.size > PUSH_BATCH_MAX_BYTES) break
    remaining.shift()
    let bytes: Uint8Array
    try {
      bytes = await readFile(next.abs)
    } catch (err) {
      await rethrowUnlessVanished(file, err)
      continue
    }
    const hash = await sha256Hex(bytes)
    if (manifest.get(next.path)?.hash === hash) {
      await setManifest(db, manifest, projectId, next.path, { hash, ...stats })
      continue
    }
    batch.push({ path: next.path, bytes, hash, ...stats })
    total += bytes.length
  }
  return batch
}

function toWire(item: PushItem): WireFile {
  if (item.bytes === null) {
    return { path: item.path, deleted_at: toTs(now()) }
  }
  return { path: item.path, content: bytesToB64(item.bytes), content_hash: item.hash }
}

// ─── apply: pulled files → disk (last-sync-wins, never clobber unsynced edits) ──

async function diskHash(abs: string): Promise<string | null> {
  if (!(await exists(abs))) return null
  try {
    return await sha256Hex(await readFile(abs))
  } catch {
    return null
  }
}

async function applyPulled(
  db: DB,
  manifest: Map<string, ManifestEntry>,
  projectId: string,
  vaultRoot: string,
  files: WireFile[],
): Promise<void> {
  for (const f of files) {
    const rel = normaliseRelPath(f.path)
    const abs = joinPath(vaultRoot, rel)
    const base = manifest.get(rel)
    const current = await diskHash(abs)

    if (f.deleted_at) {
      // Tombstone. Only delete when there's no unsynced local edit — otherwise
      // leave the local file so it's pushed (and wins) next round.
      if (current !== null && current === base?.hash) {
        await remove(abs).catch(() => {})
        if (isMarkdown(rel)) await vault.reindexLinks(projectId, rel).catch(() => {})
      }
      await clearManifest(db, manifest, projectId, rel)
      continue
    }

    const bytes = b64ToBytes(f.content ?? "")
    const hash = await sha256Hex(bytes)

    if (current === hash) {
      // Already byte-identical on disk — just record the base (+ its stats).
      await recordManifest(db, manifest, projectId, abs, rel, hash)
      continue
    }
    if (current !== null && current !== base?.hash) {
      // Unsynced local edit diverges from both base and server — keep local,
      // don't advance the manifest, so the next sync pushes it (LWW: the
      // last sync wins, and this local edit is the newer one).
      continue
    }
    // Safe to apply: no local file, or local matches the base.
    const slash = rel.lastIndexOf("/")
    if (slash !== -1) {
      await mkdir(joinPath(vaultRoot, rel.slice(0, slash)), { recursive: true }).catch(() => {})
    }
    await writeFile(abs, bytes)
    await recordManifest(db, manifest, projectId, abs, rel, hash)
    if (isMarkdown(rel)) await vault.reindexLinks(projectId, rel).catch(() => {})
  }
}

// ─── public: one full sync round-trip (push batches + pull pages) ──────────────

/** Tells the server a vault project was deleted. The folder is never touched:
 *  its files belong to the writer and outlive the project, so there is nothing
 *  to read, push or write. */
export async function pushVaultDeletion(projectId: string): Promise<void> {
  const db = await getDb()
  const rows = await db.select<Row[]>("SELECT * FROM projects WHERE id = ?", [projectId])
  if (!rows[0]) return
  await apiClient<VaultSyncResponse>(`sync/vault/projects/${projectId}`, {
    method: "POST",
    body: { project: pushProject(rows[0]), files: [] },
  })
}

/** Runs a vault sync for the project: pushes every locally-changed file (batched
 *  under the request cap) and applies the server's pulled delta (paginated),
 *  advancing the manifest as it goes. Returns the new cursor (opaque JSON string
 *  to persist) and the relative paths skipped for being too large. Throws on a
 *  network/auth/storage failure; the caller records the error status. */
export async function runVaultSync(
  projectId: string,
  cursorStr: string,
): Promise<{ cursor: string; skipped: string[] }> {
  const db = await getDb()
  const vaultRoot = await vaultPathOrThrow(db, projectId)
  const manifest = await loadManifest(db, projectId)

  // The project row travels on the first request so the server can create the
  // project if this device is the first to push it (mirrors DB sync).
  const projectRows = await db.select<Row[]>("SELECT * FROM projects WHERE id = ?", [projectId])
  const projectWire = projectRows[0] ? pushProject(projectRows[0]) : undefined

  const { candidates: remaining, skipped } = await findCandidates(vaultRoot, manifest)
  // Make sure the server answers before opening any file. Offline, this used to
  // read and hash every unsynced file again on each tick, only to throw it away.
  if (remaining.some((c) => !c.deleted)) await apiClient("users/me", { method: "GET" })

  let cursor = cursorStr
  let rounds = 0
  let sentProject = false

  // Loop until every local change is pushed AND the server has no more pages.
  for (;;) {
    const batch = await readBatch(db, manifest, projectId, remaining, skipped)
    const body: { project?: Row; files: WireFile[]; cursor?: unknown } = {
      files: batch.map(toWire),
    }
    if (!sentProject && projectWire) {
      body.project = projectWire
      sentProject = true
    }
    if (cursor) body.cursor = JSON.parse(cursor)

    const resp = await apiClient<VaultSyncResponse>(`sync/vault/projects/${projectId}`, {
      method: "POST",
      body,
    })

    await applyPulled(db, manifest, projectId, vaultRoot, resp.files ?? [])

    // Advance the manifest for the files we just pushed: the server now holds
    // them and excludes them from our pull, so our copy is the synced one.
    for (const item of batch) {
      if (item.bytes === null) await clearManifest(db, manifest, projectId, item.path)
      else await setManifest(db, manifest, projectId, item.path, { hash: item.hash, mtime: item.mtime, size: item.size })
    }

    if (resp.cursor !== undefined && resp.cursor !== null) cursor = JSON.stringify(resp.cursor)

    rounds++
    if (rounds >= MAX_ROUNDS) break
    if (remaining.length === 0 && !resp.has_more) break
  }

  return { cursor, skipped }
}
