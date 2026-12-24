"use client"

import { startTransition, useCallback, useEffect, useRef } from "react"
import type { Dispatch, SetStateAction } from "react"

import { createSceneElement, getFullProject, type Scene } from "@/services/project"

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

  const handleContentChange = useCallback((id: string, content: string, isUnit: boolean) => {
    if (updateStateOnChange) {
      setUnits((current) => current.map((unit) => {
        if (isUnit) return unit.id === id ? { ...unit, scene_heading: content } : unit
        // Untouched units keep their identity so memoized lines can skip.
        if (!unit.elements?.some((element) => element.id === id)) return unit
        return {
          ...unit,
          elements: unit.elements.map((element) => (
            element.id === id ? { ...element, content } : element
          )),
        }
      }))
    }
    if (!skipTemporaryIds || !id.startsWith("new-")) scheduleSave(id, content, isUnit)
    broadcastEdit(id, content, isUnit)
  }, [broadcastEdit, scheduleSave, setUnits, skipTemporaryIds, updateStateOnChange])

  /** handleContentChange for a contentEditable line. The browser has already
   *  drawn the text, so the page around it (word counts, pagination) can catch
   *  up between keystrokes. Not for a controlled input or textarea: those need
   *  their value back at once. */
  const handleTextChange = useCallback((id: string, content: string, isUnit: boolean) => {
    startTransition(() => handleContentChange(id, content, isUnit))
  }, [handleContentChange])

  const refreshDocument = useCallback(async () => {
    if (!userId) return
    const fresh = await getFullProject(projectId, userId)
    setUnits(fresh.scenes ?? [])
  }, [projectId, setUnits, userId])

  return { handleContentChange, handleTextChange, refreshDocument }
}
