import { useEffect, useRef } from "react"
import { isTauri } from "@tauri-apps/api/core"

import type { Storage, VaultBacklink } from "@/lib/storage"
import { allowFsDir } from "@/lib/tauri-scope"
import type { NoteBuffer } from "./note-buffer"
import { noteTitle, readVaultChange } from "./watch-events"

/** How long (ms) to gather events before handling them in one pass. The
 *  plugin sends each event of a burst separately. */
const GATHER_MS = 150
/** Least time (ms) between orphaned-index sweeps, which walk the vault. */
const PRUNE_INTERVAL_MS = 10_000

interface UseVaultWatcherOptions {
  vaultPath: string | null
  projectId: string
  storage: Storage
  buffer: NoteBuffer
  /** Sidebar refresh, called once per pass that saw an outside change. */
  onSidebarRefresh: () => Promise<unknown> | void
  /** Fresh backlinks for the open note. */
  onBacklinksReload: (links: VaultBacklink[]) => void
  /** The open note changed on disk and `buffer` already holds the new body.
   *  Never called while the writer has unsaved text. */
  onContentReload: (body: string) => void
}

/** Watches `vaultPath` and brings outside edits (vim, git, sync, an agent)
 *  into the app: sidebar, link index, backlinks, and the open note when it has
 *  nothing unsaved. The editor's own autosaves are recognised by content and
 *  skipped. Tauri-only; does nothing in the web build. */
export function useVaultWatcher(options: UseVaultWatcherOptions): void {
  const { vaultPath, projectId, storage, buffer } = options

  // The subscription outlives renders, so it reads callbacks through a ref.
  const callbacks = useRef(options)
  callbacks.current = options

  useEffect(() => {
    if (!vaultPath || !isTauri()) return
    let active = true
    let unwatch: (() => void) | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let running = false
    let pending = false
    let onlyNotes = true
    let changedNotes = new Set<string>()
    let lastPruneAt = 0

    /** Drops notes whose content on disk is just what we last saved. */
    const withoutOwnWrites = async (notes: Set<string>): Promise<string[]> => {
      const outside: string[] = []
      for (const filename of notes) {
        const body = await storage.vault.readNote(projectId, filename).catch(() => null)
        if (body !== null && buffer.isOwnWrite(filename, body)) continue
        buffer.forgetWrite(filename)
        outside.push(filename)
      }
      return outside
    }

    const reloadOpenNote = async () => {
      const filename = buffer.filename
      if (!filename || buffer.dirty) return
      const revision = buffer.revision
      const body = await storage.vault.readNote(projectId, filename).catch(() => null)
      // The writer may have typed, saved or switched notes during the read.
      if (!active || body === null || buffer.revision !== revision) return
      if (body === buffer.text) return
      buffer.load(filename, body)
      callbacks.current.onContentReload(body)
    }

    const refreshBacklinks = async () => {
      const filename = buffer.filename
      if (!filename) return
      const links = await storage.vault.getBacklinks(projectId, noteTitle(filename))
      if (active && buffer.filename === filename) callbacks.current.onBacklinksReload(links)
    }

    const handleChanges = async (notes: Set<string>, notesOnly: boolean) => {
      const outside = await withoutOwnWrites(notes)
      if (!active || (notesOnly && outside.length === 0)) return

      await reloadOpenNote()
      for (const filename of outside) {
        await storage.vault.reindexLinks(projectId, filename).catch(() => {})
      }
      // Some platforms report only the new name of a rename, so the old one's
      // index rows need sweeping up against what is really on disk.
      if (Date.now() - lastPruneAt > PRUNE_INTERVAL_MS) {
        lastPruneAt = Date.now()
        await storage.vault.pruneOrphanedIndex(projectId).catch(() => {})
      }
      if (!active) return
      // After indexing: the tag list and backlinks read from the index.
      await callbacks.current.onSidebarRefresh()
      await refreshBacklinks()
    }

    const schedule = () => {
      if (!active || running || timer !== undefined) return
      timer = setTimeout(async () => {
        timer = undefined
        running = true
        const notes = changedNotes
        const notesOnly = onlyNotes
        changedNotes = new Set()
        onlyNotes = true
        pending = false
        try {
          await handleChanges(notes, notesOnly)
        } catch (err) {
          console.warn("Vault refresh failed:", err)
        } finally {
          running = false
          if (pending) schedule()
        }
      }, GATHER_MS)
    }

    void (async () => {
      try {
        // The app grants fs scope at runtime rather than statically.
        await allowFsDir(vaultPath, true)
        const { watch } = await import("@tauri-apps/plugin-fs")
        const stop = await watch(
          vaultPath,
          (event) => {
            const change = readVaultChange(vaultPath, event)
            if (!active || !change) return
            for (const filename of change.notes) changedNotes.add(filename)
            if (change.notes.length === 0) onlyNotes = false
            pending = true
            schedule()
          },
          { recursive: true, delayMs: 300 },
        )
        if (active) unwatch = stop
        else stop()
      } catch (err) {
        console.warn("Vault watcher unavailable:", err)
      }
    })()

    return () => {
      active = false
      clearTimeout(timer)
      unwatch?.()
    }
  }, [vaultPath, projectId, storage, buffer])
}
