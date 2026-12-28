import { describe, expect, it } from "vitest"
import type { FullProject, ProjectElement } from "@/services/project"
import { renderScreenplayPdfBytes, screenplayLayout } from "@/lib/export/screenplay-pdf"
import { lastBreakWithin, openingRows, sentenceStarts } from "@/lib/screenplay/action-breaks"

const sentences = (text: string) => {
  const starts = [0, ...sentenceStarts(text)]
  return starts.map((start, index) => text.slice(start, starts[index + 1]).trim())
}

describe("sentences in an action block", () => {
  it.each([
    ["He runs. She waits! Why? Nobody knows.", ["He runs.", "She waits!", "Why?", "Nobody knows."]],
    ["He waits... then runs. Gone.", ["He waits... then runs.", "Gone."]],
    ["Mr. Hale nods at J. Reed. They leave.", ["Mr. Hale nods at J. Reed.", "They leave."]],
    ["\"Stop.\" She turns.", ["\"Stop.\"", "She turns."]],
    ["A door\nA window", ["A door", "A window"]],
    ["It costs 3.50 at noon.", ["It costs 3.50 at noon."]],
  ])("splits %j", (text, expected) => expect(sentences(text)).toEqual(expected))
})

describe("a break in an action block", () => {
  /** Wraps at 10 letters, so rows are easy to count. */
  const wrap = (text: string) => text.match(/.{1,10}(?:\s|$)/g)?.map((row) => row.trim()) ?? []
  const text = "Aaaa aaaa aaaa aaaa. Bbbb bbbb bbbb bbbb. Cccc cccc cccc cccc."

  it("keeps the most whole sentences that fit", () => {
    expect(lastBreakWithin(text, 5, wrap)?.rest).toBe("Cccc cccc cccc cccc.")
    expect(lastBreakWithin(text, 3, wrap)?.rest).toMatch(/^Bbbb/)
  })

  it("leaves at least two rows on each side", () => {
    expect(lastBreakWithin(text, 1, wrap)).toBeUndefined()
    expect(lastBreakWithin("Short one. Cccc cccc cccc cccc.", 9, wrap)).toBeUndefined()
    expect(lastBreakWithin("Aaaa aaaa aaaa aaaa. Short.", 2, wrap)).toBeUndefined()
  })

  it("needs room for its first two-row opening, or for all of it", () => {
    expect(openingRows(text, wrap)).toBe(2)
    expect(openingRows("Aaaa aaaa aaaa aaaa aaaa aaaa", wrap)).toBe(3)
  })
})

describe("action in the printed script", () => {
  let next = 0
  const action = (content: string): ProjectElement => ({
    id: `e${next++}`, project_id: "p", scene_id: "s", element_type: "ACTION", content, line_number: next,
    formatting: {}, created_at: "", updated_at: "",
  })
  const project = (...scenes: ProjectElement[][]): FullProject => ({
    id: "p", title: "Midnight", description: "", owner_id: "u", category: "screenplay", status: "draft",
    is_starred: false, created_at: "", updated_at: "",
    scenes: scenes.map((elements, index) => ({
      id: `s${index + 1}`, project_id: "p", scene_heading: `INT. ROOM ${index + 1} - NIGHT`, content: "",
      order_index: index, created_at: "", updated_at: "", elements,
    })),
  })
  /** Each body page's rows, without the page number. */
  const pages = (script: FullProject) =>
    new TextDecoder("latin1").decode(renderScreenplayPdfBytes(script)).split(/\/Type \/Page\b/).slice(2)
      .map((page) => [...page.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) => match[1]).filter((row) => !/^\d+\.$/.test(row)))
  const rows = (count: number) => Array.from({ length: count }, () => action("A short line.")) // 1.5 rows each

  it("fills the page, breaking after a sentence", () => {
    const sentence = "The rain comes down harder and the street empties one door at a time."
    const [first, second] = pages(project([...rows(22), action(Array(12).fill(sentence).join(" "))]))
    expect(first.at(-1)).toMatch(/\.$/)
    expect(first.length).toBeGreaterThan(30)
    expect(second[0]).toMatch(/^The rain comes down/)
    expect([...first, ...second].filter((row) => !row.startsWith("A short")).join(" ").match(/The rain/g)).toHaveLength(12) // nothing lost
  })

  it("moves whole when it is one long sentence", () => {
    const [first, second] = pages(project([...rows(27), action("and the rain keeps on ".repeat(20))]))
    expect(first.at(-1)).toBe("A short line.")
    expect(second[0]).toMatch(/^and the rain/)
  })

  it("still prints all of a sentence longer than a page", () => {
    const script = project([action("A start."), action("word ".repeat(900))])
    expect(pages(script).flat().join(" ").match(/word/g)).toHaveLength(900)
  })

  it("keeps a heading with the first rows of its action", () => {
    const scene = [action("The rain comes down harder and the street empties one door at a time. ".repeat(12))]
    const layout = screenplayLayout(project(rows(24), scene))
    expect(layout.scenes[1].page).toBe(1)
    expect(layout.elementPages.get(scene[0].id)).toBe(1)
    expect(layout.pages).toBe(2)
    expect(screenplayLayout(project(rows(28), scene)).scenes[1].page).toBe(2) // no room for two rows under it
  })
})
