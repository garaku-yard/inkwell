import { act, renderHook } from "@testing-library/react"
import { useState, type KeyboardEvent } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { createScreenplayEnterTap, createScreenplayKeymap, type KeymapHandlers } from "@/components/editor/screenplay/keymap"
import { useScreenplayElements } from "@/components/editor/screenplay/useScreenplayElements"
import type { FullProject, Scene } from "@/services/project"

const h = vi.hoisted(() => ({ createScene: vi.fn(), createElement: vi.fn(), deleteScriptElement: vi.fn(), dissolveScene: vi.fn() }))
vi.mock("@/services/project", () => ({ createScene: h.createScene, createElement: h.createElement }))
vi.mock("@/services/editor", () => ({
  deleteScriptElement: h.deleteScriptElement, updateScriptElement: vi.fn(), deleteScene: vi.fn(), dissolveScene: h.dissolveScene,
}))

const scene = (id: string, order_index: number) => ({
  id, project_id: "p", scene_heading: id, content: "", order_index, created_at: "", updated_at: "",
  elements: [{
    id: `${id}-line`, project_id: "p", scene_id: id, element_type: "ACTION", content: "x",
    line_number: 1, formatting: {}, created_at: "", updated_at: "",
  }],
}) as Scene

function setup(activeElementId: string | null, spies: { toast?: () => void; onSceneDeleted?: () => void } = {}) {
  return renderHook(() => {
    const [project, setProject] = useState({ id: "p", scenes: [scene("one", 0), scene("two", 1)] } as FullProject)
    const handlers = useScreenplayElements({
      project, setProject, activeElementId, setActiveElementType: vi.fn(), flattenedScriptItems: [],
      allScenes: project.scenes ?? [], elementRefs: { current: new Map() }, scrollToElement: vi.fn(),
      focusElementAtEnd: vi.fn(), userId: "u", toast: vi.fn(), ...spies,
    })
    return { project, ...handlers }
  })
}

describe("adding a screenplay scene", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.createScene.mockImplementation(async (_p: string, _u: string, input: { order_index: number }) => ({
      ...scene("new", input.order_index), elements: undefined,
    }))
    h.deleteScriptElement.mockResolvedValue(undefined)
    h.createElement.mockImplementation(async (_p: string, _u: string, input: object) => ({ id: "added", ...input }))
  })

  it.each([
    ["a line in the first scene", "one-line", ["one", "new", "two"]],
    ["the first heading", "one", ["one", "new", "two"]],
    ["nothing", null, ["one", "two", "new"]],
  ])("with %s focused", async (_name, active, expected) => {
    const { result } = setup(active)
    await act(async () => result.current.handleAddNewScene())
    expect(result.current.project.scenes?.map((item) => item.id)).toEqual(expected)
    expect(result.current.project.scenes?.map((item) => item.order_index)).toEqual([0, 1, 2])
  })

  it.each([
    ["nothing", null],
    ["a deleted line", "gone"],
    ["a line in the last scene", "two-line"],
  ])("double Enter goes after the line it was pressed in when focus state says %s", async (_name, active) => {
    const { result } = setup(active)
    const keymap = createScreenplayKeymap({ ...result.current, handleFinalizeUpdate: vi.fn() } as KeymapHandlers, createScreenplayEnterTap())
    const event = { preventDefault: vi.fn(), currentTarget: document.createElement("div") } as unknown as KeyboardEvent<HTMLDivElement>
    const context = { elementId: "one-line", isScene: false, elementType: "ACTION" } as const
    await act(async () => {
      keymap.enter(event, context)
      keymap.enter(event, context)
    })
    expect(result.current.project.scenes?.map((item) => item.id)).toEqual(["one", "new", "two"])
    // The line the first Enter added is gone again.
    expect(result.current.project.scenes?.[0].elements?.map((el) => el.id)).toEqual(["one-line"])
    expect(h.deleteScriptElement).toHaveBeenCalledWith("added")
  })

  it("keeps a line turned into a heading after its scene", async () => {
    const { result } = setup("one-line")
    await act(async () => result.current.handleTransformElement("SCENE_HEADING"))
    expect(result.current.project.scenes?.map((item) => [item.id, item.order_index])).toEqual([["one", 0], ["new", 1], ["two", 2]])
  })

  it("turns a heading into a line above its own lines, and drops the scene", async () => {
    h.dissolveScene.mockResolvedValue([
      { id: "heading", scene_id: "one", element_type: "ACTION", content: "two", line_number: 2, formatting: {} },
      { id: "two-line", scene_id: "one", element_type: "ACTION", content: "stale", line_number: 3, formatting: {} },
    ])
    const onSceneDeleted = vi.fn()
    const { result } = setup("two", { onSceneDeleted })
    await act(async () => {
      result.current.handleTransformElement("ACTION")
      result.current.handleTransformElement("ACTION")
    })
    expect(h.dissolveScene).toHaveBeenCalledExactlyOnceWith("p", "two", "one", { element_type: "ACTION", content: "two", formatting: undefined })
    expect(result.current.project.scenes?.map((item) => item.id)).toEqual(["one"])
    expect(result.current.project.scenes?.[0].elements?.map((el) => [el.id, el.content, el.scene_id, el.line_number]))
      .toEqual([["one-line", "x", "one", 1], ["heading", "two", "one", 2], ["two-line", "x", "one", 3]])
    // This is what keeps a locked scene number, printed as OMITTED.
    expect(onSceneDeleted).toHaveBeenCalledWith(expect.objectContaining({ id: "two" }))
  })

  it("leaves the first heading alone and says why", async () => {
    const toast = vi.fn()
    const { result } = setup("one", { toast })
    await act(async () => result.current.handleTransformElement("ACTION"))
    expect(h.dissolveScene).not.toHaveBeenCalled()
    expect(result.current.project.scenes?.map((item) => item.id)).toEqual(["one", "two"])
    expect(toast).toHaveBeenCalledOnce()
  })

  it("changes nothing in the editor when storage fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    h.dissolveScene.mockRejectedValue(new Error("disk"))
    const { result } = setup("two")
    await act(async () => result.current.handleTransformElement("ACTION"))
    expect(result.current.project.scenes?.map((item) => item.id)).toEqual(["one", "two"])
  })
})
