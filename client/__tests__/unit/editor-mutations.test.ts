import { act, renderHook } from "@testing-library/react"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useEditorMutations } from "@/components/editor/shared/useEditorMutations"
import type { Scene } from "@/services/project"

const { createScene, createSceneElement, deleteScene, deleteScriptElement, setScenePositions } = vi.hoisted(() => ({
  deleteScene: vi.fn(),
  setScenePositions: vi.fn(),
  createScene: vi.fn(),
  createSceneElement: vi.fn(),
  deleteScriptElement: vi.fn(),
}))

vi.mock("@/services/project", () => ({ createScene, createSceneElement }))
vi.mock("@/services/editor", () => ({ deleteScene, deleteScriptElement, setScenePositions }))

const initial: Scene[] = [{
  id: "unit-1",
  project_id: "project-1",
  scene_heading: "One",
  content: "",
  order_index: 0,
  created_at: "",
  updated_at: "",
  elements: [{
    id: "element-1",
    project_id: "project-1",
    scene_id: "unit-1",
    element_type: "paragraph",
    content: "First",
    line_number: 0,
    formatting: {},
    created_at: "",
    updated_at: "",
  }],
}]

describe("useEditorMutations", () => {
  beforeEach(() => vi.clearAllMocks())

  it("creates units and inserts and deletes ordered elements through one state path", async () => {
    createScene.mockResolvedValue({ ...initial[0], id: "unit-2", scene_heading: "Two", order_index: 1, elements: undefined })
    createSceneElement.mockResolvedValue({
      id: "element-2", project_id: "project-1", scene_id: "unit-1", element_type: "dialogue",
      content: "Second", line_number: 1, formatting: {}, created_at: "", updated_at: "",
    })
    deleteScriptElement.mockResolvedValue(undefined)

    const { result } = renderHook(() => {
      const [units, setUnits] = useState(initial)
      return {
        units,
        ...useEditorMutations({ projectId: "project-1", userId: "user-1", units, setUnits }),
      }
    })

    await act(async () => { await result.current.createUnit({ title: "Two" }) })
    expect(result.current.units.map((unit) => unit.id)).toEqual(["unit-1", "unit-2"])
    expect(createScene).toHaveBeenCalledWith("project-1", "user-1", expect.objectContaining({ order_index: 1 }))

    await act(async () => {
      await result.current.insertElement("unit-1", { elementType: "dialogue", content: "Second", afterIndex: 0 })
    })
    expect(result.current.units[0].elements?.map((element) => element.id)).toEqual(["element-1", "element-2"])

    await act(async () => { await result.current.deleteElement("unit-1", "element-1") })
    expect(result.current.units[0].elements?.map((element) => element.id)).toEqual(["element-2"])
    expect(deleteScriptElement).toHaveBeenCalledWith("element-1")
  })

  it("adds after the last element once a delete has left a gap in the positions", async () => {
    const line = (id: string, line_number: number) => ({ ...initial[0].elements![0], id, line_number })
    createSceneElement.mockImplementation(async (_p, _s, _u, input: { order_index: number }) => line("new", input.order_index))
    const { result } = renderHook(() => {
      const [units, setUnits] = useState<Scene[]>([{ ...initial[0], elements: [line("a", 0), line("c", 2)] }])
      return { units, ...useEditorMutations({ projectId: "project-1", userId: "user-1", units, setUnits }) }
    })

    await act(async () => { await result.current.insertElement("unit-1", { elementType: "paragraph", afterIndex: 1 }) })
    expect(result.current.units[0].elements?.map((element) => [element.id, element.line_number])).toEqual([["a", 0], ["c", 2], ["new", 3]])
  })

  it("inserts a unit at a taken position and moves later ones down", async () => {
    const units = [initial[0], { ...initial[0], id: "unit-2", order_index: 1 }]
    createScene.mockResolvedValue({ ...initial[0], id: "between", order_index: 1, elements: undefined })
    const { result } = renderHook(() => {
      const [current, setUnits] = useState(units)
      return { current, ...useEditorMutations({ projectId: "project-1", userId: "user-1", units: current, setUnits }) }
    })
    await act(async () => { await result.current.createUnit({ orderIndex: 1 }) })
    expect(createScene).toHaveBeenCalledWith("project-1", "user-1", expect.objectContaining({ order_index: 1 }))
    expect(result.current.current.map((unit) => [unit.id, unit.order_index])).toEqual([["unit-1", 0], ["between", 1], ["unit-2", 2]])
  })

  const three = () => {
    const units = ["a", "b", "c"].map((id, order_index) => ({ ...initial[0], id, order_index }))
    return renderHook(() => {
      const [current, setUnits] = useState(units)
      return { ids: current.map((unit) => unit.id).join(""), ...useEditorMutations({ projectId: "project-1", userId: "user-1", units: current, setUnits }) }
    }).result
  }

  it("moves a unit, and puts it back when that can't be stored", async () => {
    const result = three()
    await act(async () => { await result.current.moveUnit("a", 2) })
    expect(result.current.ids).toBe("bca")
    expect(setScenePositions).toHaveBeenCalledWith("project-1", [{ id: "b", order_index: 0 }, { id: "c", order_index: 1 }, { id: "a", order_index: 2 }])
    setScenePositions.mockRejectedValueOnce(new Error("offline"))
    await act(async () => { await expect(result.current.moveUnit("a", 0)).rejects.toThrow("offline") })
    expect(result.current.ids).toBe("bca")
  })

  it("stores moves one after another", async () => {
    const result = three()
    let finish = () => {}
    setScenePositions.mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
    await act(async () => { void result.current.moveUnit("a", 1) })
    await act(async () => { void result.current.moveUnit("a", 2) })
    expect(result.current.ids).toBe("bca")
    expect(setScenePositions).toHaveBeenCalledTimes(1)
    await act(async () => finish())
    expect(setScenePositions).toHaveBeenCalledTimes(2)
  })

  it("deletes a unit, and puts it back when that can't be stored", async () => {
    const result = three()
    await act(async () => { await result.current.deleteUnit("a") })
    expect(result.current.ids).toBe("bc")
    deleteScene.mockRejectedValueOnce(new Error("offline"))
    await act(async () => { await expect(result.current.deleteUnit("b")).rejects.toThrow("offline") })
    expect(result.current.ids).toBe("bc")
  })
})
