/**
 * Comic lettering, shared by the editor and the PDF, Word and text exports.
 *
 * A lettering item is anything the letterer places on the page: a balloon, a
 * caption or a sound effect. Items are numbered from 1 on every page. Numbers
 * are derived, never stored. A balloon's or caption's type is stored under
 * `formatting.lettering`; an ordinary one stores nothing.
 */
import { plainInlineText } from "@/lib/editor/inline-content"

export interface LetteringType {
  /** Stored value; empty for the ordinary kind. */
  id: string
  /** Name shown in the editor. */
  label: string
  /** What the exported script tells the letterer; empty for the ordinary kind. */
  script: string
}

const BALLOON_TYPES: LetteringType[] = [
  { id: "", label: "Speech", script: "" },
  { id: "whisper", label: "Whisper", script: "WHISPER" },
  { id: "shout", label: "Shout", script: "SHOUT" },
  { id: "thought", label: "Thought", script: "THOUGHT" },
  { id: "electronic", label: "Electronic", script: "ELECTRONIC" },
]

const CAPTION_TYPES: LetteringType[] = [
  { id: "", label: "Narration", script: "" },
  { id: "locator", label: "Locator", script: "LOCATOR" },
  { id: "monologue", label: "Inner monologue", script: "INNER MONOLOGUE" },
  { id: "spoken", label: "Spoken off-scene", script: "SPOKEN OFF-SCENE" },
]

/** Words a balloon or caption holds comfortably, and a whole panel. Both come
 *  from Dark Horse's script format guide; they are advice, not limits. */
export const BALLOON_WORD_GUIDE = 25
export const PANEL_WORD_GUIDE = 50

/** Notes to the team, by element type. They sit in the script but are never
 *  lettered, so they take no number and add no words. */
export const COMIC_NOTES: Record<string, string> = {
  artist_note: "Artist note",
  letterer_note: "Letterer note",
}

interface LetteringElement {
  id: string
  element_type: string
  content: string
  formatting?: Record<string, string>
}

/** The types an element can take, ordinary kind first; empty when it has none. */
export function letteringTypes(elementType: string): LetteringType[] {
  if (elementType === "balloon") return BALLOON_TYPES
  if (elementType === "caption") return CAPTION_TYPES
  return []
}

/** An element's type. One this version doesn't know is kept under its own name. */
export function letteringTypeOf(element: Pick<LetteringElement, "element_type" | "formatting">): LetteringType | undefined {
  const types = letteringTypes(element.element_type)
  if (types.length === 0) return undefined
  const id = element.formatting?.lettering ?? ""
  return types.find((type) => type.id === id) ?? { id, label: id, script: id.toUpperCase() }
}

/** The element's formatting with its type set to `id`, other attributes kept. */
export function withLetteringType(formatting: Record<string, string> | undefined, id: string): Record<string, string> {
  const next = { ...formatting }
  if (id) next.lettering = id
  else delete next.lettering
  return next
}

/** The type after the element's current one, wrapping around. */
export function nextLetteringType(element: Pick<LetteringElement, "element_type" | "formatting">): LetteringType | undefined {
  const types = letteringTypes(element.element_type)
  const index = types.findIndex((type) => type.id === (element.formatting?.lettering ?? ""))
  return types[(index + 1) % types.length]
}

/** Formatting for the line Enter opens below `element`. A run of captions keeps
 *  its voice; a locator names one place, so it doesn't repeat. */
export function continuedLettering(
  element: Pick<LetteringElement, "element_type" | "formatting">,
  nextType: string,
): Record<string, string> | undefined {
  const id = element.formatting?.lettering
  if (element.element_type !== "caption" || nextType !== "caption" || !id || id === "locator") return undefined
  return { lettering: id }
}

/** What an exported script prints before an item's or a note's text. */
export function letteringPrefix(element: Pick<LetteringElement, "element_type" | "formatting">): string {
  if (element.element_type === "sfx") return "SFX: "
  const note = COMIC_NOTES[element.element_type]
  if (note) return `${note.toUpperCase()}: `
  const script = letteringTypeOf(element)?.script
  if (element.element_type === "caption") return script ? `CAPTION (${script}): ` : "CAPTION: "
  return script ? `(${script}) ` : ""
}

function countWords(content: string): number {
  return plainInlineText(content).trim().split(/\s+/).filter(Boolean).length
}

export interface PageLettering {
  /** Item numbers by element id. Items with no text yet have none. */
  numbers: Map<string, number>
  /** Words in each balloon and caption, by element id. */
  words: Map<string, number>
  /** Balloon and caption words in each panel, by the panel's element id. */
  panelWords: Map<string, number>
}

/** Numbers and measures one page's lettering, given its elements in script order. */
export function pageLettering(elements: LetteringElement[]): PageLettering {
  const page: PageLettering = { numbers: new Map(), words: new Map(), panelWords: new Map() }
  let panelId: string | null = null
  for (const element of elements) {
    if (element.element_type === "panel") {
      panelId = element.id
      continue
    }
    const typed = letteringTypes(element.element_type).length > 0
    if (!typed && element.element_type !== "sfx") continue
    const words = countWords(element.content ?? "")
    if (words === 0) continue
    page.numbers.set(element.id, page.numbers.size + 1)
    if (!typed) continue
    page.words.set(element.id, words)
    if (panelId) page.panelWords.set(panelId, (page.panelWords.get(panelId) ?? 0) + words)
  }
  return page
}
