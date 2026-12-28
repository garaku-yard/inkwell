import { describe, expect, it } from "vitest"
import type { FullProject, ProjectElement, Scene } from "@/services/project"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { renderScreenplayPdfBytes, screenplayLayout } from "@/lib/export/screenplay-pdf"
import { startRevision, withRevisions } from "@/lib/screenplay/revisions"
import {
  PageLabeller, compareSceneNumbers, omittedToPrint, readLockedPages, readOmittedScenes, withLockedPages,
  withOmittedScenes, withSceneOmitted, type LockedPage,
} from "@/lib/screenplay/locked-pages"

describe("PageLabeller", () => {
  it("numbers 1, 2, 3 without a lock", () => {
    const pages = new PageLabeller(undefined)
    pages.overflowPage(); pages.overflowPage(); pages.overflowPage()
    expect(pages.finish()).toEqual(["1", "2", "3"])
  })

  const lock: LockedPage[] = [
    { label: "1", start: "a" }, { label: "2", start: "b" }, { label: "3", start: null }, { label: "4", start: "d" },
  ]

  it("reproduces the locked pages when nothing changed", () => {
    const pages = new PageLabeller(lock)
    pages.overflowPage() // page 1 opens the script
    expect(pages.opens("a")).toBeUndefined() // already on it
    pages.lockedPage(pages.opens("b")!, false)
    pages.overflowPage() // the speech runs on: page 3 started mid-speech
    pages.lockedPage(pages.opens("d")!, false)
    expect(pages.finish()).toEqual(["1", "2", "3", "4"])
  })

  it("puts a page's overflow on A pages", () => {
    const pages = new PageLabeller(lock)
    pages.overflowPage()
    pages.overflowPage() // page 1 grew
    pages.overflowPage() // and grew again
    pages.lockedPage(pages.opens("b")!, false)
    expect(pages.labels).toEqual(["1", "1A", "1B", "2"])
  })

  it("folds pages whose material is gone into the page before", () => {
    const pages = new PageLabeller(lock)
    pages.overflowPage()
    pages.lockedPage(pages.opens("d")!, false) // b and the page after it were cut
    expect(pages.finish()).toEqual(["1-3", "4"])
    const trailing = new PageLabeller(lock)
    trailing.overflowPage()
    expect(trailing.finish()).toEqual(["1-4"])
  })

  it("relabels a page that holds nothing yet instead of leaving it blank", () => {
    const pages = new PageLabeller(lock)
    pages.overflowPage()
    pages.overflowPage() // an overflow page begun…
    pages.lockedPage(pages.opens("b")!, true) // …that the next locked page takes over
    expect(pages.labels).toEqual(["1", "2"])
  })
})

it("orders scene numbers the way a shooting script runs", () => {
  expect(["13", "12B", "A1", "12", "1", "12A", "2"].sort(compareSceneNumbers)).toEqual(["A1", "1", "2", "12", "12A", "12B", "13"])
})

describe("omitted scenes", () => {
  it("are kept once each and dropped when the number is in use again", () => {
    let metadata = withSceneOmitted({}, "12")!
    expect(withSceneOmitted(metadata, "12")).toBeNull()
    expect(withSceneOmitted(metadata, undefined)).toBeNull()
    metadata = withSceneOmitted(metadata, "3")!
    expect(readOmittedScenes(metadata)).toEqual(["12", "3"])
    expect(omittedToPrint(metadata, ["1", "2", "12"])).toEqual(["3"]) // 12 was restored
    expect(readOmittedScenes(withOmittedScenes(metadata, []))).toEqual([])
  })
})

describe("locked pages in the printed script", () => {
  let next = 0
  const element = (type: string, content: string): ProjectElement => ({
    id: `e${next++}`, project_id: "p", scene_id: "s", element_type: type, content, line_number: next,
    formatting: {}, created_at: "", updated_at: "",
  })
  const scene = (id: string, heading: string, order: number, elements: ProjectElement[], number?: string): Scene => ({
    id, project_id: "p", scene_heading: heading, content: number ? writeDocumentMetadata("", { sceneNumber: number }) : "",
    order_index: order, created_at: "", updated_at: "", elements,
  })
  const page = "The lights flicker and go out. ".repeat(78) // a page of action, with no room for another scene
  const script = (): FullProject => ({
    id: "p", title: "Midnight", description: "", owner_id: "u", category: "screenplay", status: "draft",
    is_starred: false, created_at: "", updated_at: "", metadata: { screenplay: { sceneNumbers: true } },
    scenes: [
      scene("s1", "INT. STATION - NIGHT", 0, [element("ACTION", page)], "1"),
      scene("s2", "EXT. PLATFORM - NIGHT", 1, [element("ACTION", page)], "2"),
      scene("s3", "INT. TRAIN - NIGHT", 2, [element("ACTION", page)], "3"),
    ],
  })
  const lockPages = (project: FullProject) => {
    const layout = screenplayLayout(project)
    project.metadata = withLockedPages(project.metadata, layout.labels.map((label, index) => ({ label, start: layout.pageStarts[index] ?? null })))
    return layout
  }

  it("records what each page starts with", () => {
    const project = script()
    const layout = lockPages(project)
    expect(layout.labels).toEqual(["1", "2", "3"])
    // A heading travels with its action, so each page opens on its scene.
    expect(layout.pageStarts).toEqual(["s1", "s2", "s3"])
    expect(readLockedPages(project.metadata)).toHaveLength(3)
  })

  it("records a page that opens mid-speech as a continuation", () => {
    const project = script()
    project.scenes = [scene("s1", "INT. STATION - NIGHT", 0, [
      element("CHARACTER", "MARA"), element("DIALOG", "We have to cross before morning. ".repeat(160)),
    ])]
    const layout = screenplayLayout(project)
    expect(layout.pages).toBeGreaterThan(1)
    expect(layout.pageStarts.slice(1).every((start) => start === null)).toBe(true)
  })

  it("keeps later pages where they were when a page grows or is cut", () => {
    const project = script()
    lockPages(project)
    project.scenes![0].elements!.push(element("ACTION", "A new line that no longer fits on page one. ".repeat(12)))
    expect(screenplayLayout(project).labels).toEqual(["1", "1A", "2", "3"])

    project.scenes!.splice(1, 1) // scene 2, the whole of page 2, is cut
    const layout = screenplayLayout(project)
    expect(layout.labels).toEqual(["1", "1A-2", "3"])
    expect(layout.scenes.map((s) => layout.labels[s.page - 1])).toEqual(["1", "3"]) // the train scene is still on page 3
  })

  it("keeps an action block whole when it opens a locked page", () => {
    const project = script()
    const first = element("ACTION", "The lights flicker and go out. ".repeat(60))
    const moved = element("ACTION", "She counts the doors. ".repeat(40))
    project.scenes = [scene("s1", "INT. STATION - NIGHT", 0, [first, moved])]
    expect(screenplayLayout(project).pageStarts).toEqual(["s1", null]) // unlocked, it fills page 1 first
    // Locked before blocks could break, when it moved to page 2 whole.
    project.metadata = withLockedPages(project.metadata, [{ label: "1", start: "s1" }, { label: "2", start: moved.id }])
    const layout = screenplayLayout(project)
    expect(layout.labels).toEqual(["1", "2"])
    expect(layout.pageStarts).toEqual(["s1", moved.id])
  })

  it("marks revisions on A pages without marking the OMITTED placeholder", () => {
    const project = script()
    lockPages(project)
    project.metadata = withRevisions(project.metadata, startRevision({ sets: [] }, "2026-12-19", "blue"))
    project.scenes![0].elements!.push({ ...element("ACTION", "Added in blue. ".repeat(40)), formatting: { revision: "blue" } })
    project.scenes!.splice(1, 1)
    project.metadata = withSceneOmitted(project.metadata, "2")!
    const pdf = new TextDecoder("latin1").decode(renderScreenplayPdfBytes(project))
    const pages = pdf.split(/\/Type \/Page\b/).slice(1).map((page) => [...page.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1]))
    // Page 2 was cut, so the overflow page reads 1A-2; it holds the blue lines and the OMITTED placeholder.
    const aPage = pages.find((page) => page.includes("1A-2."))!
    expect(aPage).toContain("Blue Rev. 12/19/26")
    expect(aPage).toContain("OMITTED")
    const blueRows = aPage.filter((text) => text.includes("blue")).length
    expect(blueRows).toBeGreaterThan(0)
    expect(aPage.filter((text) => text === "*")).toHaveLength(blueRows) // one per blue line, none for OMITTED
  })

  it("prints OMITTED where a deleted scene's locked number was, and prints the page labels", () => {
    const project = script()
    project.scenes!.splice(1, 1)
    project.metadata = withSceneOmitted(project.metadata, "2")!
    const text = [...new TextDecoder("latin1").decode(renderScreenplayPdfBytes(project)).matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1])
    const at = (value: string) => text.indexOf(value)
    expect(at("OMITTED")).toBeGreaterThan(at("INT. STATION - NIGHT"))
    expect(at("OMITTED")).toBeLessThan(at("INT. TRAIN - NIGHT"))
    expect(text.filter((value) => value === "2")).toHaveLength(2) // the number in both margins
  })
})
