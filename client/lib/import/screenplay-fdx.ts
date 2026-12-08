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
}

export interface ParsedFdxScene {
  heading: string
  /** Final Draft's scene number, when the script was numbered. */
  number?: string
  elements: ParsedFdxElement[]
}

export interface ParsedFdx {
  title: string
  /** Title page fields an Inkwell export marked; empty for other tools' files. */
  titlePage: TitlePage
  scenes: ParsedFdxScene[]
  warnings: string[]
  unsupportedStyles: string[]
}

/** Pulls the body text out of a `<Paragraph>` node. FDX nests `<Text>`
 *  children that may carry style attributes; we concatenate their
 *  textContent so bold/italic runs flatten into a single string (we
 *  don't preserve inline formatting yet — that's a TODO for a richer
 *  importer once the editor surfaces those styles). */
function paragraphText(p: Element): string {
  const texts = p.getElementsByTagName("Text")
  let out = ""
  for (let i = 0; i < texts.length; i++) {
    out += texts[i].textContent ?? ""
  }
  return out.trim()
}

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
  return [...p.getElementsByTagName("Text")].map(node => {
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

  const addParagraph = (p: Element, dualSide: "left" | "right" | null) => {
    const type = p.getAttribute("Type") ?? "Action"
    const text = paragraphText(p)
    if (!text) return

    if (type === "Scene Heading") {
      const number = p.getAttribute("Number")?.trim()
      current = { heading: text, elements: [], ...(number ? { number } : {}) }
      scenes.push(current)
      return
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

    current.elements.push({ type: internal, content })
  }

  for (const p of [...(bodyContent?.children ?? [])].filter(node => node.tagName === "Paragraph")) {
    const dual = [...p.children].find(node => node.tagName === "DualDialogue")
    if (!dual) {
      addParagraph(p, null)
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
  return { title, titlePage: readTitlePageFields(doc), scenes, warnings, unsupportedStyles }
}
