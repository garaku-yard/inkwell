import type { WatchEvent } from "@tauri-apps/plugin-fs"

/** What a file event means for the vault: nothing, or a change that touched
 *  these vault-relative notes (possibly none, e.g. a moved folder). */
export interface VaultChange {
  notes: string[]
}

/** True for events that report a read rather than a change. The watcher reads
 *  notes itself, so reacting to these would make it trigger itself forever. */
function isReadOnlyEvent(type: WatchEvent["type"]): boolean {
  if (typeof type !== "object" || type === null) return false
  if ("access" in type) return true
  return (
    "modify" in type &&
    type.modify.kind === "metadata" &&
    type.modify.mode === "access-time"
  )
}

/** Vault-relative, forward-slash path, or null when `path` is not under `root`. */
export function toVaultRelative(root: string, path: string): string | null {
  const base = root.replace(/\\/g, "/").replace(/\/+$/, "")
  const full = path.replace(/\\/g, "/")
  if (full === base) return ""
  return full.startsWith(`${base}/`) ? full.slice(base.length + 1) : null
}

/** Interprets one raw event. Returns null when it should be ignored: reads,
 *  and anything inside a hidden file or folder (.git, .obsidian, swap files). */
export function readVaultChange(
  root: string,
  event: Pick<WatchEvent, "type" | "paths">,
): VaultChange | null {
  if (isReadOnlyEvent(event.type)) return null
  const paths = event.paths ?? []
  const notes: string[] = []
  let visible = paths.length === 0
  for (const path of paths) {
    const rel = toVaultRelative(root, path)
    if (rel?.split("/").some((segment) => segment.startsWith("."))) continue
    visible = true
    if (rel?.toLowerCase().endsWith(".md")) notes.push(rel)
  }
  return visible ? { notes } : null
}

/** Title of a note as wikilinks refer to it: no folder, no extension. */
export function noteTitle(filename: string): string {
  return (filename.split("/").pop() ?? filename).replace(/\.md$/i, "")
}
