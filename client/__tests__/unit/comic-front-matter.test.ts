import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it } from "vitest"

import { castWithSpeakers, readFrontMatter, withFrontMatter } from "@/lib/comic/front-matter"
import { pageLettering } from "@/lib/comic/lettering"
import { renderComicScriptDocxBytes, renderComicScriptPdfBytes } from "@/lib/export/comic-script"
import { projectToComicText } from "@/lib/export/text-export"
import type { FullProject, Scene } from "@/services/project"

const scene = (...rows: [type: string, content: string][]) => ({
  id: "s", project_id: "c", scene_heading: "", content: "", order_index: 0, created_at: "", updated_at: "",
  elements: rows.map(([element_type, content], line) => ({ id: `e${line}`, project_id: "c", element_type, content, line_number: line, formatting: {}, created_at: "", updated_at: "" })),
}) as Scene

const matter = { issue: "Issue 1 of 4", credits: "Writer: Ada\nArtist: Bo", draft: "First draft", contact: "ada@example.com", cast: "MARA: the pilot", recap: "Earth fell.\n\nMara fled." }
const project = (metadata: FullProject["metadata"]) => ({
  id: "c", title: "Red Sky", category: "comic_script", metadata,
  scenes: [scene(["panel", "A ship."], ["artist_note", "Low angle."], ["letterer_note", "Leave room."], ["balloon", "Hi."])],
}) as unknown as FullProject

describe("front matter", () => {
  it("keeps other metadata, drops emptied fields and ignores malformed ones", () => {
    const metadata = withFrontMatter({ titlePage: { authors: "x" }, comic: { recap: "old", later: 1 } }, { issue: " One ", recap: " " })
    expect(metadata).toEqual({ titlePage: { authors: "x" }, comic: { issue: "One", later: 1 } })
    expect(readFrontMatter({ comic: { issue: 3, cast: "A" } })).toEqual({ cast: "A" })
  })

  it("adds each speaker once and keeps the lines already written", () => {
    const pages = [scene(["character", "Mara (whisper)"], ["character", "JOE"], ["character", "Joe (off-panel)"], ["character", ""])]
    expect(castWithSpeakers("Mara: the pilot", pages)).toBe("Mara: the pilot\nJOE: ")
  })
})

describe("exports", () => {
  it("prints front matter and notes in plain text", () => {
    const text = projectToComicText(project({ comic: matter }))
    const order = ["Issue 1 of 4", "Writer: Ada\nArtist: Bo", "First draft", "ada@example.com", "CAST", "MARA: the pilot", "RECAP", "Earth fell.\nMara fled.", "PAGE 1", "ARTIST NOTE: Low angle.", "LETTERER NOTE: Leave room.", "1. Hi."].map((part) => text.indexOf(part))
    expect(order.every((position, index) => position > (order[index - 1] ?? 0))).toBe(true)
  })

  it("gives cast and recap their own Word pages, and skips them when empty", () => {
    const xml = (metadata: FullProject["metadata"]) => strFromU8(unzipSync(renderComicScriptDocxBytes(project(metadata)))["word/document.xml"])
    const full = xml({ comic: matter })
    expect(full.match(/<w:pageBreakBefore\/>/g)).toHaveLength(3)
    expect(full).toContain("ARTIST NOTE: Low angle.")
    expect(xml(undefined).match(/<w:pageBreakBefore\/>/g)).toHaveLength(1)
  })

  it("adds unnumbered PDF sheets only for what is filled in", () => {
    const sheets = (metadata: FullProject["metadata"]) => new TextDecoder("latin1").decode(renderComicScriptPdfBytes(project(metadata))).match(/\/Type \/Page\b/g)?.length
    expect(sheets(undefined)).toBe(2)
    expect(sheets({ comic: matter })).toBe(4)
  })

  it("prints a written description but not an old placeholder", () => {
    const xml = (description: string) => strFromU8(unzipSync(renderComicScriptDocxBytes({ ...project(undefined), description }))["word/document.xml"])
    expect(xml("A ship falls home.")).toContain("A ship falls home.")
    expect(xml("Comic Script")).not.toContain("Comic Script")
    expect(xml("New Project")).not.toContain("New Project")
  })

  it("never letters a note", () => {
    const { numbers, panelWords } = pageLettering(project(undefined).scenes![0].elements!)
    expect([...numbers]).toEqual([["e3", 1]])
    expect(panelWords.get("e0")).toBe(1)
  })
})
