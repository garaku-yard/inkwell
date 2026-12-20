/**
 * Screenplay production reports: scenes, characters and locations, measured
 * the way a breakdown measures them. Lengths are in eighths of a printed page,
 * taken from the same layout the PDF export prints, so a report and the PDF
 * always agree on where a scene falls.
 */

import type { FullProject } from "@/services/project"
import { screenplayLayout, screenplayPlainText } from "@/lib/export/screenplay-pdf"
import { CUE_TYPES, SPEECH_TYPES, parseCue } from "./speech"
import { lockedSceneNumber, sceneNumbers } from "./scene-numbers"

export interface Heading {
  /** INT., EXT., INT./EXT. or EST., normalised; empty when the heading has none. */
  place: string
  location: string
  /** DAY, NIGHT, CONTINUOUS and the like; empty when the heading names none. */
  time: string
}

const PLACE = /^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?)(?:\s+|$)/
const TIMES = new Set([
  "DAY", "NIGHT", "MORNING", "AFTERNOON", "EVENING", "DAWN", "DUSK", "SUNRISE", "SUNSET", "NOON", "MIDNIGHT",
  "CONTINUOUS", "LATER", "MOMENTS LATER", "SAME", "SAME TIME", "MAGIC HOUR",
])

/** Splits a heading into place, location and time. The last " - " part is a
 *  time only when it reads as one, so "HOUSE - KITCHEN" stays a location. */
export function parseHeading(text: string): Heading {
  let rest = text.replace(/\s+/g, " ").trim().toUpperCase()
  let place = ""
  const match = PLACE.exec(rest)
  if (match) {
    const raw = match[1]
    place = raw.includes("/") ? "INT./EXT." : raw.startsWith("INT") ? "INT." : raw.startsWith("EXT") ? "EXT." : "EST."
    rest = rest.slice(match[0].length)
  }
  const parts = rest.split(/\s+[-–—]\s+/)
  const last = parts[parts.length - 1]?.replace(/[()]/g, "").trim() ?? ""
  const time = parts.length > 1 && TIMES.has(last) ? last : ""
  const location = (time ? parts.slice(0, -1) : parts).join(" - ").trim()
  return { place, location, time }
}

/** A length in eighths of a page, written as a breakdown writes it: "3/8", "1", "1 3/8". */
export function formatEighths(eighths: number): string {
  const pages = Math.floor(eighths / 8)
  const rest = eighths % 8
  if (!rest) return String(pages)
  return pages ? `${pages} ${rest}/8` : `${rest}/8`
}

export interface SceneRow {
  sceneId: string
  number: string
  heading: string
  place: string
  location: string
  time: string
  /** The page it starts on, as printed: "12", or "12A" with pages locked. */
  page: string
  eighths: number
  /** Speakers in the order they first speak in the scene. */
  characters: string[]
}

export interface CharacterRow {
  name: string
  speeches: number
  /** Words of dialogue and lyrics. */
  words: number
  scenes: number
  firstScene: string
  firstPage: string
}

export interface LocationRow {
  location: string
  places: string[]
  scenes: number
  eighths: number
  sceneNumbers: string[]
}

export interface ScreenplayReports {
  pages: number
  scenes: SceneRow[]
  characters: CharacterRow[]
  locations: LocationRow[]
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length

/** Every report, from one layout pass. Scene numbers are the locked ones when
 *  the script has them, else script order, whether or not they're shown. */
export function screenplayReports(project: FullProject): ScreenplayReports {
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)
  const layout = screenplayLayout(project)
  const numbers = sceneNumbers(scenes, scene => lockedSceneNumber(scene.content))
  const placed = new Map(layout.scenes.map(scene => [scene.sceneId, scene]))
  const eighth = layout.pageHeight / 8
  const label = (page: number | undefined) => (page ? layout.labels[page - 1] ?? String(page) : "")

  const sceneRows: SceneRow[] = []
  const characters = new Map<string, CharacterRow & { seen: Set<string> }>()

  scenes.forEach((scene, index) => {
    const position = placed.get(scene.id)
    // A scene runs until the next one starts, so the space a page break
    // leaves at the foot of a page belongs to the scene before it.
    const next = scenes.slice(index + 1).map(later => placed.get(later.id)).find(Boolean)
    const length = position ? (next ? next.start : position.end) - position.start : 0
    const heading = screenplayPlainText(scene.scene_heading || "")
    const number = numbers.get(scene.id) ?? String(index + 1)
    const row: SceneRow = {
      sceneId: scene.id, number, heading, ...parseHeading(heading),
      page: label(position?.page), eighths: Math.max(1, Math.round(length / eighth)), characters: [],
    }

    let speaker: (CharacterRow & { seen: Set<string> }) | undefined
    const elements = [...(scene.elements ?? [])].sort((a, b) => a.line_number - b.line_number)
    for (const element of elements) {
      const text = screenplayPlainText(element.content || "")
      if (CUE_TYPES.has(element.element_type)) {
        const name = parseCue(text).name
        if (!name) {
          speaker = undefined
          continue
        }
        speaker = characters.get(name)
        if (!speaker) {
          speaker = { name, speeches: 0, words: 0, scenes: 0, firstScene: number, firstPage: label(layout.elementPages.get(element.id)) || row.page, seen: new Set() }
          characters.set(name, speaker)
        }
        speaker.speeches++
        if (!speaker.seen.has(scene.id)) {
          speaker.seen.add(scene.id)
          speaker.scenes++
        }
        if (!row.characters.includes(name)) row.characters.push(name)
      } else if (SPEECH_TYPES.has(element.element_type)) {
        if (speaker && element.element_type !== "PARENTHETICAL") speaker.words += wordCount(text)
      } else {
        speaker = undefined
      }
    }
    sceneRows.push(row)
  })

  const locations = new Map<string, LocationRow>()
  for (const row of sceneRows) {
    const key = row.location || row.heading || "(no location)"
    const location = locations.get(key) ?? { location: key, places: [], scenes: 0, eighths: 0, sceneNumbers: [] }
    if (row.place && !location.places.includes(row.place)) location.places.push(row.place)
    location.scenes++
    location.eighths += row.eighths
    location.sceneNumbers.push(row.number)
    locations.set(key, location)
  }

  return {
    pages: layout.pages,
    scenes: sceneRows,
    characters: [...characters.values()]
      .map(({ seen: _seen, ...row }) => row)
      .sort((a, b) => b.speeches - a.speeches || a.name.localeCompare(b.name)),
    locations: [...locations.values()].sort((a, b) => b.eighths - a.eighths || a.location.localeCompare(b.location)),
  }
}

const csvCell = (value: string | number) => {
  const text = String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
const csv = (rows: Array<Array<string | number>>) => rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n"

export function scenesCsv(rows: SceneRow[]): string {
  return csv([
    ["Scene", "Heading", "Int/Ext", "Location", "Time", "Page", "Length", "Characters"],
    ...rows.map(row => [row.number, row.heading, row.place, row.location, row.time, row.page, formatEighths(row.eighths), row.characters.join(", ")]),
  ])
}

export function charactersCsv(rows: CharacterRow[]): string {
  return csv([
    ["Character", "Speeches", "Words", "Scenes", "First scene", "First page"],
    ...rows.map(row => [row.name, row.speeches, row.words, row.scenes, row.firstScene, row.firstPage]),
  ])
}

export function locationsCsv(rows: LocationRow[]): string {
  return csv([
    ["Location", "Int/Ext", "Scenes", "Length", "Scene numbers"],
    ...rows.map(row => [row.location, row.places.join(", "), row.scenes, formatEighths(row.eighths), row.sceneNumbers.join(", ")]),
  ])
}
