/**
 * Local vault-as-knowledge implementation. Embeds the in-scope notes of a
 * vault into `note_embeddings` (one row per chunk, keyed by the VAULT
 * project) and retrieves the closest chunks for an AI chat query via
 * brute-force cosine. The `project_knowledge` table maps a consuming
 * (non-vault) project to one or more vault scopes.
 *
 * The embedding model is loaded lazily by `@/lib/ai/embeddings`, so a vault
 * is only ever embedded once some project has wired it as knowledge — the
 * `indexNoteOnSave` guard short-circuits otherwise. This keeps the ~22MB
 * model out of the way for everyone who never touches the feature.
 */

import type {
  KnowledgeIndexStatus,
  KnowledgeScope,
  KnowledgeStorage,
  RetrievedChunk,
  ResolvedNote,
} from "@/lib/storage"
import { chunkNote } from "@/lib/vault/chunk"
import {
  deserializeVec,
  embed,
  embedOne,
  serializeVec,
} from "@/lib/ai/embeddings"
import { cosineTopK, type VectorRow } from "@/lib/ai/cosine"
import { getDb, now } from "./shared"
import { vault } from "./vault"

// ─── Helpers ──────────────────────────────────────────────────────────────

/** djb2 hash of a chunk's text, hex-encoded, stored with each row. */
function hashText(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) + h + text.charCodeAt(i)) | 0
  }
  return (h >>> 0).toString(16)
}

/** Strips a trailing `.md` to get a note's display title. */
function basenameTitle(filename: string): string {
  const lastSlash = filename.lastIndexOf("/")
  const name = lastSlash === -1 ? filename : filename.slice(lastSlash + 1)
  return name.replace(/\.md$/i, "")
}

interface EmbeddingRow {
  filename: string
  chunk_idx: number
  text: string
  vector: string
}

/** For a single vault, the set of in-scope filenames. `all` short-circuits
 *  the filename set when a whole-vault scope is present. */
interface VaultAllowance {
  all: boolean
  files: Set<string>
}

/** Resolves a project's scopes into per-vault filename allowances. Folder
 *  scopes include nested subfolders; tag scopes resolve through the vault's
 *  tag index. */
async function resolveAllowances(
  scopes: KnowledgeScope[],
): Promise<Map<string, VaultAllowance>> {
  const byVault = new Map<string, VaultAllowance>()
  const ensure = (vaultId: string): VaultAllowance => {
    let a = byVault.get(vaultId)
    if (!a) {
      a = { all: false, files: new Set<string>() }
      byVault.set(vaultId, a)
    }
    return a
  }

  for (const scope of scopes) {
    const allowance = ensure(scope.vaultProjectId)
    if (allowance.all) continue
    if (scope.scopeType === "vault") {
      allowance.all = true
      allowance.files.clear()
      continue
    }
    if (scope.scopeType === "folder") {
      const prefix = scope.scopeValue.replace(/\/+$/, "")
      const notes = await vault.listNotes(scope.vaultProjectId)
      for (const note of notes) {
        if (note.folder === prefix || note.folder.startsWith(`${prefix}/`)) {
          allowance.files.add(note.filename)
        }
      }
      continue
    }
    if (scope.scopeType === "tag") {
      const files = await vault.getNotesByTag(
        scope.vaultProjectId,
        scope.scopeValue,
      )
      for (const f of files) allowance.files.add(f)
    }
  }
  return byVault
}

/** Loads every embedding row for a vault, filtered to the allowed filenames
 *  (or all rows when the allowance is whole-vault). */
async function loadVectorRows(
  vaultProjectId: string,
  allowance: VaultAllowance,
): Promise<VectorRow<{ filename: string; text: string }>[]> {
  const db = await getDb()
  const rows = await db.select<EmbeddingRow[]>(
    "SELECT filename, chunk_idx, text, vector FROM note_embeddings WHERE project_id = ?",
    [vaultProjectId],
  )
  const out: VectorRow<{ filename: string; text: string }>[] = []
  for (const row of rows) {
    if (!allowance.all && !allowance.files.has(row.filename)) continue
    out.push({
      vector: deserializeVec(row.vector),
      payload: { filename: row.filename, text: row.text },
    })
  }
  return out
}

// ─── Index maintenance (called from the vault save path) ─────────────────

/** Whether any consuming project has wired this vault as knowledge. */
async function isVaultWired(vaultProjectId: string): Promise<boolean> {
  const db = await getDb()
  const rows = await db.select<Array<{ one: number }>>(
    "SELECT 1 AS one FROM project_knowledge WHERE vault_project_id = ? LIMIT 1",
    [vaultProjectId],
  )
  return rows.length > 0
}

/** Index writes run one at a time, so two saves of a note can't interleave. */
let indexing: Promise<unknown> = Promise.resolve()
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const run = indexing.then(work)
  indexing = run.catch(() => {})
  return run
}

/** Brings one note's rows in line with `content`, embedding only passages it
 *  has no vector for yet. Nothing stored is touched until the new vectors are
 *  ready, so a failure leaves the note searchable as it was. */
async function reindexNote(
  vaultProjectId: string,
  filename: string,
  content: string,
): Promise<void> {
  const db = await getDb()
  const chunks = chunkNote(content)
  const existing = await db.select<Array<{ chunk_idx: number; text: string; vector: string }>>(
    "SELECT chunk_idx, text, vector FROM note_embeddings WHERE project_id = ? AND filename = ?",
    [vaultProjectId, filename],
  )
  const stored = new Map(existing.map((row) => [row.chunk_idx, row.text]))
  const vectors = new Map(existing.map((row) => [row.text, row.vector]))

  const missing = [...new Set(chunks.map((c) => c.text))].filter((text) => !vectors.has(text))
  const embedded = await embed(missing)
  missing.forEach((text, i) => vectors.set(text, serializeVec(embedded[i])))

  const ts = now()
  for (const chunk of chunks) {
    if (stored.get(chunk.idx) === chunk.text) continue
    await db.execute(
      `INSERT OR REPLACE INTO note_embeddings
         (project_id, filename, chunk_idx, text, vector, content_hash, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [vaultProjectId, filename, chunk.idx, chunk.text, vectors.get(chunk.text)!, hashText(chunk.text), ts],
    )
  }
  await db.execute(
    "DELETE FROM note_embeddings WHERE project_id = ? AND filename = ? AND chunk_idx >= ?",
    [vaultProjectId, filename, chunks.length],
  )
}

/** Latest saved body per note still waiting to be indexed. */
const unindexed = new Map<string, string>()

/** Save-path hook: embed a note iff its vault is wired as knowledge. Runs in
 *  the background; saves that pile up behind a slow one collapse into the last. */
export async function indexNoteOnSave(
  vaultProjectId: string,
  filename: string,
  content: string,
): Promise<void> {
  if (!(await isVaultWired(vaultProjectId))) return
  const key = `${vaultProjectId}:${filename}`
  const queued = unindexed.has(key)
  unindexed.set(key, content)
  if (queued) return
  await inOrder(async () => {
    const latest = unindexed.get(key)
    unindexed.delete(key)
    if (latest !== undefined) await reindexNote(vaultProjectId, filename, latest)
  })
}

/** Drops a note's embedding rows (note deleted/renamed away). */
export async function removeNoteFromIndex(
  vaultProjectId: string,
  filename: string,
): Promise<void> {
  const db = await getDb()
  await inOrder(() => db.execute(
    "DELETE FROM note_embeddings WHERE project_id = ? AND filename = ?",
    [vaultProjectId, filename],
  ))
}

/** Drops every embedding row under a deleted folder (prefix match). */
export async function removeNotesUnderFromIndex(
  vaultProjectId: string,
  folderRel: string,
): Promise<void> {
  const db = await getDb()
  await inOrder(() => db.execute(
    "DELETE FROM note_embeddings WHERE project_id = ? AND (filename = ? OR filename LIKE ?)",
    [vaultProjectId, folderRel, `${folderRel}/%`],
  ))
}

/** Re-points a renamed note's embedding rows at its new filename. Content is
 *  unchanged by a rename, so the vectors stay valid. */
export async function renameNoteInIndex(
  vaultProjectId: string,
  oldFilename: string,
  newFilename: string,
): Promise<void> {
  const db = await getDb()
  await inOrder(() => db.execute(
    "UPDATE note_embeddings SET filename = ? WHERE project_id = ? AND filename = ?",
    [newFilename, vaultProjectId, oldFilename],
  ))
}

// ─── Public Storage surface ──────────────────────────────────────────────

export const knowledge: KnowledgeStorage = {
  getScopes: async (projectId) => {
    const db = await getDb()
    const rows = await db.select<
      Array<{ vault_project_id: string; scope_type: string; scope_value: string }>
    >(
      "SELECT vault_project_id, scope_type, scope_value FROM project_knowledge WHERE project_id = ? ORDER BY vault_project_id, scope_type, scope_value",
      [projectId],
    )
    return rows.map((r) => ({
      vaultProjectId: r.vault_project_id,
      scopeType: r.scope_type as KnowledgeScope["scopeType"],
      scopeValue: r.scope_value,
    }))
  },

  setScopes: async (projectId, scopes) => {
    const db = await getDb()
    const ts = now()
    await db.execute("DELETE FROM project_knowledge WHERE project_id = ?", [
      projectId,
    ])
    for (const scope of scopes) {
      await db.execute(
        `INSERT OR REPLACE INTO project_knowledge
           (project_id, vault_project_id, scope_type, scope_value, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
        [projectId, scope.vaultProjectId, scope.scopeType, scope.scopeValue, ts],
      )
    }
  },

  hasScopes: async (projectId) => {
    const db = await getDb()
    const rows = await db.select<Array<{ one: number }>>(
      "SELECT 1 AS one FROM project_knowledge WHERE project_id = ? LIMIT 1",
      [projectId],
    )
    return rows.length > 0
  },

  buildIndex: async (vaultProjectId, onProgress) => {
    const notes = await vault.listNotes(vaultProjectId)
    const total = notes.length
    for (let i = 0; i < notes.length; i++) {
      const { filename } = notes[i]
      // An unreadable note is skipped and just won't be retrievable. A model
      // that won't load is not the note's fault, so that error gets out.
      const content = await vault.readNote(vaultProjectId, filename).catch(() => null)
      if (content !== null) await inOrder(() => reindexNote(vaultProjectId, filename, content))
      onProgress?.({ done: i + 1, total })
    }
    return knowledge.getIndexStatus(vaultProjectId)
  },

  getIndexStatus: async (vaultProjectId) => {
    const db = await getDb()
    const rows = await db.select<Array<{ notes: number; chunks: number }>>(
      `SELECT COUNT(DISTINCT filename) AS notes, COUNT(*) AS chunks
       FROM note_embeddings WHERE project_id = ?`,
      [vaultProjectId],
    )
    const status: KnowledgeIndexStatus = {
      notes: rows[0]?.notes ?? 0,
      chunks: rows[0]?.chunks ?? 0,
    }
    return status
  },

  retrieve: async (projectId, queryText, k = 8) => {
    const query = queryText.trim()
    if (!query) return []
    const scopes = await knowledge.getScopes(projectId)
    if (scopes.length === 0) return []

    const allowances = await resolveAllowances(scopes)
    const rows: VectorRow<{ vaultProjectId: string; filename: string; text: string }>[] = []
    for (const [vaultProjectId, allowance] of allowances) {
      if (!allowance.all && allowance.files.size === 0) continue
      const vaultRows = await loadVectorRows(vaultProjectId, allowance)
      for (const r of vaultRows) {
        rows.push({ vector: r.vector, payload: { vaultProjectId, ...r.payload } })
      }
    }
    if (rows.length === 0) return []

    const queryVec = await embedOne(query)
    return cosineTopK(queryVec, rows, k).map<RetrievedChunk>((scored) => ({
      vaultProjectId: scored.payload.vaultProjectId,
      filename: scored.payload.filename,
      title: basenameTitle(scored.payload.filename),
      text: scored.payload.text,
      score: scored.score,
    }))
  },

  readNoteForTool: async (projectId, title) => {
    const wanted = title.trim().toLowerCase()
    if (!wanted) return null
    const scopes = await knowledge.getScopes(projectId)
    if (scopes.length === 0) return null

    const allowances = await resolveAllowances(scopes)
    for (const [vaultProjectId, allowance] of allowances) {
      const notes = await vault.listNotes(vaultProjectId)
      for (const note of notes) {
        if (!allowance.all && !allowance.files.has(note.filename)) continue
        if (basenameTitle(note.filename).toLowerCase() !== wanted) continue
        const content = await vault.readNote(vaultProjectId, note.filename)
        const resolved: ResolvedNote = {
          title: basenameTitle(note.filename),
          filename: note.filename,
          content,
        }
        return resolved
      }
    }
    return null
  },
}
