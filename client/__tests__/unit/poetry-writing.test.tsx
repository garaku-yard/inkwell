import { act, cleanup, fireEvent, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PoetryEditor } from "@/components/editor/PoetryEditor"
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

const line = (id: string, element_type: string, content: string, line_number: number, scene_id = "s") => ({
  id, project_id: "p", scene_id, element_type, content, line_number, formatting: {}, created_at: "", updated_at: "",
})
const scene = (id: string, scene_heading: string, order_index: number, elements: ReturnType<typeof line>[]) =>
  ({ id, project_id: "p", scene_heading, content: "", order_index, created_at: "", updated_at: "", elements })
const project = () => ({
  id: "p", title: "T", category: "poetry",
  scenes: [
    scene("s", "One", 0, [1, 2, 3, 4, 5].map((n) => line(`l${n}`, "line", `Line ${n}`, n - 1))),
    scene("s2", "Two", 1, [line("m1", "line", "Other poem", 0, "s2")]),
  ],
}) as unknown as FullProject

const node = (id: string) => document.getElementById(id) as HTMLElement
const pause = async (ms: number) => { await act(async () => { await new Promise((done) => setTimeout(done, ms)) }) }
const type = async (id: string, text: string) => {
  await act(async () => { node(id).textContent = text; fireEvent.input(node(id)) })
}

const lines = () => [...document.querySelectorAll("[id^='el-']")].map((el) => el.id)

describe("writing a poem", () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    h.createElement.mockImplementation(async (_p: string, _s: string, _u: string, input: { element_type: string; content: string; order_index: number }) =>
      line("new", input.element_type, input.content, input.order_index))
    h.deleteElement.mockResolvedValue(undefined)
    h.save.mockResolvedValue(undefined)
    render(<PoetryEditor projectData={project()} />)
    await pause(40)
  })

  it("a run of letters redraws only its own line, once it pauses", async () => {
    h.rendered.length = 0
    for (const text of ["Line", "Lin", "Li"]) await type("el-l2", text)
    expect(h.rendered).toEqual([])
    await pause(200)
    expect(new Set(h.rendered)).toEqual(new Set(["el-l2"]))
    expect(node("el-l2").textContent).toBe("Li")
  })

  it("Enter right after typing keeps the text and renumbers the lines below", async () => {
    expect(node("el-l5").parentElement).toHaveTextContent("5Line 5")
    node("el-l1").focus()
    await type("el-l1", "Changed")
    fireEvent.keyDown(node("el-l1"), { key: "Enter" })
    await pause(80)
    expect(node("el-l1").textContent).toBe("Changed")
    expect(lines()).toEqual(["el-l1", "el-new", "el-l2", "el-l3", "el-l4", "el-l5", "el-m1"])
    expect(node("el-l4").parentElement).toHaveTextContent("5Line 4")
    expect(node("el-l5").parentElement?.textContent).toBe("Line 5")
  })

  it("Backspace on an empty line goes to the line above", async () => {
    node("el-l2").focus()
    await type("el-l2", "")
    await act(async () => { fireEvent.keyDown(node("el-l2"), { key: "Backspace" }) })
    expect(document.activeElement).toBe(node("el-l1"))
    expect(node("el-l2")).toBeNull()
  })

  it("saves what was typed when the editor closes before the pause", async () => {
    await type("el-l3", "Last words")
    cleanup()
    expect(h.save).toHaveBeenCalledWith("l3", "u", "Last words")
  })
})
