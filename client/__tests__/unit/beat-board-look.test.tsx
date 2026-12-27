import { fireEvent, render, renderHook, act, screen } from "@testing-library/react"
import { createRef, type ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BeatCanvas } from "@/components/beat-board/BeatCanvas"
import { BEAT_COLORS, beatShades } from "@/components/beat-board/beatColors"
import { connectionPath } from "@/components/beat-board/connectionPath"
import { createLiveValue } from "@/components/beat-board/liveValue"
import { useBeatLook } from "@/components/beat-board/useBeatLook"
import type { Beat, Connection } from "@/services/beat"
import type { Drawing } from "@/services/beat-board"

const beat = (id: string, patch: Partial<Beat> = {}) => ({
  id, title: `Beat ${id}`, description: "Something happens.", color: "#dbeafe", order: 0, act: 1,
  startPage: 1, endPage: 3, position: { x: 0, y: 0 }, width: 250, height: 150, ...patch,
}) as unknown as Beat

function board(beats: Beat[], patch: Partial<ComponentProps<typeof BeatCanvas>> = {}) {
  const noop = () => {}
  const props = {
    look: "cards", surfaceRef: createRef(), beats, connections: [], drawings: [], isLoading: false,
    drawing: { tool: "select", draft: createLiveValue(), onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, eraseShape: noop },
    dragPreview: createLiveValue(), tempConnection: createLiveValue(), editingField: null, colorPickerOpen: null, ...patch,
  } as unknown as ComponentProps<typeof BeatCanvas>
  return render(<BeatCanvas {...props} />)
}
const card = (container: HTMLElement) => container.querySelector<HTMLElement>("[data-beat-card]")!

describe("beat colours", () => {
  it("draws every colour the old board could store from the palette", () => {
    const old = ["#fef3c7", "#fed7aa", "#dbeafe", "#dcfce7", "#f3e8ff", "#fce7f3", "#f3f4f6", "#fee2e2", "#ecfdf5", "#fef7cd", "#e0f2fe", "#F1F5F9"]
    for (const color of old) expect(beatShades(color).id, color).not.toBeNull()
    expect(new Set(BEAT_COLORS.map((color) => color.value)).size).toBe(BEAT_COLORS.length)
  })

  it("keeps a colour from outside the palette recognisable", () => {
    expect(beatShades("#ff0000")).toMatchObject({ id: null, tint: expect.stringContaining("#ff0000") })
  })
})

describe("beat board looks", () => {
  beforeEach(() => localStorage.clear())

  it("fills the card only on tinted paper", () => {
    expect(card(board([beat("a")]).container).style.backgroundColor).toBe("")
    expect(card(board([beat("a")], { look: "tinted" }).container).style.backgroundColor).toBe("var(--beat-slate)")
  })

  it("remembers the choice for the next board", () => {
    const { result } = renderHook(() => useBeatLook())
    expect(result.current[0]).toBe("cards")
    act(() => result.current[1]("tinted"))
    expect(result.current[0]).toBe("tinted")
    expect(renderHook(() => useBeatLook()).result.current[0]).toBe("tinted")
  })

  it("prompts on an empty beat, until something is written or a colour is picked", () => {
    const empty = { title: "New Beat", description: "", color: "#fef3c7" }
    const { container } = board([beat("a", empty)], { look: "tinted" })
    expect(container.textContent).toContain("What happens here?")
    expect(card(container).style.backgroundColor).toBe("")
    expect(card(board([beat("a", { ...empty, color: "#dcfce7" })], { look: "tinted" }).container).style.backgroundColor).toBe("var(--beat-sage)")
  })

  it("reads a single page as one page", () => {
    expect(board([beat("a")]).container.textContent).toContain("p. 1–3")
    expect(board([beat("a", { startPage: 8, endPage: 8 })]).container.textContent).toContain("p. 8")
    expect(board([beat("a", { startPage: undefined, endPage: undefined })]).container.textContent).toContain("No pages yet")
  })

  it("lets the writer move between the two page fields without closing them", () => {
    const handleFieldBlur = vi.fn()
    board([beat("a")], { editingField: { beatId: "a", field: "startPage" }, handleFieldBlur })
    const [first, last] = [screen.getByLabelText("First page"), screen.getByLabelText("Last page")]
    fireEvent.blur(first, { relatedTarget: last })
    expect(handleFieldBlur).not.toHaveBeenCalled()
    fireEvent.blur(last, { relatedTarget: null })
    expect(handleFieldBlur).toHaveBeenCalledOnce()
  })
})

describe("arrows", () => {
  it("leave and arrive straight on, short of both cards", () => {
    const { line, middle } = connectionPath({ x: 100, y: 50 }, "right", { x: 300, y: 150 }, "left")
    expect(line).toBe("M 108 50 C 200 50 200 150 292 150")
    expect(middle).toEqual({ x: 200, y: 100 })
  })

  it("drawn by hand keep their head in the colour of the line", () => {
    const drawings = [{ id: "d", kind: "arrow", data: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], color: "#1d4ed8", width: 2 } }] as unknown as Drawing[]
    const path = board([], { drawings }).container.querySelector("[data-drawing-id='d'] path")!
    expect(path.getAttribute("d")).toBe("M 0 0 L 100 0 M 88 -7.2 L 100 0 L 88 7.2")
    expect(path.getAttribute("stroke")).toBe("#1d4ed8")
  })

  it("can be deleted by mouse or keyboard", () => {
    const handleDeleteConnection = vi.fn()
    const connections = [{ id: "c", fromId: "a", toId: "b", fromSide: "right", toSide: "left" }] as unknown as Connection[]
    board([beat("a"), beat("b", { position: { x: 500, y: 80 } })], { connections, handleDeleteConnection })
    const remove = screen.getByRole("button", { name: "Delete the arrow from Beat a to Beat b" })
    fireEvent.click(remove)
    fireEvent.keyDown(remove, { key: "Enter" })
    fireEvent.keyDown(remove, { key: "a" })
    expect(handleDeleteConnection.mock.calls).toEqual([["c"], ["c"]])
  })
})
