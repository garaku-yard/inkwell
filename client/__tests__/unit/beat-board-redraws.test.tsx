import { act, fireEvent, render } from "@testing-library/react"
import { useRef, useState, type ComponentProps, type ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BeatCanvas } from "@/components/beat-board/BeatCanvas"
import { useBeatConnections } from "@/components/beat-board/useBeatConnections"
import { useBeatDrag } from "@/components/beat-board/useBeatDrag"
import { useBeatResize } from "@/components/beat-board/useBeatResize"
import { useDrawing } from "@/components/beat-board/useDrawing"
import type { Beat, Connection } from "@/services/beat"
import type { Drawing } from "@/services/beat-board"

const h = vi.hoisted(() => ({ cardRenders: 0, createConnection: vi.fn(), createDrawing: vi.fn() }))
// Every card renders exactly one colour popover, so this counts card renders.
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: ReactNode }) => { h.cardRenders++; return <>{children}</> },
  PopoverTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  PopoverContent: () => null,
}))
vi.mock("@/services/beat", () => ({ createConnection: h.createConnection }))
vi.mock("@/services/beat-board", () => ({ createDrawing: h.createDrawing, deleteDrawing: vi.fn() }))

const CARDS = 10
const card = (i: number) => ({
  id: `b${i}`, title: `Beat ${i}`, description: "", color: "#fff", order: i, act: 1,
  position: { x: i * 300, y: 0 }, width: 260, height: 160,
}) as unknown as Beat

const onResized = vi.fn()
/** Called on each edit with how many cards were already edited. */
const onEdit = vi.fn()

function Board() {
  const [beats, setBeats] = useState(() => Array.from({ length: CARDS }, (_, i) => card(i)))
  const [connections, setConnections] = useState<Connection[]>([])
  const [drawings, setDrawings] = useState<Drawing[]>([])
  const [editingField, setEditingField] = useState<{ beatId: string; field: keyof Beat } | null>(null)
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const snapToGrid = (value: number) => Math.round(value / 20) * 20
  const drawing = useDrawing({ projectId: "p", surfaceRef, drawings, setDrawings })
  const drag = useBeatDrag({ beats, setBeats, surfaceRef, snapToGrid, onCommit: vi.fn() })
  const resize = useBeatResize({ beats, setBeats, dragPreview: drag.dragPreview, snapToGrid, onCommit: onResized })
  const connect = useBeatConnections({ projectId: "p", connections, setConnections, surfaceRef })
  // New handlers on every render, as on the real page.
  const props: ComponentProps<typeof BeatCanvas> = {
    look: "cards", surfaceRef, beats, connections, drawings, drawing, isLoading: false, editingField,
    colorPickerOpen: null, draggedBeat: null, movingBeatId: drag.movingBeatId, dragPreview: drag.dragPreview,
    isResizing: resize.isResizing, onMouseDownOnBeat: drag.onBeatMouseDown, onResizeMouseDown: resize.onResizeMouseDown,
    onDragStartOnBeat: () => {}, onDragEndOnBeat: () => {},
    handleFieldChange: (id, field, value) => {
      onEdit(beats.filter((beat) => beat.title.startsWith("edited")).length)
      setBeats(beats.map((beat) => (beat.id === id ? { ...beat, [field]: value } : beat)))
    },
    handleDoubleClick: (beatId, field) => setEditingField({ beatId, field }), handleFieldBlur: () => setEditingField(null),
    setColorPickerOpen: () => {}, handleChangeColor: () => {}, handleDeleteBeat: () => {}, handleUploadImage: () => {},
    handleConnectionStart: connect.onConnectionStart, handleConnectionEnd: connect.onConnectionEnd,
    handleDeleteConnection: () => {}, tempConnection: connect.tempConnection, isConnecting: connect.isConnecting,
    connectionStart: connect.connectionStart, onBoardDoubleClick: () => {}, onImageDrop: () => {},
  }
  return <div data-testid="page" onMouseMove={connect.onMouseMove} onMouseUp={connect.onMouseUp}><button onClick={() => drawing.setTool("pen")}>Pen</button><BeatCanvas {...props} /></div>
}

const frame = () => act(async () => { await new Promise((done) => requestAnimationFrame(done)) })
const setup = () => {
  const view = render(<Board />)
  h.cardRenders = 0
  return { ...view, cards: [...view.container.querySelectorAll<HTMLElement>("[data-beat-card]")] }
}

describe("Beat Board redraws", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.createConnection.mockImplementation(async (_p: string, input: object) => ({ id: "c", ...input }))
    h.createDrawing.mockImplementation(async (_p: string, input: object) => ({ id: "d", ...input }))
  })

  it("picking up, moving and dropping a card redraws that card only", async () => {
    const { cards } = setup()
    fireEvent.mouseDown(cards[2], { button: 0, clientX: 610, clientY: 10 })
    expect(h.cardRenders).toBe(1)
    fireEvent.mouseMove(window, { clientX: 643, clientY: 10 })
    await frame()
    expect(cards[2].style.left).toBe("633px")
    fireEvent.mouseUp(window)
    expect(cards[2].style.left).toBe("640px")
    expect(h.cardRenders).toBeLessThanOrEqual(4)
  })

  it("resizing follows the pointer, snaps on release and saves once", async () => {
    const { cards } = setup()
    fireEvent.mouseDown(cards[1].querySelector(".resize-handle")!, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: 33, clientY: 27 })
    await frame()
    expect([cards[1].style.width, cards[1].style.height]).toEqual(["293px", "187px"])
    expect(h.cardRenders).toBe(2)
    fireEvent.mouseUp(window)
    expect([cards[1].style.width, cards[1].style.height]).toEqual(["300px", "180px"])
    expect(onResized.mock.calls).toEqual([["b1", { width: 300, height: 180 }]])
  })

  it("keeps the minimum size, and saves nothing for a click on the handle", async () => {
    const { cards } = setup()
    const handle = cards[1].querySelector(".resize-handle")!
    fireEvent.mouseDown(handle, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.mouseUp(window)
    expect(onResized).not.toHaveBeenCalled()
    fireEvent.mouseDown(handle, { button: 0, clientX: 0, clientY: 0 })
    fireEvent.mouseMove(window, { clientX: -900, clientY: -900 })
    fireEvent.mouseUp(window)
    expect(onResized).toHaveBeenCalledWith("b1", { width: 200, height: 160 })
  })

  it("drawing redraws no cards, and keeps the stroke", async () => {
    const { container, getByTestId, getByText } = setup()
    fireEvent.click(getByText("Pen"))
    const layer = getByTestId("drawing-layer")
    fireEvent.pointerDown(layer, { clientX: 0, clientY: 0 })
    fireEvent.pointerMove(layer, { clientX: 10, clientY: 0 })
    fireEvent.pointerMove(layer, { clientX: 20, clientY: 5 })
    expect(layer.querySelector(":scope > path")?.getAttribute("d")).toBe("M 0 0 L 10 0 L 20 5")
    await act(async () => { fireEvent.pointerUp(layer) })
    expect(h.createDrawing.mock.calls[0][1].data.points).toHaveLength(3)
    expect(container.querySelector("[data-drawing-id='d'] path")).not.toBeNull()
    expect(h.cardRenders).toBe(0)
  })

  it("typing redraws one card and always uses the current handlers", () => {
    const { cards } = setup()
    for (const i of [0, 1]) {
      fireEvent.doubleClick(cards[i].querySelector("h3")!)
      h.cardRenders = 0
      fireEvent.change(cards[i].querySelector("input")!, { target: { value: `edited ${i}` } })
      expect(h.cardRenders).toBe(1)
    }
    // The second edit saw the first one, so it did not write over it.
    expect(onEdit.mock.calls).toEqual([[0], [1]])
    fireEvent.blur(cards[1].querySelector("input")!)
    expect(cards.slice(0, 2).map((el) => el.querySelector("h3")?.textContent)).toEqual(["edited 0", "edited 1"])
  })

  it("connecting two cards draws the arrow and saves it", async () => {
    const { container, cards, getByTestId } = setup()
    const handles = (el: HTMLElement) => el.querySelectorAll(".connection-handle")
    fireEvent.mouseDown(handles(cards[0])[1], { clientX: 260, clientY: 80 })
    fireEvent.mouseMove(getByTestId("page"), { clientX: 280, clientY: 90 })
    expect(container.querySelector("line[stroke-dasharray]")?.getAttribute("x2")).toBe("280")
    await act(async () => { fireEvent.mouseUp(handles(cards[1])[3]) })
    expect(h.createConnection).toHaveBeenCalledWith("p", { fromId: "b0", toId: "b1", fromSide: "right", toSide: "left" })
    expect(container.querySelector("line[stroke-dasharray]")).toBeNull()
    expect(container.querySelectorAll("[data-connection-id]")).toHaveLength(1)
    expect(h.cardRenders).toBe(0)
  })
})
