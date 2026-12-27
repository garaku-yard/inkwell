import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DeletePageDialog } from "@/components/editor/comic/DeletePageDialog"
import { PageFlowDialog } from "@/components/editor/comic/PageFlowDialog"
import type { Scene } from "@/services/project"

const pages = ["One", "Two", "Three"].map((scene_heading, order_index) => ({
  id: `p${order_index}`, project_id: "c", scene_heading, content: "", order_index, created_at: "", updated_at: "", elements: [],
})) as Scene[]

function openFlow() {
  const onMovePage = vi.fn()
  const onOpenPage = vi.fn()
  render(<PageFlowDialog pages={pages} onOpenPage={onOpenPage} onMovePage={onMovePage} />)
  fireEvent.click(screen.getByRole("button", { name: "Page flow" }))
  const card = (id: string) => document.querySelector<HTMLElement>(`[data-flow-page="${id}"]`)!
  return { onMovePage, onOpenPage, card }
}

describe("moving pages in Page flow", () => {
  afterEach(() => { Reflect.deleteProperty(document, "elementFromPoint") })

  it("gives a dragged page the place of the one it is dropped on, without opening it", () => {
    const { onMovePage, onOpenPage, card } = openFlow()
    const page = card("p0")
    page.setPointerCapture = vi.fn()
    document.elementFromPoint = () => card("p2")
    fireEvent.pointerDown(page, { button: 0, buttons: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(page, { buttons: 1, clientX: 90, clientY: 90 })
    fireEvent.pointerUp(page, { clientX: 90, clientY: 90 })
    fireEvent.click(page)
    expect(onMovePage).toHaveBeenCalledWith("p0", 2)
    expect(onOpenPage).not.toHaveBeenCalled()
  })

  it("still opens a page that is only clicked", () => {
    const { onMovePage, onOpenPage, card } = openFlow()
    fireEvent.pointerDown(card("p1"), { button: 0, buttons: 1, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(card("p1"), { buttons: 1, clientX: 11, clientY: 10 })
    fireEvent.pointerUp(card("p1"))
    fireEvent.click(card("p1"))
    expect(onOpenPage).toHaveBeenCalledWith("p1")
    expect(onMovePage).not.toHaveBeenCalled()
  })

  it("moves with Alt and an arrow key, but not past the ends", () => {
    const { onMovePage, card } = openFlow()
    fireEvent.keyDown(card("p1"), { key: "ArrowLeft", altKey: true })
    expect(onMovePage).toHaveBeenLastCalledWith("p1", 0)
    fireEvent.keyDown(card("p0"), { key: "ArrowLeft", altKey: true })
    fireEvent.keyDown(card("p2"), { key: "ArrowRight", altKey: true })
    expect(onMovePage).toHaveBeenCalledTimes(1)
  })
})

describe("deleting a page", () => {
  it("says what goes with it, and deletes only when confirmed", () => {
    const onDelete = vi.fn()
    const onClose = vi.fn()
    render(<DeletePageDialog page={{ id: "p1", label: "Page 2", title: "The arrival", panels: 3, comments: 1 }} onClose={onClose} onDelete={onDelete} />)
    expect(screen.getByRole("dialog")).toHaveTextContent("Delete page 2?“The arrival” and everything on the page, including 3 panels and 1 comment, will be deleted.")
    fireEvent.click(screen.getByRole("button", { name: "Keep page" }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onDelete).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole("button", { name: "Delete page" }))
    expect(onClose).toHaveBeenCalledTimes(2)
    expect(onDelete).toHaveBeenCalledWith("p1")
  })
})
