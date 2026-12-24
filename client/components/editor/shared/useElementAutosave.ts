import { useCallback, useEffect, useRef, useState } from "react"

import { updateSceneHeading, updateElementContent } from "@/services/project"

export type SaveStatus = "saved" | "saving" | "unsaved"

interface UseElementAutosaveOptions {
  /** Authenticated user id used as the second arg to the update services.
   *  When undefined, scheduleSave is a no-op — matches the original
   *  per-editor `if (!user?.id) return` guard. */
  userId: string | undefined
  /** Debounce delay before flushing keystrokes to the server. Defaults
   *  to the value used by most format editors (1500ms); Poetry passes
   *  1200ms because lyrics/poem lines are shorter and feel sluggish at
   *  the longer delay. */
  debounceMs?: number
}

interface UseElementAutosaveResult {
  saveStatus: SaveStatus
  /** Schedule a save for `id`. Pass isScene=true to write through
   *  updateSceneHeading; otherwise updateElementContent. The caller
   *  remains responsible for updating its own local scenes/elements
   *  state before calling this — the hook only manages persistence. */
  scheduleSave: (id: string, content: string, isScene: boolean) => void
  /** Starts every pending save now instead of waiting out the debounce.
   *  Unmounting does this on its own. */
  flushSave: () => void
  /** Sets the status badge to "unsaved" without scheduling a save.
   *  Editors call this when local state diverges from the server (e.g.
   *  on every keystroke before the debounce tick fires). */
  markUnsaved: () => void
}

interface PendingSave {
  content: string
  isScene: boolean
  timer: ReturnType<typeof setTimeout>
}

/** Owns the saveStatus tri-state and the debounced saves shared by every
 *  Scene[]-backed editor. Each element has its own debounce: with one timer
 *  for all of them, typing in a second line cancelled the first line's save.
 *  Leaving the editor saves whatever is still waiting. */
export function useElementAutosave({
  userId,
  debounceMs = 1500,
}: UseElementAutosaveOptions): UseElementAutosaveResult {
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved")
  const pending = useRef(new Map<string, PendingSave>())
  const inFlight = useRef(0)
  // Elements whose last save failed, so another element's success can't
  // report the document as saved.
  const failed = useRef(new Set<string>())

  const save = useCallback(async (id: string) => {
    const entry = pending.current.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    pending.current.delete(id)
    if (!userId) return
    inFlight.current++
    setSaveStatus("saving")
    try {
      if (entry.isScene) {
        await updateSceneHeading(id, userId, entry.content)
      } else {
        await updateElementContent(id, userId, entry.content)
      }
      failed.current.delete(id)
    } catch {
      failed.current.add(id)
    }
    inFlight.current--
    if (pending.current.size > 0 || failed.current.size > 0) setSaveStatus("unsaved")
    else if (inFlight.current === 0) setSaveStatus("saved")
  }, [userId])

  // Timers and the unmount flush run the current save, whatever userId was
  // when they were set up.
  const latestSave = useRef(save)
  useEffect(() => { latestSave.current = save }, [save])

  const scheduleSave = useCallback(
    (id: string, content: string, isScene: boolean) => {
      const waiting = pending.current.get(id)
      if (waiting) clearTimeout(waiting.timer)
      const timer = setTimeout(() => void latestSave.current(id), debounceMs)
      pending.current.set(id, { content, isScene, timer })
      setSaveStatus("unsaved")
    },
    [debounceMs],
  )

  const flushSave = useCallback(() => {
    for (const id of [...pending.current.keys()]) void latestSave.current(id)
  }, [])

  useEffect(() => flushSave, [flushSave])

  const markUnsaved = useCallback(() => {
    setSaveStatus("unsaved")
  }, [])

  return { saveStatus, scheduleSave, flushSave, markUnsaved }
}
