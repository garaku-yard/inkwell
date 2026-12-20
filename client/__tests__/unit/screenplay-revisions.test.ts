import { describe, expect, it } from "vitest"
import type { FullProject, ProjectElement, Scene } from "@/services/project"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { renderScreenplayPdfBytes } from "@/lib/export/screenplay-pdf"
import {
  CUT_SEPARATOR, elementRevision, elementRevisionDetail, latestRevision, readRevisions, removeLatestRevision, revisedFormatting, revisionInUse, revisionColor, revisionDate,
  sceneRevision, startRevision, withRevisions,
} from "@/lib/screenplay/revisions"

describe("revision sets", () => {
  it("run through the industry colours, then repeat as Double and Triple", () => {
    expect([0, 1, 2, 7].map(revisionColor)).toEqual(["Blue", "Pink", "Yellow", "Cherry"])
    expect([8, 9, 16, 17].map(revisionColor)).toEqual(["Double White", "Double Blue", "Double Cherry", "Triple White"])
  })

  it("start in order, become active, and survive the metadata round trip", () => {
    let revisions = startRevision({ sets: [] }, "2026-12-19", "a")
    revisions = startRevision(revisions, "2027-01-04", "b")
    expect(revisions).toEqual({
      sets: [{ id: "a", color: "Blue", date: "2026-12-19" }, { id: "b", color: "Pink", date: "2027-01-04" }],
      active: "b",
    })
    const metadata = withRevisions({ titlePage: { authors: "Ada" }, screenplay: { sceneNumbers: true } }, revisions)
    expect(metadata.titlePage).toEqual({ authors: "Ada" })
    expect(metadata.screenplay).toMatchObject({ sceneNumbers: true })
    expect(readRevisions(metadata)).toEqual(revisions)
    expect(latestRevision(revisions)?.color).toBe("Pink")
  })

  it("read defensively: junk sets are dropped and a dangling active is ignored", () => {
    expect(readRevisions({ screenplay: { revisions: { sets: [{ id: "a" }, "x", { id: "b", color: "Blue", date: "2026-12-19" }], active: "zz" } } }))
      .toEqual({ sets: [{ id: "b", color: "Blue", date: "2026-12-19" }] })
    expect(readRevisions(undefined)).toEqual({ sets: [] })
  })

  it("take back only the newest set, and only while nothing carries its mark", () => {
    const blue = startRevision({ sets: [] }, "2026-12-19", "blue")
    const pink = startRevision(blue, "2026-12-20", "pink")
    const scenes = [{ content: "", elements: [{ formatting: { revision: "blue" } }] }]
    expect(revisionInUse(scenes, "pink")).toBe(false)
    expect(revisionInUse(scenes, "blue")).toBe(true)
    // Pink goes, marking stops, and Blue isn't reopened.
    expect(removeLatestRevision(pink, revisionInUse(scenes, "pink"))).toEqual({ sets: blue.sets })
    expect(removeLatestRevision(blue, revisionInUse(scenes, "blue"))).toBeNull()
    expect(removeLatestRevision({ sets: [] }, false)).toBeNull()
    // A scene heading's mark counts too.
    expect(revisionInUse([{ content: writeDocumentMetadata("", { revision: "pink" }) }], "pink")).toBe(true)
  })

  it("remember how a line read before its set first changed it, and what was cut beside it", () => {
    const blue = revisedFormatting({ content: "First draft line", element_type: "ACTION" }, "blue")!
    // Later edits in the same set keep the first "before".
    expect(revisedFormatting({ content: "Second wording", element_type: "ACTION", formatting: blue }, "blue")).toBeNull()
    const cut = revisedFormatting({ content: "Second wording", element_type: "ACTION", formatting: blue }, "blue", "A cut line")!
    const twice = revisedFormatting({ content: "Second wording", element_type: "ACTION", formatting: cut }, "blue", "Another\nwith a break")!
    expect(elementRevisionDetail({ formatting: twice })).toEqual({
      revision: "blue", before: "First draft line", beforeType: "ACTION", cut: `A cut line${CUT_SEPARATOR}Another\nwith a break`,
    })
    // A new set starts over from the line as it stands, dropping the older set's memory.
    const pink = revisedFormatting({ content: "Second wording", element_type: "DIALOG", formatting: twice }, "pink")!
    expect(elementRevisionDetail({ formatting: pink })).toEqual({ revision: "pink", before: "Second wording", beforeType: "DIALOG", cut: undefined })
    // A line created during a set remembers nothing before it.
    expect(elementRevisionDetail({ formatting: { revision: "pink" } })).toEqual({ revision: "pink", before: undefined, beforeType: undefined, cut: undefined })
  })

  it("mark elements once, keeping their other attributes", () => {
    const line = { content: "Old <strong>words</strong>", element_type: "ACTION", formatting: { align: "left" } }
    expect(revisedFormatting(line, "a")).toEqual({ align: "left", revision: "a", revisionBefore: "Old <strong>words</strong>", revisionBeforeType: "ACTION" })
    expect(revisedFormatting({ ...line, formatting: { revision: "a" } }, "a")).toBeNull()
    expect(elementRevision({ formatting: { revision: "a" } })).toBe("a")
    expect(elementRevision({ formatting: { revision: "a" } })).toBe("a")
    expect(sceneRevision({ content: writeDocumentMetadata(writeDocumentMetadata("", { sceneNumber: "4" }), { revision: "a" }) })).toBe("a")
    expect(revisionDate("2026-12-19")).toBe("12/19/26")
  })
})

describe("revision marks in the PDF", () => {
  let next = 0
  const element = (type: string, content: string, revision?: string): ProjectElement => ({
    id: `e${next++}`, project_id: "p", scene_id: "s", element_type: type, content, line_number: next,
    formatting: revision ? { revision } : {}, created_at: "", updated_at: "",
  })
  const script = (): FullProject => {
    const revisions = startRevision(startRevision({ sets: [] }, "2026-12-01", "blue"), "2026-12-19", "pink")
    const scenes: Scene[] = [
      { id: "s1", project_id: "p", scene_heading: "INT. STATION - NIGHT", content: "", order_index: 0, created_at: "", updated_at: "",
        elements: [element("ACTION", "Unchanged action."), element("ACTION", "Changed in blue.", "blue")] },
      { id: "s2", project_id: "p", scene_heading: "EXT. PLATFORM - NIGHT", content: "", order_index: 1,
        created_at: "", updated_at: "", elements: [element("ACTION", "Unchanged too. ".repeat(160)), element("ACTION", "Changed in pink.", "pink")] },
      { id: "s3", project_id: "p", scene_heading: "INT. TRAIN - NIGHT", content: writeDocumentMetadata("", { revision: "pink" }), order_index: 2,
        created_at: "", updated_at: "", elements: [] },
    ]
    return { id: "p", title: "The Crossing", description: "", owner_id: "u", category: "screenplay", status: "draft",
      is_starred: false, created_at: "", updated_at: "", metadata: withRevisions({}, revisions), scenes }
  }
  /** Each body page's text-show strings, from an uncompressed jsPDF. */
  const pages = (pdf: Uint8Array) => new TextDecoder("latin1").decode(pdf).split(/\/Type \/Page\b/).slice(1)
    .map((page) => [...page.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) => match[1]))

  it("asterisks only the newest set's changes, and heads only the pages that have them", () => {
    const printed = pages(renderScreenplayPdfBytes(script()))
    const all = printed.flat()
    expect(all).toContain("Blue Rev. 12/01/26") // the history on the title page
    expect(all).toContain("Pink Rev. 12/19/26")
    const asterisks = all.filter((text) => text === "*").length
    expect(asterisks).toBe(2) // the pink heading and the pink action, not the blue line
    const headed = printed.filter((page) => page.includes("Pink Rev. 12/19/26") && page.includes("*"))
    expect(headed.length).toBeGreaterThanOrEqual(1)
    const firstBody = printed.find((page) => page.includes("Unchanged action."))!
    expect(firstBody).not.toContain("*")
    expect(firstBody).not.toContain("Pink Rev. 12/19/26")
  })

  it("prints a clean copy when marks are turned off", () => {
    const all = pages(renderScreenplayPdfBytes(script(), { revisionMarks: false })).flat()
    expect(all).not.toContain("*")
    expect(all.some((text) => text.includes("Rev."))).toBe(false)
  })
})
