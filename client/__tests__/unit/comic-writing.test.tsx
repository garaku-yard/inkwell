import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ComicScriptEditor } from "@/components/editor/ComicScriptEditor"
import type { FullProject } from "@/services/project"

const h = vi.hoisted(() => ({ rendered: [] as string[], createElement: vi.fn(), deleteElement: vi.fn(), save: vi.fn() }))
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
  createScene: vi.fn(), updateProject: vi.fn(), createSceneElement: h.createElement, getFullProject: vi.fn(),
  updateElementContent: h.save, updateSceneHeading: h.save, updateSceneContent: vi.fn(),
}))

const TYPES = { p1: "panel", c1: "character", b1: "balloon", b2: "balloon", n1: "artist_note", t1: "transition" }
const line = (id: string, element_type: string, content: string, line_number: number) => ({
  id, project_id: "p", scene_id: "s", element_type, content, line_number, formatting: {}, created_at: "", updated_at: "",
})
const project = () => ({
  id: "p", title: "T", category: "comic_script",
  scenes: [{
    id: "s", project_id: "p", scene_heading: "One", content: "", order_index: 0, created_at: "", updated_at: "",
    elements: Object.entries(TYPES).map(([id, type], index) => line(id, type, id === "b1" ? "" : `Text ${id}`, index)),
  }],
}) as unknown as FullProject

const node = (id: string) => document.getElementById(id) as HTMLElement
const pause = async (ms: number) => { await act(async () => { await new Promise((done) => setTimeout(done, ms)) }) }
const type = async (id: string, text: string) => {
  await act(async () => { node(id).textContent = text; fireEvent.input(node(id)) })
}

describe("writing in a comic script", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    h.createElement.mockImplementation(async (_p: string, _s: string, _u: string, input: { element_type: string; content: string; order_index: number }) =>
      line("new", input.element_type, input.content, input.order_index))
    h.deleteElement.mockResolvedValue(undefined)
    h.save.mockResolvedValue(undefined)
    render(<ComicScriptEditor projectData={project()} />)
    await pause(40)
  })

  it("a run of letters redraws only its own line, once it pauses", async () => {
    h.rendered.length = 0
    for (const text of ["Text p", "Text ", "Tex"]) await type("el-p1", text)
    expect(h.rendered).toEqual([])
    await pause(200)
    expect(new Set(h.rendered)).toEqual(new Set(["el-p1"]))
    expect(node("el-p1").textContent).toBe("Tex")
  })

  it("renumbers the lettering after the pause", async () => {
    expect(node("el-b2").parentElement).toHaveTextContent(/^1/)
    await type("el-b1", "Now it speaks")
    await pause(200)
    expect(node("el-b1").parentElement).toHaveTextContent(/^1/)
    expect(node("el-b2").parentElement).toHaveTextContent(/^2/)
  })

  it("Enter right after typing keeps the typed text and adds the next line", async () => {
    node("el-b2").focus()
    await type("el-b2", "Run!")
    fireEvent.keyDown(node("el-b2"), { key: "Enter" })
    await pause(80)
    expect(node("el-b2").textContent).toBe("Run!")
    expect([...document.querySelectorAll("[id^='el-']")].map((el) => el.id)).toEqual(["el-p1", "el-c1", "el-b1", "el-b2", "el-new", "el-n1", "el-t1"])
    expect(h.createElement).toHaveBeenCalledWith("p", "s", "u", expect.objectContaining({ element_type: "character", order_index: 4 }))
  })

  it("Backspace on an empty line goes to the line above", async () => {
    node("el-b1").focus()
    await act(async () => { fireEvent.keyDown(node("el-b1"), { key: "Backspace" }) })
    expect(document.activeElement).toBe(node("el-c1"))
    expect(node("el-b1")).toBeNull()
  })

  it("saves what was typed when the editor closes before the pause", async () => {
    await type("el-p1", "Last words")
    cleanup()
    expect(h.save).toHaveBeenCalledWith("p1", "u", "Last words")
  })

  it("keeps each kind of line's prompt", () => {
    expect(screen.getByText("Artist note")).toBeInTheDocument()
    expect(Object.keys(TYPES).map((id) => node(`el-${id}`).dataset.placeholder)).toEqual([
      "Panel description…", "CHARACTER", "Dialogue…", "Dialogue…", "For the artist…", "CUT TO—",
    ])
  })
})
