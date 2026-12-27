import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { InteractiveFictionEditor } from "@/components/editor/InteractiveFictionEditor"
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
vi.mock("@/services/editor", () => ({ deleteScriptElement: h.deleteElement, updateScriptElement: vi.fn(), deleteScene: vi.fn(), setScenePositions: vi.fn() }))
vi.mock("@/services/project", () => ({
  createScene: h.createScene, createSceneElement: h.createElement, getFullProject: vi.fn(),
  updateElementContent: h.save, updateSceneHeading: h.save, updateSceneContent: vi.fn(),
}))

const line = (id: string, element_type: string, content: string, line_number: number, scene_id = "s") => ({
  id, project_id: "p", scene_id, element_type, content, line_number, formatting: {}, created_at: "", updated_at: "",
})
const scene = (id: string, scene_heading: string, order_index: number, elements: ReturnType<typeof line>[]) =>
  ({ id, project_id: "p", scene_heading, content: "", order_index, created_at: "", updated_at: "", elements })
const project = () => ({
  id: "p", title: "T", category: "interactive_fiction",
  scenes: [
    scene("s", "Start", 0, [
      line("b1", "body", "You wake.", 0), line("b2", "body", "It is dark.", 1),
      line("c1", "choice", "[[Look -> Cellar]]", 2), line("c2", "choice", "[[Run -> Forest]]", 3),
    ]),
    scene("s2", "Cellar", 1, [line("d1", "body", "Stairs.", 0, "s2")]),
  ],
}) as unknown as FullProject

const node = (id: string) => document.getElementById(id) as HTMLElement
const pause = async (ms: number) => { await act(async () => { await new Promise((done) => setTimeout(done, ms)) }) }
const type = async (id: string, text: string) => {
  await act(async () => { node(id).textContent = text; fireEvent.input(node(id)) })
}

/** Types with the caret left at the end, where the link suggestions look. */
const typeAtCaret = async (id: string, text: string) => {
  await act(async () => {
    node(id).focus()
    node(id).textContent = text
    window.getSelection()!.selectAllChildren(node(id))
    window.getSelection()!.collapseToEnd()
    fireEvent.input(node(id))
  })
}
const suggestions = () => screen.queryAllByRole("option").map((option) => option.textContent)

describe("writing interactive fiction", () => {
  beforeEach(async () => {
    // jsdom's ranges have no layout.
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0)
    vi.clearAllMocks()
    h.createElement.mockImplementation(async (_p: string, _s: string, _u: string, input: { element_type: string; content: string; order_index: number }) =>
      line("new", input.element_type, input.content, input.order_index))
    h.deleteElement.mockResolvedValue(undefined)
    h.save.mockResolvedValue(undefined)
    h.createScene.mockImplementation(async (_p: string, _u: string, input: object) => ({ id: "s3", project_id: "p", ...input }))
    render(<InteractiveFictionEditor projectData={project()} />)
    await pause(40)
  })

  it("a run of letters redraws only its own element, once it pauses", async () => {
    h.rendered.length = 0
    for (const text of ["It is dar", "It is da", "It is d"]) await type("el-b2", text)
    // The save label redraws the one title on screen; the elements must not.
    const elements = () => h.rendered.filter((id) => id.startsWith("el-"))
    expect(elements()).toEqual([])
    await pause(200)
    expect(new Set(elements())).toEqual(new Set(["el-b2"]))
    expect(node("el-b2").textContent).toBe("It is d")
  })

  it("suggests passages at once, without waiting for the pause", async () => {
    await typeAtCaret("el-b2", "Go to [[Ce")
    expect(suggestions()).toEqual(["Cellar", "Create Ce"])
    await typeAtCaret("el-b2", "Go to [[Cel")
    expect(suggestions()).toEqual(["Cellar", "Create Cel"])
    fireEvent.mouseDown(screen.getByRole("option", { name: "Cellar" }))
    expect(node("el-b2").textContent).toBe("Go to [[Cellar]]")
    expect(suggestions()).toEqual([])
    await pause(200)
    expect(node("el-b2").textContent).toBe("Go to [[Cellar]]")
    cleanup()
    expect(h.save).toHaveBeenCalledWith("b2", "u", "Go to [[Cellar]]")
  })

  it("keys used by the open suggestions don't also act on the line", async () => {
    await typeAtCaret("el-b1", "[[Ce")
    await act(async () => { fireEvent.keyDown(node("el-b1"), { key: "ArrowDown" }) })
    expect(document.activeElement).toBe(node("el-b1"))
    await act(async () => { fireEvent.keyDown(node("el-b1"), { key: "ArrowUp" }) })
    fireEvent.keyDown(node("el-b1"), { key: "Enter" })
    await pause(200)
    expect(node("el-b1").textContent).toBe("[[Cellar]]")
    expect(h.createElement).not.toHaveBeenCalled()

    fireEvent.keyDown(node("el-b1"), { key: "Enter" })
    expect(h.createElement).toHaveBeenCalledTimes(1)
  })

  it("creates the passage a new link names", async () => {
    await typeAtCaret("el-b2", "[[Attic")
    await act(async () => { fireEvent.mouseDown(screen.getByRole("option", { name: "Create Attic" })) })
    expect(node("el-b2").textContent).toBe("[[Attic]]")
    expect(h.createScene).toHaveBeenCalledWith("p", "u", expect.objectContaining({ scene_heading: "Attic", order_index: 2 }))
  })

  it("marks links as found or missing after the pause", async () => {
    expect(screen.getByRole("button", { name: 'Go to "Cellar"' })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^Missing passage "Forest"/ })).toBeInTheDocument()
    await type("el-c2", "[[Run -> Cellar]]")
    await pause(200)
    expect(screen.getAllByRole("button", { name: 'Go to "Cellar"' })).toHaveLength(2)
    fireEvent.click(screen.getAllByRole("button", { name: 'Go to "Cellar"' })[1])
    expect(node("head-s2")).toBeInTheDocument()
  })

  it("renaming a passage right after typing updates the links to it", async () => {
    fireEvent.click(screen.getByRole("button", { name: 'Go to "Cellar"' }))
    await act(async () => { node("head-s2").focus() })
    await type("head-s2", "Basement")
    await act(async () => { node("head-s2").blur() })
    await pause(200)
    expect(h.save).toHaveBeenCalledWith("c1", "u", "[[Look -> Basement]]")
  })

  it("saves the renamed links even while other changes are still being drawn", async () => {
    fireEvent.click(screen.getByRole("button", { name: 'Go to "Cellar"' }))
    await act(async () => { node("head-s2").focus() })
    await act(async () => {
      // An input's change is still queued when the title loses focus.
      node("el-d1").textContent = "Steep stairs."
      fireEvent.input(node("el-d1"))
      node("head-s2").textContent = "Basement"
      fireEvent.input(node("head-s2"))
      fireEvent.pointerDown(document.body)
      node("head-s2").blur()
    })
    await pause(200)
    expect(h.save).toHaveBeenCalledWith("c1", "u", "[[Look -> Basement]]")
    expect(h.save).not.toHaveBeenCalledWith("d1", "u", "Stairs.")
  })

  it("Enter right after typing keeps the text and adds a body at the end", async () => {
    node("el-b1").focus()
    await type("el-b1", "You wake up.")
    fireEvent.keyDown(node("el-b1"), { key: "Enter" })
    await pause(80)
    expect(node("el-b1").textContent).toBe("You wake up.")
    expect(h.createElement).toHaveBeenCalledWith("p", "s", "u", expect.objectContaining({ element_type: "body", order_index: 4 }))
    expect(node("el-new")).toBeInTheDocument()
  })
})
