"use client"

import { useEffect, useRef, useState } from "react"
import { Archive } from "lucide-react"

import { useAuth } from "@/lib/AuthContext"
import { getProjectById } from "@/services/project"

/** Keys that change text. Anything else (arrows, copy, find) passes through. */
const EDITING_KEYS = new Set(["Enter", "Backspace", "Delete", "Tab"])

const isField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches("input, textarea") || !!target.closest("[contenteditable='true']"))

/** Wraps a project view. When the project's organization is archived the server
 *  refuses every change, so this says so and stops typing, rather than letting
 *  someone write a page that is never saved. Reading, selecting and copying
 *  still work. */
export function ReadOnlyWhenArchived({ projectId, children }: { projectId: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [archivedId, setArchivedId] = useState<string | null>(null)
  const archived = archivedId === projectId
  const userId = useAuth().user?.id

  useEffect(() => {
    if (!projectId || !userId) return
    let active = true
    getProjectById(projectId, userId)
      .then((project) => active && setArchivedId(project.org_archived ? projectId : null))
      .catch(() => undefined) // the view reports its own load failure
    return () => {
      active = false
    }
  }, [projectId, userId])

  useEffect(() => {
    const el = ref.current
    if (!archived || !el) return
    const stop = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const stopInField = (e: Event) => {
      if (isField(e.target)) stop(e)
    }
    const stopEditingKey = (e: KeyboardEvent) => {
      if (EDITING_KEYS.has(e.key) && isField(e.target)) stop(e)
    }
    el.addEventListener("beforeinput", stop, true)
    el.addEventListener("paste", stopInField, true)
    el.addEventListener("cut", stopInField, true)
    el.addEventListener("drop", stop, true)
    el.addEventListener("keydown", stopEditingKey, true)
    return () => {
      el.removeEventListener("beforeinput", stop, true)
      el.removeEventListener("paste", stopInField, true)
      el.removeEventListener("cut", stopInField, true)
      el.removeEventListener("drop", stop, true)
      el.removeEventListener("keydown", stopEditingKey, true)
    }
  }, [archived])

  return (
    <>
      {archived && (
        <div role="status" className="flex shrink-0 items-center gap-2 border-b bg-muted px-4 py-2 text-sm">
          <Archive className="h-4 w-4 shrink-0 text-muted-foreground" />
          This organization is archived, so the project is read-only. Its owner can renew Business to bring it back.
        </div>
      )}
      <div ref={ref} className="min-h-0 flex-1">
        {children}
      </div>
    </>
  )
}
