/** Switching notes must not leave the browser's selection behind in the
 *  editor: WebKitGTK 2.50 paints it as a second caret. */
import { render } from "@testing-library/react"
import { beforeEach, describe, expect, it } from "vitest"

import { MarkdownEditor } from "@/components/editor/markdown/MarkdownEditor"

const editor = (id: number, value: string) => (
  <>
    <p>elsewhere</p>
    <MarkdownEditor documentId={id} value={value} onChange={() => {}} />
  </>
)

describe("MarkdownEditor selection when the document changes", () => {
  beforeEach(() => document.getSelection()?.removeAllRanges())

  it("drops a selection left in the editor", () => {
    const { container, rerender } = render(editor(1, "first"))
    document.getSelection()!.collapse(container.querySelector(".cm-line")!.firstChild, 2)
    rerender(editor(2, "second"))
    expect(container.querySelector(".cm-line")!.textContent).toBe("second")
    expect(document.getSelection()!.rangeCount).toBe(0)
  })

  it("keeps a selection that is somewhere else", () => {
    const { container, rerender } = render(editor(1, "first"))
    const text = container.querySelector("p")!.firstChild
    document.getSelection()!.collapse(text, 2)
    rerender(editor(2, "second"))
    expect(document.getSelection()!.anchorNode).toBe(text)
  })
})
