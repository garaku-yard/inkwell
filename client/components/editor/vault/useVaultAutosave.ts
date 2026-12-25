import type React from "react"
import { useCallback, useEffect, useRef } from "react"
import { useDebouncedCallback } from "use-debounce"

import type { Storage } from "@/lib/storage"
import type { NoteBuffer } from "./note-buffer"

interface UseVaultAutosaveOptions {
  projectId: string
  storage: Storage
  buffer: NoteBuffer
  setError: React.Dispatch<React.SetStateAction<string | null>>
}

interface UseVaultAutosaveResult {
  /** Schedule a save for `filename` with the given body. The debounce
   *  fires 600 ms after the last call, matching the original inline
   *  delay. The caller records the edit in `buffer` first. */
  scheduleSave: (filename: string, body: string) => void
  /** Synchronously cancel any pending debounced save and write the
   *  current content immediately. Used on note navigation, folder
   *  changes, and the Ctrl+S handler so users never lose in-flight
   *  typing. No-op when nothing is dirty. */
  flushPending: () => Promise<void>
  /** Discard any pending debounced save without writing. Used by
   *  destructive flows like delete-note where the file is about to
   *  vanish — flushing would just write to a doomed path. */
  cancelPending: () => void
}

/** Owns the vault's debounced save dispatcher, the synchronous flush
 *  helper, and the global Ctrl/Cmd+S keyboard listener. The hook
 *  does not own the note: `buffer` lives in useVaultNotes, and this hook
 *  reads it and drives writes. */
export function useVaultAutosave({
  projectId,
  storage,
  buffer,
  setError,
}: UseVaultAutosaveOptions): UseVaultAutosaveResult {
  // One write at a time, in order, so an older body can never land last.
  const lastWrite = useRef<Promise<void>>(Promise.resolve())
  const write = useCallback(
    (filename: string, body: string): Promise<void> => {
      const run = lastWrite.current.then(async () => {
        buffer.beginWrite(filename, body)
        await storage.vault.writeNote(projectId, filename, body)
        buffer.finishWrite(filename, body)
      })
      lastWrite.current = run.catch(() => {})
      return run
    },
    [buffer, projectId, storage],
  )

  const debouncedSave = useDebouncedCallback(
    async (filename: string, body: string) => {
      try {
        await write(filename, body)
      } catch (err) {
        console.error("Vault writeNote failed:", err)
        setError("Autosave failed. Check that the vault folder is writable.")
      }
    },
    600,
  )

  const flushPending = useCallback(async () => {
    if (!buffer.dirty || !buffer.filename) return
    debouncedSave.cancel()
    await write(buffer.filename, buffer.text)
  }, [buffer, debouncedSave, write])

  const scheduleSave = useCallback(
    (filename: string, body: string) => {
      debouncedSave(filename, body)
    },
    [debouncedSave],
  )

  const cancelPending = useCallback(() => {
    debouncedSave.cancel()
  }, [debouncedSave])

  // Ctrl/Cmd+S forces an immediate flush.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault()
        void flushPending()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [flushPending])

  return { scheduleSave, flushPending, cancelPending }
}
