/**
 * Comic page layout and pacing, shared by the editor and every export.
 *
 * A page is one unit of the script. Its layout is stored in the unit's document
 * metadata; an ordinary page stores nothing. Page numbers are derived in script
 * order, and a double-page spread takes two. In print, page 1 is a right-hand
 * page, so even pages are on the left and the reader turns after each odd one.
 */
import { readDocumentMetadata } from "@/lib/editor/document-metadata"
import { plainInlineText } from "@/lib/editor/inline-content"
import { pageLettering } from "@/lib/comic/lettering"
import type { Scene } from "@/services/project"

export type PageLayout = "standard" | "splash" | "spread"

export const PAGE_LAYOUTS: { id: PageLayout; label: string; script: string }[] = [
  { id: "standard", label: "Standard page", script: "" },
  { id: "splash", label: "Splash", script: "SPLASH" },
  { id: "spread", label: "Double-page spread", script: "DOUBLE-PAGE SPREAD" },
]

export interface ComicPage {
  id: string
  /** First page number; `last` differs only for a spread. */
  first: number
  last: number
  layout: PageLayout
  /** "Page 4" or "Pages 2-3". */
  label: string
  /** The writer's own title, without a page number typed in front of it. */
  title: string
  /** A spread that starts on a right-hand page, so a page turn splits it. */
  splitByTurn: boolean
}

const TYPED_NUMBER = /^pages?\s*\d+(?:\s*[-–]\s*\d+)?\s*(?:$|[-–—:]\s*)/i

/** A page heading's title: "PAGE 4 - The arrival" and "The arrival" are the same. */
export function pageTitle(heading: string | undefined): string {
  return plainInlineText(heading ?? "").trim().replace(TYPED_NUMBER, "").trim()
}

export function pageLayoutOf(content: string | undefined): PageLayout {
  return readDocumentMetadata(content ?? "").pageLayout ?? "standard"
}

/** Numbers the pages, given them in script order. */
export function comicPages(scenes: Pick<Scene, "id" | "scene_heading" | "content">[]): ComicPage[] {
  let next = 1
  return scenes.map((scene) => {
    const layout = pageLayoutOf(scene.content)
    const first = next
    const last = layout === "spread" ? first + 1 : first
    next = last + 1
    return {
      id: scene.id,
      first,
      last,
      layout,
      label: first === last ? `Page ${first}` : `Pages ${first}-${last}`,
      title: pageTitle(scene.scene_heading),
      splitByTurn: layout === "spread" && first % 2 === 1,
    }
  })
}

/** The heading an exported script prints: "PAGES 2-3 (DOUBLE-PAGE SPREAD) - The arrival". */
export function pageScriptHeading(page: ComicPage): string {
  const script = PAGE_LAYOUTS.find((layout) => layout.id === page.layout)?.script
  return `${page.label.toUpperCase()}${script ? ` (${script})` : ""}${page.title ? ` - ${page.title}` : ""}`
}

/** True when the writer typed the page's own number into its heading, so the
 *  editor needn't show it twice. */
export function headingHasLabel(heading: string | undefined, page: ComicPage): boolean {
  const typed = plainInlineText(heading ?? "").trim().replace(/\s*[–-]\s*/g, "-").toUpperCase()
  const label = page.label.toUpperCase()
  return typed.startsWith(label) && !/^\d/.test(typed.slice(label.length))
}

export interface FlowPage extends ComicPage {
  panels: number
  /** Words in the page's balloons and captions. */
  words: number
  /** Descriptions of the first and last panels that have one. */
  opensOn: string
  endsOn: string
}

/** Two facing pages, as the reader sees them. The first has no left page. A
 *  spread that faces itself is on both sides. */
export interface Opening {
  left?: FlowPage
  right?: FlowPage
}

/** Lays the script out as the reader's openings, given its pages in order. */
export function pageFlow(scenes: Scene[]): Opening[] {
  const openings: Opening[] = []
  comicPages(scenes).forEach((page, index) => {
    const elements = scenes[index].elements ?? []
    const panels = elements.filter((element) => element.element_type === "panel")
    const described = panels.map((panel) => plainInlineText(panel.content).trim()).filter(Boolean)
    const flow: FlowPage = {
      ...page,
      panels: panels.length,
      words: [...pageLettering(elements).words.values()].reduce((total, words) => total + words, 0),
      opensOn: described[0] ?? "",
      endsOn: described.at(-1) ?? "",
    }
    for (let number = page.first; number <= page.last; number++) {
      const opening = (openings[Math.floor(number / 2)] ??= {})
      opening[number % 2 === 0 ? "left" : "right"] = flow
    }
  })
  return openings
}
