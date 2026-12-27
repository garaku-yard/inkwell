"use client"

import { useCallback } from "react"
import type { Dispatch, SetStateAction } from "react"

import { insertPosition, placeInserted } from "@/lib/editor/element-positions"
import { nextSceneOrder, placeCreatedScene } from "@/lib/editor/scene-order"
import { deleteScriptElement } from "@/services/editor"
import {
  createScene,
  createSceneElement,
  type ProjectElement,
  type Scene,
} from "@/services/project"

interface UseEditorMutationsOptions {
  projectId: string
  userId?: string
  units: Scene[]
  setUnits: Dispatch<SetStateAction<Scene[]>>
}

interface CreateUnitInput {
  title?: string
  content?: string
  /** Position to take, moving the unit there and later ones down. Last by default. */
  orderIndex?: number
}

interface InsertElementInput {
  elementType: string
  content?: string
  afterIndex?: number
  /** Per-element attributes the new element starts with. */
  formatting?: Record<string, string>
}

/** Shared structural writes for Scene[]-backed editors. Format code chooses
 * element types, seed content, focus behavior, transformations, and error UI. */
export function useEditorMutations({ projectId, userId, units, setUnits }: UseEditorMutationsOptions) {
  const createUnit = useCallback(async ({ title = "", content = "", orderIndex }: CreateUnitInput = {}) => {
    if (!userId) return null
    const created = await createScene(projectId, userId, {
      scene_heading: title,
      content,
      order_index: orderIndex ?? nextSceneOrder(units),
    })
    const unit = { ...created, elements: created.elements ?? [] }
    setUnits((current) => (orderIndex === undefined ? [...current, unit] : placeCreatedScene(current, { ...unit, order_index: orderIndex })))
    return unit
  }, [projectId, setUnits, units, userId])

  const insertElement = useCallback(async (
    unitId: string,
    { elementType, content = "", afterIndex, formatting }: InsertElementInput,
  ): Promise<ProjectElement | null> => {
    if (!userId) return null
    const unit = units.find((item) => item.id === unitId)
    if (!unit) return null
    const insertAt = afterIndex === undefined ? (unit.elements?.length ?? 0) : afterIndex + 1
    const element = await createSceneElement(projectId, unitId, userId, {
      element_type: elementType,
      content,
      order_index: insertPosition(unit.elements ?? [], insertAt),
      ...(formatting && { formatting }),
    })
    setUnits((current) => current.map((item) => {
      if (item.id !== unitId) return item
      return { ...item, elements: placeInserted(item.elements ?? [], insertAt, element) }
    }))
    return element
  }, [projectId, setUnits, units, userId])

  const deleteElement = useCallback(async (unitId: string, elementId: string) => {
    setUnits((current) => current.map((unit) => (
      unit.id === unitId
        ? { ...unit, elements: (unit.elements ?? []).filter((element) => element.id !== elementId) }
        : unit
    )))
    await deleteScriptElement(elementId)
  }, [setUnits])

  return { createUnit, insertElement, deleteElement }
}
