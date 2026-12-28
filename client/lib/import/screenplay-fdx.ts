/**
 * Minimal Final Draft (`.fdx`) importer. The format is plain XML with a
 * `<FinalDraft><Content>` wrapper holding one `<Paragraph Type="X">` per
 * line of the script; scenes are denoted by `<Paragraph Type="Scene Heading">`
 * markers, not by structural nesting. We stream that flat list into a
 * grouped shape that maps cleanly onto Inkwell's scene + element schema.
 *
 * The supported subset mirrors what `lib/export/screenplay-fdx.ts` writes.
 * Unsupported paragraph types retain their words as Action and are reported
 * to the caller so an import cannot silently discard authored text.
 */

import { type TitlePage } from "@/lib/project-metadata"
import { importedRevisionId, parseRevisions } from "@/lib/screenplay/fdx-revisions"
import type { Revisions } from "@/lib/screenplay/revisions"

/** Element-type strings that match Inkwell's canonical ProjectElement
 *  vocabulary. Mapping comes from FDX_TYPE in screenplay-fdx.ts in
 *  reverse — DIALOG (not DIALOGUE) is the preferred internal name. */
const FDX_TO_INTERNAL: Record<string, string> = {
  "Action": "ACTION",
  "Character": "CHARACTER",
  "Parenthetical": "PARENTHETICAL",
  "Dialogue": "DIALOG",
  "Transition": "TRANSITION",
  "Shot": "SHOT",
  "Act Break": "NEW_ACT",
}

/** Inkwell element types an `InkwellType` attribute may restore. */
const INKWELL_TYPES = new Set([
  "ACTION", "CHARACTER", "PARENTHETICAL", "DIALOG", "TRANSITION", "SHOT", "TEXT",
  "NEW_ACT", "END_ACT", "LYRICS", "SEQUENCE", "DUAL_DIALOG",
])

export interface ParsedFdxElement {
  /** Internal element_type string (`ACTION`, `CHARACTER`, etc.). */
  type: string
  /** Text body, with parenthetical brackets normalised. */
  content: string
  /** The revision set it was last changed in. */
  revision?: string
}

/** Where a locked page starts: a scene heading, an element, or the place of an omitted scene. */
export type FdxPageStart = { scene: number; element?: number } | { omitted: string }

export interface ParsedFdxScene {
  heading: string
  /** Final Draft's scene number, when the script was numbered. */
  number?: string
  /** The revision set the heading was last changed in. */
  revision?: string
  elements: ParsedFdxElement[]
}

export interface ParsedFdx {
  title: string
  /** Title page fields an Inkwell export marked; empty for other tools' files. */
  titlePage: TitlePage
  scenes: ParsedFdxScene[]
  revisions?: Revisions
  /** Locked pages; a page that starts partway through a line has no start. */
  lockedPages?: Array<{ label: string; start: FdxPageStart | null }>
  /** Numbers of scenes that were cut and print as OMITTED. */
  omittedScenes?: string[]
  /** What couldn't be brought in, as sentences for the writer. */
  notes: string[]
  warnings: string[]
  unsupportedStyles: string[]
}

/** A paragraph's own `<Text>` runs. Script notes, scene summaries and omitted
 *  scenes nest paragraphs of their own inside it, which aren't its words. */
const textRuns = (p: Element): Element[] => [...p.children].filter(node => node.tagName === "Text")

const rawText = (p: Element): string => textRuns(p).map(node => node.textContent ?? "").join("")

const paragraphText = (p: Element): string => rawText(p).trim()

/** The newest revision set any of the paragraph's words carry; 0 for none. */
const paragraphRevision = (p: Element): number =>
  Math.max(0, ...textRuns(p).filter(node => node.textContent).map(node => Number(node.getAttribute("RevisionID")) || 0))

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

/** Reads Final Draft's #RRRRGGGGBBBB (or a plain #RRGGBB) as #rrggbb. Black
 *  is the page's own ink, so it stays uncoloured. */
function inkwellColor(value: string | null): string | undefined {
  const hex = value?.trim().replace(/^#/, "").toLowerCase() ?? ""
  let color: string | undefined
  if (/^[0-9a-f]{12}$/.test(hex)) color = `#${hex.slice(0, 2)}${hex.slice(4, 6)}${hex.slice(8, 10)}`
  else if (/^[0-9a-f]{6}$/.test(hex)) color = `#${hex}`
  return color && color !== "#000000" ? color : undefined
}

function paragraphHtml(p: Element, unsupportedStyles: string[]): string {
  return textRuns(p).map(node => {
    const style = node.getAttribute("Style") ?? ""
    for (const name of style.split(/[+,\s]+/).filter(Boolean)) {
      if (!["Bold", "Italic", "Underline"].includes(name) && !unsupportedStyles.includes(name)) unsupportedStyles.push(name)
    }
    let html = escapeHtml(node.textContent ?? "").replaceAll("\n", "<br>")
    const color = inkwellColor(node.getAttribute("Color"))
    if (color) html = `<span data-inkwell-color="${color}" style="color:${color}">${html}</span>`
    if (/(?:^|\W)Underline(?:$|\W)/i.test(style)) html = `<u>${html}</u>`
    if (/(?:^|\W)Italic(?:$|\W)/i.test(style)) html = `<em>${html}</em>`
    if (/(?:^|\W)Bold(?:$|\W)/i.test(style)) html = `<strong>${html}</strong>`
    return html
  }).join("")
}

/** Reads the title-page block. Final Draft puts the title in the first
 *  `<Paragraph>` under `<TitlePage><Content>`; some exporters spread
 *  multiple lines (title, author, etc.) so we take the first non-empty
 *  paragraph as the title and ignore the rest. */
function readTitle(doc: Document): string {
  const titlePages = doc.getElementsByTagName("TitlePage")
  if (titlePages.length === 0) return ""
  const content = titlePages[0].getElementsByTagName("Content")[0]
  if (!content) return ""
  const paragraphs = content.getElementsByTagName("Paragraph")
  for (let i = 0; i < paragraphs.length; i++) {
    const t = paragraphText(paragraphs[i])
    if (t) return t
  }
  return ""
}

/** Reads the title page fields an Inkwell export marked with InkwellField. */
function readTitlePageFields(doc: Document): TitlePage {
  const content = doc.getElementsByTagName("TitlePage")[0]?.getElementsByTagName("Content")[0]
  const fields: Record<string, string[]> = {}
  for (const p of content ? [...content.getElementsByTagName("Paragraph")] : []) {
    const field = p.getAttribute("InkwellField")
    const text = paragraphText(p)
    if (field && field !== "title" && text) (fields[field] ??= []).push(text)
  }
  const page: TitlePage = {}
  for (const field of ["credit", "authors", "source", "draftDate", "contact", "notes"] as const) {
    if (fields[field]) page[field] = fields[field].join("\n")
  }
  return page
}

/** The locked pages, each matched to what it starts with. */
function readLockedPages(
  root: Element,
  spans: Array<{ start: number; end: number; target: FdxPageStart | null }>,
): NonNullable<ParsedFdx["lockedPages"]> {
  const block = [...root.children].find(node => node.tagName === "LockedPages")
  const taken = new Set<FdxPageStart>()
  const scriptEnd = Math.max(0, ...spans.slice(-1).map(({ end }) => end))
  return [...(block?.children ?? [])].flatMap((node): NonNullable<ParsedFdx["lockedPages"]> => {
    const label = node.getAttribute("PageNumber")?.trim()
    const value = node.getAttribute("Position")
    const position = Number(value)
    if (node.tagName !== "LockedPage" || !label || !value || !Number.isInteger(position)) return []
    if (position > scriptEnd) return [] // the script no longer reaches this page
    if (spans.some(({ start, end }) => start < position && position < end)) return [{ label, start: null }]
    // Blank paragraphs aren't imported, so the page starts with the next one that is.
    const start = spans.find(span => span.start >= position && span.target)?.target ?? null
    if (!start || taken.has(start)) return [{ label, start: null }]
    taken.add(start)
    return [{ label, start }]
  })
}

/**
 * Parses a Final Draft `.fdx` payload. Throws when the document isn't
 * well-formed XML or doesn't carry the `<FinalDraft>` root — callers
 * surface those as "this file isn't a Final Draft script".
 */
export function parseFdx(xml: string): ParsedFdx {
  const parser = new DOMParser()
  const doc = parser.parseFromString(xml, "application/xml")
  const parseError = doc.getElementsByTagName("parsererror")[0]
  if (parseError) {
    throw new Error("Could not parse FDX file: malformed XML.")
  }
  const root = doc.documentElement
  if (!root || root.tagName !== "FinalDraft") {
    throw new Error("File doesn't look like a Final Draft script (missing <FinalDraft> root).")
  }

  // Only the root Content is script body. Header, Footer, and TitlePage
  // contain Paragraph nodes too, but are never screenplay elements.
  const bodyContent = [...root.children].find(node => node.tagName === "Content")

  const scenes: ParsedFdxScene[] = []
  const warnings: string[] = []
  const unsupportedStyles: string[] = []
  let current: ParsedFdxScene | null = null
  const omittedScenes: string[] = []
  let omittedText = 0
  const usedRevisions = new Set<number>()
  const revisionBlock = [...root.children].find(node => node.tagName === "Revisions")
  const revisionOf = (p: Element) => {
    const number = paragraphRevision(p)
    if (!number || !revisionBlock) return {}
    usedRevisions.add(number)
    return { revision: importedRevisionId(number) }
  }

  // Final Draft places locked pages by counting characters from the start of
  // the script, one more for each paragraph's end. Dual dialogue counts each
  // paragraph inside it and nothing for itself.
  const spans: Array<{ start: number; end: number; target: FdxPageStart | null }> = []
  let offset = 0
  const place = (p: Element, target: FdxPageStart | null) => {
    const end = offset + rawText(p).length
    spans.push({ start: offset, end, target })
    offset = end + 1
  }

  const addParagraph = (p: Element, dualSide: "left" | "right" | null, next?: Element) => {
    const type = p.getAttribute("Type") ?? "Action"
    const text = paragraphText(p)
    if (!text) return place(p, null)

    if (type === "Scene Heading") {
      const number = p.getAttribute("Number")?.trim()
      const cut = [...p.children].find(node => node.tagName === "OmittedScene")
      if (cut?.textContent?.trim()) omittedText++
      // A cut scene leaves its number behind and no lines of its own.
      const bare = !next || next.getAttribute("Type") === "Scene Heading"
      if (number && /^omit(ted)?\.?$/i.test(text) && (cut || bare)) {
        if (!omittedScenes.includes(number)) omittedScenes.push(number)
        return place(p, { omitted: number })
      }
      current = { heading: text, elements: [], ...(number ? { number } : {}), ...revisionOf(p) }
      scenes.push(current)
      return place(p, { scene: scenes.length - 1 })
    }

    if (!current) {
      // Pages with no leading scene heading get a synthetic blank
      // scene so the elements have somewhere to land.
      current = { heading: "", elements: [] }
      scenes.push(current)
    }

    const marked = p.getAttribute("InkwellType") ?? ""
    let internal = INKWELL_TYPES.has(marked) ? marked : FDX_TO_INTERNAL[type] ?? "ACTION"
    if (!FDX_TO_INTERNAL[type] && !INKWELL_TYPES.has(marked) && !warnings.includes(type)) warnings.push(type)
    if (dualSide === "right" && internal === "CHARACTER") internal = "DUAL_DIALOG"

    const content = type === "Parenthetical"
      ? `(${paragraphHtml(p, unsupportedStyles).replace(/^\(|\)$/g, "")})`
      : paragraphHtml(p, unsupportedStyles)

    current.elements.push({ type: internal, content, ...revisionOf(p) })
    // The first line of a scene made up for it is where that scene starts.
    const opens = !current.heading && current.elements.length === 1
    place(p, { scene: scenes.length - 1, ...(opens ? {} : { element: current.elements.length - 1 }) })
  }

  const body = [...(bodyContent?.children ?? [])].filter(node => node.tagName === "Paragraph")
  for (const [index, p] of body.entries()) {
    const dual = [...p.children].find(node => node.tagName === "DualDialogue")
    if (!dual) {
      addParagraph(p, null, body[index + 1])
      continue
    }
    // Final Draft nests both speeches of a dual-dialogue pair in one typeless
    // paragraph; the second Character inside opens the right-hand column.
    let side: "left" | "right" | null = null
    for (const inner of [...dual.children].filter(node => node.tagName === "Paragraph")) {
      if (inner.getAttribute("Type") === "Character") side = side === null ? "left" : "right"
      addParagraph(inner, side)
    }
  }

  // An empty script body is valid when the file still has a title page.
  if (scenes.length === 0 && !bodyContent && !readTitle(doc)) {
    throw new Error("FDX file is empty.")
  }

  const title = readTitle(doc) || "Imported screenplay"
  const revisions = parseRevisions(revisionBlock, usedRevisions)
  // A mark whose set the file doesn't list would point at nothing.
  const known = new Set(revisions?.sets.map(set => set.id))
  for (const item of scenes.flatMap(scene => [scene, ...scene.elements])) {
    if (item.revision && !known.has(item.revision)) delete item.revision
  }
  const lockedPages = readLockedPages(root, spans)
  const notes = omittedText === 0 ? [] : [omittedText === 1
    ? "One omitted scene still holds its cut text, which isn't imported."
    : `${omittedText} omitted scenes still hold their cut text, which isn't imported.`]
  return {
    title, titlePage: readTitlePageFields(doc), scenes, notes, warnings, unsupportedStyles,
    ...(revisions ? { revisions } : {}),
    ...(lockedPages.length ? { lockedPages } : {}),
    ...(omittedScenes.length ? { omittedScenes } : {}),
  }
}
