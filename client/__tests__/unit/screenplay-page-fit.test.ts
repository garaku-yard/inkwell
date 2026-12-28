import { describe, expect, it } from "vitest"
import { screenplayLayout } from "@/lib/export/screenplay-pdf"
import { withLockedPages } from "@/lib/screenplay/locked-pages"
import type { FullProject } from "@/services/project"

type Line = [type: string, content: string]

function script(scenes: Line[][]): FullProject {
  return {
    id: "p", title: "Fit", description: "", owner_id: "u", category: "screenplay", status: "draft",
    is_starred: false, created_at: "", updated_at: "", metadata: {},
    scenes: scenes.map((lines, s) => ({
      id: `s${s}`, project_id: "p", scene_heading: `INT. ROOM ${s}`, content: "", order_index: s, created_at: "", updated_at: "",
      elements: lines.map(([type, content], line) => ({
        id: `s${s}e${line}`, project_id: "p", scene_id: `s${s}`, element_type: type, content, line_number: line,
        formatting: {}, created_at: "", updated_at: "",
      })),
    })),
  }
}

const locked = (project: FullProject): FullProject => {
  const { labels, pageStarts } = screenplayLayout(project)
  return { ...project, metadata: withLockedPages(project.metadata, labels.map((label, i) => ({ label, start: pageStarts[i] ?? null }))) }
}

const speech = (rows: number): Line[] => [["CHARACTER", "MARA"], ["DIALOG", Array(rows).fill("Now.").join("\n")]]

/** Every way a page can end: the same script pushed down a line at a time. */
const offsets = Array.from({ length: 56 }, (_, i) => i)

describe("locking pages", () => {
  it.each([
    ["speeches", speech(1)],
    ["action", [["ACTION", "She waits."]] as Line[]],
    ["shots", [["SHOT", "THE LAMP"]] as Line[]],
    ["act titles", [["NEW_ACT", "ACT TWO"], ["ACTION", "She waits."]] as Line[]],
    ["dual dialogue", [...speech(4), ["DUAL_DIALOG", "JON"], ["DIALOG", "Never."]] as Line[]],
  ])("changes no page of an unedited script made of %s", (_name, block) => {
    for (const rows of offsets) {
      const project = script([[...speech(rows + 1), ...Array(45).fill(block).flat()]])
      const before = screenplayLayout(project)
      const after = screenplayLayout(locked(project))
      expect(after.labels).toEqual(before.labels)
      expect(after.pageText).toEqual(before.pageText)
    }
  })
})

describe("a scene heading", () => {
  it.each([
    ["a speech", speech(1)],
    ["dual dialogue", [...speech(8), ["DUAL_DIALOG", "JON"], ["DIALOG", "Never."]] as Line[]],
    ["action", [["ACTION", "She waits."]] as Line[]],
  ])("stays on the page with %s that opens its scene", (_name, opening) => {
    for (const rows of offsets) {
      const { elementPages, scenes } = screenplayLayout(script([speech(rows + 1), opening]))
      expect(elementPages.get("s1e0")).toBe(scenes[1].page)
    }
  })
})
