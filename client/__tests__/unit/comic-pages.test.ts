import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { comicPages, headingHasLabel, pageFlow, pageScriptHeading, pageTitle, type PageLayout } from "@/lib/comic/pages"
import { readDocumentMetadata, writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { writeInlineRuns } from "@/lib/editor/inline-content"
import { renderComicScriptDocxBytes } from "@/lib/export/comic-script"
import { projectToComicText } from "@/lib/export/text-export"
import type { FullProject, Scene } from "@/services/project"

function pages(...specs: [layout: PageLayout, heading?: string, elements?: [type: string, content: string][]][]): Scene[] {
  return specs.map(([layout, scene_heading = "", elements = []], index) => ({
    id: `p${index}`, project_id: "c", scene_heading, order_index: index, created_at: "", updated_at: "",
    content: layout === "standard" ? "" : writeDocumentMetadata("", { pageLayout: layout }),
    elements: elements.map(([element_type, content], line) => ({
      id: `p${index}-${line}`, project_id: "c", element_type, content, line_number: line, formatting: {}, created_at: "", updated_at: "",
    })),
  }))
}
const project = (scenes: Scene[]) => ({ id: "c", title: "Red Sky", category: "comic_script", scenes }) as unknown as FullProject

describe("comicPages", () => {
  it("counts a spread as two pages and moves later pages along", () => {
    expect(comicPages(pages(["standard"], ["spread"], ["splash"])).map((page) => page.label)).toEqual(["Page 1", "Pages 2-3", "Page 4"])
  })

  it("flags only a spread that starts on a right-hand page", () => {
    expect(comicPages(pages(["spread"], ["standard"], ["spread"])).map((page) => page.splitByTurn)).toEqual([true, false, false])
  })

  it("clears the layout without losing other metadata or old content", () => {
    const splash = writeDocumentMetadata(writeDocumentMetadata("old text", { synopsis: "x" }), { pageLayout: "splash" })
    const cleared = writeDocumentMetadata(splash, { pageLayout: undefined })
    expect(readDocumentMetadata(splash).pageLayout).toBe("splash")
    expect(readDocumentMetadata(cleared)).toEqual({ synopsis: "x" })
    expect(cleared).toContain("old text")
  })
})

describe("page headings", () => {
  it("drops a typed page number but not a title that mentions one", () => {
    expect(pageTitle("PAGE 4")).toBe("")
    expect(pageTitle("Pages 2–3: The arrival")).toBe("The arrival")
    expect(pageTitle("Page 1 - 2 ships")).toBe("2 ships")
    expect(pageTitle("Page 3 burns")).toBe("Page 3 burns")
    expect(pageTitle(writeInlineRuns([{ text: "Red", color: "#aa2233" }]))).toBe("Red")
  })

  it("knows when the typed number is already right", () => {
    const [first] = comicPages(pages(["standard"]))
    expect(headingHasLabel("page 1", first)).toBe(true)
    expect(headingHasLabel("PAGE 12", first)).toBe(false)
    expect(headingHasLabel("The arrival", first)).toBe(false)
  })

  it("prints the layout", () => {
    const numbered = comicPages(pages(["splash", "PAGE 1"], ["spread", "The arrival"]))
    expect(numbered.map(pageScriptHeading)).toEqual(["PAGE 1 (SPLASH)", "PAGES 2-3 (DOUBLE-PAGE SPREAD) - The arrival"])
  })
})

describe("pageFlow", () => {
  it("starts on the right and puts a spread on both sides", () => {
    const flow = pageFlow(pages(["standard", "", [["panel", "Door"], ["balloon", "Who is it?"], ["panel", "Hand on handle"]]], ["spread"], ["standard"]))
    expect(flow).toHaveLength(3)
    expect(flow[0].left).toBeUndefined()
    expect(flow[0].right).toMatchObject({ first: 1, panels: 2, words: 3, opensOn: "Door", endsOn: "Hand on handle" })
    expect(flow[1].left).toBe(flow[1].right)
    expect(flow[2].left?.first).toBe(4)
  })

  it("puts a split spread in two openings", () => {
    const flow = pageFlow(pages(["spread"]))
    expect(flow[0].right).toBe(flow[1].left)
    expect(flow[1].right).toBeUndefined()
  })
})

describe("exports", () => {
  const script = project(pages(["spread", "The arrival", [["panel", "One"], ["panel", ""], ["balloon", "Hi."], ["panel", "Three"]]], ["standard"]))

  it("keeps an undescribed panel's number and lettering in plain text", () => {
    const text = projectToComicText(script)
    expect(text).toContain("PAGES 1-2 (DOUBLE-PAGE SPREAD) - The arrival")
    expect(text).toContain("PANEL 2\n\n1. Hi.")
    expect(text).toContain("PANEL 3\nThree")
    expect(text).toContain("PAGE 3\n")
  })

  it("keeps them in Word", () => {
    const xml = strFromU8(unzipSync(renderComicScriptDocxBytes(script))["word/document.xml"])
    const order = ["PAGES 1-2 (DOUBLE-PAGE SPREAD) - The arrival", "PANEL 2", "Hi.", "PANEL 3", "PAGE 3"].map((part) => xml.indexOf(part))
    expect(order.every((position, index) => position > (order[index - 1] ?? 0))).toBe(true)
  })
})
