import { describe, expect, it } from "vitest"
import type { FullProject, ProjectElement, Scene } from "@/services/project"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"
import { screenplayLayout } from "@/lib/export/screenplay-pdf"
import {
  charactersCsv, formatEighths, locationsCsv, parseHeading, scenesCsv, screenplayReports,
} from "@/lib/screenplay/reports"

let next = 0
const element = (sceneId: string, type: string, content: string, line: number): ProjectElement => ({
  id: `e${next++}`, project_id: "p", scene_id: sceneId, element_type: type, content, line_number: line,
  formatting: {}, created_at: "", updated_at: "",
})
const scene = (id: string, heading: string, order: number, items: Array<[string, string]>, content = ""): Scene => ({
  id, project_id: "p", scene_heading: heading, content, order_index: order, created_at: "", updated_at: "",
  elements: items.map(([type, text], line) => element(id, type, text, line)),
})
const project = (scenes: Scene[]): FullProject => ({
  id: "p", title: "The Crossing", description: "", owner_id: "u", category: "screenplay",
  status: "draft", is_starred: false, created_at: "", updated_at: "", scenes,
})

describe("parseHeading", () => {
  it("separates place, location and time", () => {
    expect(parseHeading("INT. STATION - NIGHT")).toEqual({ place: "INT.", location: "STATION", time: "NIGHT" })
    expect(parseHeading("ext. farmhouse - porch - dusk")).toEqual({ place: "EXT.", location: "FARMHOUSE - PORCH", time: "DUSK" })
    expect(parseHeading("INT./EXT. CAR - MOMENTS LATER")).toEqual({ place: "INT./EXT.", location: "CAR", time: "MOMENTS LATER" })
    expect(parseHeading("I/E TRAIN - DAY")).toMatchObject({ place: "INT./EXT.", location: "TRAIN" })
  })

  it("keeps a last part that isn't a time as part of the location", () => {
    expect(parseHeading("INT. HOUSE - KITCHEN")).toEqual({ place: "INT.", location: "HOUSE - KITCHEN", time: "" })
    expect(parseHeading("MONTAGE")).toEqual({ place: "", location: "MONTAGE", time: "" })
  })
})

it("writes lengths the way a breakdown does", () => {
  expect([1, 3, 8, 11, 16].map(formatEighths)).toEqual(["1/8", "3/8", "1", "1 3/8", "2"])
})

describe("screenplayReports", () => {
  const long = "We have to cross before morning. ".repeat(120)
  const script = () => project([
    scene("a", "INT. STATION - NIGHT", 0, [
      ["ACTION", "A train arrives."],
      ["CHARACTER", "MARA"],
      ["DIALOG", "We go now."],
      ["CHARACTER", "JONAS (O.S.)"],
      ["PARENTHETICAL", "(quietly)"],
      ["DIALOG", "Not yet."],
    ]),
    scene("b", "EXT. PLATFORM - NIGHT", 1, [
      ["CHARACTER", "MARA (CONT'D)"],
      ["DIALOG", long],
      ["NOTE", "Cut this down"],
    ]),
    scene("c", "INT. STATION - DAY", 2, [["ACTION", "Empty."]]),
  ])

  it("measures each scene from the printed layout", () => {
    const reports = screenplayReports(script())
    const [a, b, c] = reports.scenes
    expect(reports.pages).toBeGreaterThan(1)
    expect(a).toMatchObject({ number: "1", place: "INT.", location: "STATION", time: "NIGHT", page: "1", characters: ["MARA", "JONAS"] })
    expect(b.characters).toEqual(["MARA"])
    expect(b.eighths).toBeGreaterThan(8) // the long speech runs past a page
    expect(c.page).toBe(String(reports.pages))
    expect(c.eighths).toBe(1) // never less than an eighth
    const total = reports.scenes.reduce((sum, row) => sum + row.eighths, 0)
    expect(Math.abs(total - reports.pages * 8)).toBeLessThanOrEqual(8)
  })

  it("counts speeches, words and scenes per character, ignoring extensions and parentheticals", () => {
    const { characters } = screenplayReports(script())
    expect(characters.map(row => row.name)).toEqual(["MARA", "JONAS"])
    expect(characters[0]).toMatchObject({ speeches: 2, scenes: 2, firstScene: "1", firstPage: "1", words: 3 + 6 * 120 })
    expect(characters[1]).toMatchObject({ speeches: 1, scenes: 1, words: 2 })
  })

  it("groups scenes by location across times of day", () => {
    const { locations } = screenplayReports(script())
    const station = locations.find(row => row.location === "STATION")
    expect(station).toMatchObject({ places: ["INT."], scenes: 2, sceneNumbers: ["1", "3"] })
  })

  it("uses locked scene numbers when the script has them", () => {
    const locked = script()
    locked.scenes![0].content = writeDocumentMetadata("", { sceneNumber: "12" })
    locked.scenes![2].content = writeDocumentMetadata("", { sceneNumber: "13" })
    expect(screenplayReports(locked).scenes.map(row => row.number)).toEqual(["12", "12A", "13"])
  })

  it("agrees with the PDF on the page each element prints on", () => {
    const source = script()
    const layout = screenplayLayout(source)
    const note = source.scenes![1].elements![2]
    expect(layout.elementPages.has(note.id)).toBe(false) // notes never print
    expect(layout.elementPages.get(source.scenes![2].elements![0].id)).toBe(layout.pages)
  })

  it("exports CSV that quotes commas and quotes", () => {
    const reports = screenplayReports(project([scene("q", 'INT. "THE PIT", BAR - NIGHT', 0, [["CHARACTER", "MARA"], ["DIALOG", "Hi."]])]))
    expect(scenesCsv(reports.scenes).split("\r\n")[1]).toBe('1,"INT. ""THE PIT"", BAR - NIGHT",INT.,"""THE PIT"", BAR",NIGHT,1,1/8,MARA')
    expect(charactersCsv(reports.characters)).toContain("MARA,1,1,1,1,1")
    expect(locationsCsv(reports.locations).split("\r\n")[0]).toBe("Location,Int/Ext,Scenes,Length,Scene numbers")
  })
})
