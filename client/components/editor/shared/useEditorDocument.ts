"use client"

import { startTransition, useCallback, useEffect, useRef } from "react"
import type { Dispatch, SetStateAction } from "react"
import { flushSync } from "react-dom"

import { createSceneElement, getFullProject, type Scene } from "@/services/project"

/** Typing reaches the page around it after this pause... */
const TEXT_SETTLE_MS = 120
/** ...or this long into an unbroken run of keys. */
const TEXT_MAX_WAIT_MS = 1000

/** Keys that act on the document's structure instead of a line's text. */
const STRUCTURAL_KEY = /^(Enter|Tab|Escape|Arrow|Home|End|Page)/

interface TypedText { content: string; isUnit: boolean }

function applyText(units: Scene[], id: string, { content, isUnit }: TypedText): Scene[] {
  return units.map((unit) => {
    if (isUnit) return unit.id === id ? { ...unit, scene_heading: content } : unit
    // Untouched units keep their identity so memoized lines can skip.
    if (!unit.elements?.some((element) => element.id === id)) return unit
    return {
      ...unit,
      elements: unit.elements.map((element) => (
        element.id === id ? { ...element, content } : element
      )),
    }
  })
}

interface UseEditorDocumentOptions {
  projectId: string
  userId?: string
  units: Scene[]
  setUnits: Dispatch<SetStateAction<Scene[]>>
  scheduleSave: (id: string, content: string, isUnit: boolean) => void
  broadcastEdit: (id: string, content: string, isUnit: boolean) => void
  /** Screenplay owns keystroke-level DOM state and reconciles React on blur. */
  updateStateOnChange?: boolean
  skipTemporaryIds?: boolean
  /** When supplied, every empty unit is provisioned with one persisted element. */
  emptyUnitElementType?: string
  emptyUnitElementContent?: string
}

/** Shared document lifecycle for every editor backed by Scene[]. Format editors
 * keep rendering and keyboard semantics; this hook owns the common state writes,
 * persistence/realtime fan-out, empty-unit provisioning, and authoritative reload.
 */
export function useEditorDocument({
  projectId,
  userId,
  units,
  setUnits,
  scheduleSave,
  broadcastEdit,
  updateStateOnChange = true,
  skipTemporaryIds = false,
  emptyUnitElementType,
  emptyUnitElementContent = "",
}: UseEditorDocumentOptions) {
  const provisioningRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (!userId || !emptyUnitElementType) return
    for (const unit of units) {
      if ((unit.elements?.length ?? 0) > 0 || provisioningRef.current.has(unit.id)) continue
      provisioningRef.current.add(unit.id)
      void createSceneElement(projectId, unit.id, userId, {
        element_type: emptyUnitElementType,
        content: emptyUnitElementContent,
        order_index: 0,
      }).then((element) => {
        setUnits((current) => current.map((item) => (
          item.id === unit.id ? { ...item, elements: [element] } : item
        )))
      }).catch(() => {
        provisioningRef.current.delete(unit.id)
      })
    }
  }, [emptyUnitElementContent, emptyUnitElementType, projectId, setUnits, units, userId])

  // Text the browser shows but `units` doesn't have yet.
  const typed = useRef(new Map<string, TypedText>())
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const waitingSince = useRef(0)

  const applyTyped = useCallback(() => {
    if (settleTimer.current) clearTimeout(settleTimer.current)
    settleTimer.current = null
    if (typed.current.size === 0) return
    const texts = [...typed.current]
    typed.current.clear()
    setUnits((current) => texts.reduce((units, [id, text]) => applyText(units, id, text), current))
  }, [setUnits])

  // Splitting, inserting, exporting and the like read `units`, so they start
  // from a key or a click that first brings it up to date.
  useEffect(() => {
    const catchUp = () => { if (typed.current.size > 0) flushSync(applyTyped) }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || STRUCTURAL_KEY.test(event.key)) catchUp()
    }
    document.addEventListener("keydown", onKeyDown, true)
    document.addEventListener("pointerdown", catchUp, true)
    return () => {
      document.removeEventListener("keydown", onKeyDown, true)
      document.removeEventListener("pointerdown", catchUp, true)
      if (settleTimer.current) clearTimeout(settleTimer.current)
      settleTimer.current = null
    }
  }, [applyTyped])

  const handleContentChange = useCallback((id: string, content: string, isUnit: boolean) => {
    typed.current.delete(id)
    if (updateStateOnChange) setUnits((current) => applyText(current, id, { content, isUnit }))
    if (!skipTemporaryIds || !id.startsWith("new-")) scheduleSave(id, content, isUnit)
    broadcastEdit(id, content, isUnit)
  }, [broadcastEdit, scheduleSave, setUnits, skipTemporaryIds, updateStateOnChange])

  /** handleContentChange for a contentEditable line. The browser has already
   *  drawn the text, so the page around it (word counts, pagination) catches up
   *  when the keys pause: redrawing it for every letter makes a held key run on
   *  after it is released. Saving is scheduled at once. Not for a controlled
   *  input or textarea: those need their value back at once. */
  const handleTextChange = useCallback((id: string, content: string, isUnit: boolean) => {
    if (updateStateOnChange) {
      const now = performance.now()
      if (typed.current.size === 0) waitingSince.current = now
      typed.current.set(id, { content, isUnit })
      if (settleTimer.current) clearTimeout(settleTimer.current)
      const left = Math.max(0, waitingSince.current + TEXT_MAX_WAIT_MS - now)
      settleTimer.current = setTimeout(() => startTransition(applyTyped), Math.min(TEXT_SETTLE_MS, left))
    }
    if (!skipTemporaryIds || !id.startsWith("new-")) scheduleSave(id, content, isUnit)
    broadcastEdit(id, content, isUnit)
  }, [applyTyped, broadcastEdit, scheduleSave, skipTemporaryIds, updateStateOnChange])

  const refreshDocument = useCallback(async () => {
    if (!userId) return
    applyTyped()
    const fresh = await getFullProject(projectId, userId)
    setUnits(fresh.scenes ?? [])
  }, [applyTyped, projectId, setUnits, userId])

  return { handleContentChange, handleTextChange, refreshDocument }
}
