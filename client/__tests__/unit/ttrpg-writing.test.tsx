import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TabletopRPGEditor } from "@/components/editor/TabletopRPGEditor"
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
  createScene: vi.fn(), updateProject: vi.fn(), createSceneElement: h.createElement, getFullProject: vi.fn(), getProjectById: vi.fn(),
  updateElementContent: h.save, updateSceneHeading: h.save, updateSceneContent: vi.fn(),
}))

const line = (id: string, element_type: string, content: string, line_number: number, scene_id = "s") => ({
  id, project_id: "p", scene_id, element_type, content, line_number, formatting: {}, created_at: "", updated_at: "",
})
const scene = (id: string, scene_heading: string, order_index: number, elements: ReturnType<typeof line>[]) =>
  ({ id, project_id: "p", scene_heading, content: "", order_index, created_at: "", updated_at: "", elements })
const block = (value: object) => JSON.stringify(value)
const project = () => ({
  id: "p", title: "T", category: "tabletop_rpg",
  scenes: [scene("s", "One", 0, [
    line("b1", "body", "First rule", 0),
    line("b2", "body", "Second rule", 1),
    line("rule", "rule_box", block({ kind: "rule_box", name: "Cover", content: "Hide" }), 2),
    line("read", "ttrpg_read_aloud", block({ kind: "read_aloud", text: "You hear", gmNote: "" }), 3),
    line("link", "ttrpg_cross_reference", block({ kind: "cross_reference", targetId: "b1", label: "Old" }), 4),
    line("dice", "dice_table", "Result\n---\nOne\nTwo", 5),
  ])],
}) as unknown as FullProject

const node = (id: string) => document.getElementById(id) as HTMLElement
const pause = async (ms: number) => { await act(async () => { await new Promise((done) => setTimeout(done, ms)) }) }
const type = async (id: string, text: string) => {
  await act(async () => { node(id).textContent = text; fireEvent.input(node(id)) })
}

const saved = (id: string) => h.save.mock.calls.filter(([saving]) => saving === id).at(-1)?.[2]

describe("writing a rulebook", () => {
  beforeEach(async () => {
    // Radix's dropdown asks for these; jsdom has neither.
    Element.prototype.hasPointerCapture = () => false
    Element.prototype.scrollIntoView = () => {}
    vi.clearAllMocks()
    h.createElement.mockImplementation(async (_p: string, _s: string, _u: string, input: { element_type: string; content: string; order_index: number }) =>
      line("new", input.element_type, input.content, input.order_index))
    h.deleteElement.mockResolvedValue(undefined)
    h.save.mockResolvedValue(undefined)
    render(<TabletopRPGEditor projectData={project()} />)
    await pause(40)
  })

  it("a run of letters redraws only its own block, once it pauses", async () => {
    h.rendered.length = 0
    for (const text of ["Second rul", "Second ru", "Second r"]) await type("el-b2", text)
    expect(h.rendered).toEqual([])
    await pause(200)
    expect(new Set(h.rendered)).toEqual(new Set(["el-b2"]))
    expect(node("el-b2").textContent).toBe("Second r")
  })

  it("a link follows the text it points at, and lists targets only while open", async () => {
    const link = node("el-link")
    expect(within(link).getByRole("button", { name: "See: One / First rule" })).toBeInTheDocument()
    await type("el-b1", "Renamed rule")
    await pause(200)
    expect(within(link).getByRole("button", { name: "See: One / Renamed rule" })).toBeInTheDocument()
    expect(within(link).getByRole("combobox")).toHaveTextContent("One / Renamed rule")

    await act(async () => { fireEvent.keyDown(within(link).getByRole("combobox"), { key: "ArrowDown" }) })
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Select a block…", "One (passage)", "One / Renamed rule", "One / Second rule",
      expect.stringContaining("Cover"), "One / Read aloud: You hear", expect.stringContaining("Result"),
    ])
    await act(async () => { fireEvent.keyDown(screen.getByRole("option", { name: "One / Second rule" }), { key: "Enter" }) })
    expect(within(link).getByRole("button", { name: "See: One / Second rule" })).toBeInTheDocument()
    expect(within(link).getByRole("combobox")).toHaveTextContent("One / Second rule")
  })

  it("input boxes show each letter at once", async () => {
    const text = within(node("el-read")).getByLabelText("Read aloud to players") as HTMLTextAreaElement
    fireEvent.change(text, { target: { value: "You hear footsteps" } })
    expect(text.value).toBe("You hear footsteps")
    // A rule's title and text are saved together, so neither may drop the other.
    await type("el-rule", "Hide well")
    fireEvent.pointerDown(screen.getByLabelText("Rule title"))
    fireEvent.change(screen.getByLabelText("Rule title"), { target: { value: "Hiding" } })
    cleanup()
    expect(JSON.parse(saved("read"))).toMatchObject({ text: "You hear footsteps" })
    expect(JSON.parse(saved("rule"))).toMatchObject({ name: "Hiding", content: "Hide well" })
  })

  it("the slash menu opens as you type and replaces the command", async () => {
    node("el-b2").focus()
    await type("el-b2", "/call")
    await act(async () => { fireEvent.mouseDown(screen.getByRole("option", { name: /Callout/ })) })
    await pause(200)
    expect(h.createElement).toHaveBeenCalledWith("p", "s", "u", expect.objectContaining({ element_type: "callout", order_index: 2 }))
    expect(node("el-b2").textContent).toBe("")
    expect(node("el-new")).toBeInTheDocument()
    expect(screen.queryByRole("listbox")).toBeNull()
  })

  it("keys used by the open slash menu don't also act on the line", async () => {
    node("el-b1").focus()
    await type("el-b1", "/c")
    window.getSelection()!.selectAllChildren(node("el-b1"))
    window.getSelection()!.collapseToEnd()
    expect(screen.getAllByRole("option").length).toBeGreaterThan(1)
    await act(async () => { fireEvent.keyDown(node("el-b1"), { key: "ArrowDown" }) })
    expect(document.activeElement).toBe(node("el-b1"))
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true")

    await type("el-b1", "/call")
    fireEvent.keyDown(node("el-b1"), { key: "Enter" })
    await pause(200)
    expect(h.createElement.mock.calls.map(([, , , input]) => input.element_type)).toEqual(["callout"])

    fireEvent.keyDown(node("el-b1"), { key: "Enter" })
    expect(h.createElement).toHaveBeenCalledTimes(2)
  })

  it("a random table switches to its preview and back", async () => {
    const card = node("el-dice").closest(".rounded-lg") as HTMLElement
    fireEvent.click(within(card).getByRole("button", { name: "Preview" }))
    expect(within(card).getByText("Random Table (d2)")).toBeInTheDocument()
    fireEvent.click(within(card).getByRole("button", { name: "Roll" }))
    expect(within(card).getByText(/^Rolled [12]$/)).toBeInTheDocument()
    fireEvent.click(within(card).getByRole("button", { name: "Edit" }))
    expect(node("el-dice")).toHaveTextContent("One")
  })
})
