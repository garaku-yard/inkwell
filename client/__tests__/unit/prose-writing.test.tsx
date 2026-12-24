import { act, cleanup, fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ProseEditor } from "@/components/editor/ProseEditor"
import type { FullProject } from "@/services/project"

const h = vi.hoisted(() => ({ rendered: [] as string[], createElement: vi.fn(), deleteElement: vi.fn(), createScene: vi.fn(), save: vi.fn() }))
vi.mock("@/components/editor/shared/StableContentEditable", async (original) => {
  const actual = await original<typeof import("@/components/editor/shared/StableContentEditable")>()
  const { createElement, forwardRef } = await import("react")
  type Props = React.ComponentProps<typeof actual.StableContentEditable>
  return {
    ...actual,
    StableContentEditable: forwardRef<import("@/components/editor/shared/StableContentEditable").StableContentEditableHandle, Props>(
      function Counted(props, ref) {
        h.rendered.push(props.id ?? "")
        return createElement(actual.StableContentEditable, { ...props, ref })
      },
    ),
  }
})
vi.mock("@/lib/AuthContext", () => { const user = { id: "u" }; return { useAuth: () => ({ user }) } })
vi.mock("@/lib/ThemeContext", () => ({ useTheme: () => ({ editorFontStack: () => "serif" }) }))
vi.mock("@/hooks/use-toast", () => { const toast = vi.fn(); return { useToast: () => ({ toast }), toast } })
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/" }))
vi.mock("@/components/editor/shared/ProjectShell", () => ({ ProjectShell: ({ children }: { children: ReactNode }) => <div>{children}</div> }))
vi.mock("@/components/editor/shared/useEditorComments", () => { const comments: never[] = []; return { useEditorComments: () => ({ comments }) } })
vi.mock("@/components/editor/AIChatPanel", () => ({ AIChatPanel: () => null }))
vi.mock("@/services/editor", () => ({ deleteScriptElement: h.deleteElement, updateScriptElement: vi.fn() }))
vi.mock("@/services/project", () => ({
  createScene: h.createScene, createSceneElement: h.createElement, getFullProject: vi.fn(),
  updateElementContent: h.save, updateSceneHeading: h.save, updateSceneContent: vi.fn(),
}))

const line = (id: string, content: string, line_number: number) => ({
  id, project_id: "p", scene_id: "s", element_type: "paragraph", content, line_number, formatting: {}, created_at: "", updated_at: "",
})
const project = () => ({
  id: "p", title: "T", category: "novel",
  scenes: [{
    id: "s", project_id: "p", scene_heading: "One", content: "", order_index: 0, created_at: "", updated_at: "",
    elements: [line("a", "First line", 0), line("b", "", 1), line("c", "Third line", 2)],
  }],
}) as unknown as FullProject

const node = (id: string) => document.getElementById(id) as HTMLElement
const lines = () => [...document.querySelectorAll("[id^='el-']")].map((el) => el.id)
// Twice: act holds renders back until it ends, and the caret moves after one.
const settle = async () => {
  for (let i = 0; i < 2; i++) await act(async () => { await new Promise((done) => setTimeout(done, 40)) })
}
const type = async (id: string, text: string) => {
  await act(async () => { node(id).textContent = text; fireEvent.input(node(id)) })
}

describe("writing in prose", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    let next = 0
    h.createElement.mockImplementation(async (_p: string, _s: string, _u: string, input: { content: string; order_index: number }) =>
      line(`new${++next}`, input.content, input.order_index))
    h.createScene.mockImplementation(async (_p: string, _u: string, input: object) => ({ id: "s2", project_id: "p", ...input }))
    h.deleteElement.mockResolvedValue(undefined)
    h.save.mockResolvedValue(undefined)
    render(<ProseEditor projectData={project()} />)
    await settle()
  })

  it("typing redraws only the line being typed in", async () => {
    await act(async () => node("el-c").focus())
    h.rendered.length = 0
    await type("el-c", "Third line, longer")
    await act(async () => { await new Promise((done) => setTimeout(done, 200)) })
    expect(new Set(h.rendered)).toEqual(new Set(["el-c"]))
    expect(node("el-c").textContent).toBe("Third line, longer")
  })

  it("Backspace on an empty line puts the caret at the end of the line above, without waiting for the delete", async () => {
    h.deleteElement.mockReturnValue(new Promise(() => {}))
    node("el-b").focus()
    await act(async () => { fireEvent.keyDown(node("el-b"), { key: "Backspace" }) })
    expect(document.activeElement).toBe(node("el-a"))
    const range = window.getSelection()!.getRangeAt(0)
    const before = document.createRange()
    before.selectNodeContents(node("el-a"))
    before.setEnd(range.startContainer, range.startOffset)
    expect(before.toString()).toBe("First line")
    expect(lines()).toEqual(["el-a", "el-c"])
  })

  it("Enter adds the next line at once", async () => {
    node("el-a").focus()
    fireEvent.keyDown(node("el-a"), { key: "Enter" })
    expect(h.createElement).toHaveBeenCalledTimes(1)
    await settle()
    expect(lines()).toEqual(["el-a", "el-new1", "el-b", "el-c"])
    expect(document.activeElement).toBe(node("el-new1"))
  })

  it("double Enter starts a chapter and leaves no empty line behind", async () => {
    node("el-c").focus()
    fireEvent.keyDown(node("el-c"), { key: "Enter" })
    await settle()
    fireEvent.keyDown(node("el-new1"), { key: "Enter" })
    await settle()
    expect(h.createScene).toHaveBeenCalledTimes(1)
    expect(h.deleteElement).toHaveBeenCalledWith("new1")
    expect(lines().slice(0, 3)).toEqual(["el-a", "el-b", "el-c"])
    expect(document.activeElement).toBe(node("head-s2"))
  })

  it("Enter, a letter, Enter is two lines, not a chapter", async () => {
    node("el-c").focus()
    fireEvent.keyDown(node("el-c"), { key: "Enter" })
    await settle()
    await type("el-new1", "x")
    fireEvent.keyDown(node("el-new1"), { key: "Enter" })
    await settle()
    expect(h.createScene).not.toHaveBeenCalled()
    expect(lines()).toEqual(["el-a", "el-b", "el-c", "el-new1", "el-new2"])
    expect(node("el-new1").textContent).toBe("x")
  })

  it("a run of letters redraws nothing until it pauses", async () => {
    h.rendered.length = 0
    for (const text of ["Third lin", "Third li", "Third l"]) await type("el-c", text)
    expect(h.rendered).toEqual([])
    await act(async () => { await new Promise((done) => setTimeout(done, 200)) })
    expect(h.rendered).toEqual(["el-c"])
    expect(node("el-c").textContent).toBe("Third l")
  })

  it("Enter right after typing works on the typed text", async () => {
    node("el-c").focus()
    await type("el-c", "Third line, longer")
    h.rendered.length = 0
    fireEvent.keyDown(node("el-c"), { key: "Enter" })
    expect(h.rendered).toContain("el-c")
    await settle()
    expect(lines()).toEqual(["el-a", "el-b", "el-c", "el-new1"])
    expect(node("el-c").textContent).toBe("Third line, longer")
  })

  it("saves what was typed when the editor closes before the pause", async () => {
    await type("el-c", "Last words")
    cleanup()
    expect(h.save).toHaveBeenCalledWith("c", "u", "Last words")
  })
})
