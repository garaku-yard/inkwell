import { jsPDF } from "jspdf"
import type { FullProject, ProjectElement } from "@/services/project"
import { editorHtmlToInline, readInlineRuns } from "@/lib/editor/inline-content"
import { coloredText, drawColoredRow, trimColored, wrapColored, type ColoredText } from "./pdf-color"
import { saveExport, type SaveResult } from "@/lib/export/save-file"
import { continuedCueIds, groupSpeeches, parseCue } from "@/lib/screenplay/speech"
import { readTitlePage, type TitlePage } from "@/lib/project-metadata"
import { lockedSceneNumber, readScreenplaySettings, sceneNumbers } from "@/lib/screenplay/scene-numbers"
import {
  elementRevision, latestRevision, readRevisions, revisionDate, sceneRevision, type RevisionSet,
} from "@/lib/screenplay/revisions"

// US Letter in points (72pt = 1 inch)
const PAGE_W = 612
const PAGE_H = 792
const MARGIN_LEFT = 108  // 1.5"
const MARGIN_RIGHT = 72  // 1"
const MARGIN_TOP = 72    // 1"
const MARGIN_BOTTOM = 72 // 1"
const TEXT_W = PAGE_W - MARGIN_LEFT - MARGIN_RIGHT // 432pt = 6"
const FONT_SIZE = 12
const LINE_H = 14 // ~1 line in Courier 12pt
/** The printable height of a body page: the unit a scene's length is measured in. */
const BODY_H = PAGE_H - MARGIN_TOP - MARGIN_BOTTOM

// Horizontal offsets from MARGIN_LEFT (in points)
const COL = {
  scene:         0,
  action:        0,
  character:     156, // ~2.1" from text block start → 3.6" from page left
  parenthetical: 120, // ~1.67"
  dialogue:      72,  // 1"
  transition:    TEXT_W, // right-aligned
}

// Max widths (in points)
const MAX_W = {
  scene:         TEXT_W,
  action:        TEXT_W,
  character:     TEXT_W - COL.character,
  parenthetical: 192, // 2.67"
  dialogue:      252, // 3.5"
  transition:    TEXT_W,
}

// Dual dialogue: two columns across the text block, each with its own cue,
// parenthetical and dialogue positions (offsets from the column's left edge).
const DUAL = {
  columns: [24, 240],
  character: 54,
  parenthetical: 18,
  parentheticalWidth: 144,
  dialogue: 0,
  dialogueWidth: 180, // 2.5"
}

/** Where one scene sits in the printed script. Offsets are points down the
 *  body text, page after page, so `end - start` is the scene's printed length. */
export interface SceneLayout {
  sceneId: string
  /** The body page its heading prints on, from 1 (the title page isn't counted). */
  page: number
  start: number
  end: number
}

/** How the script paginates when printed: what reports measure lengths by. */
export interface ScreenplayLayout {
  pages: number
  /** The printable height of one page, in the same units as the offsets. */
  pageHeight: number
  scenes: SceneLayout[]
  /** The body page each printed element starts on. */
  elementPages: Map<string, number>
}

/** A block's printable text with its authored colours, trimmed. */
const screenplayText = (content: string): ColoredText => trimColored(coloredText(readInlineRuns(editorHtmlToInline(content))))

/** Walks a block's wrapped rows back to their place in the block's text. */
interface RowSource { block: ColoredText; cursor: number }
const rowSource = (block: ColoredText): RowSource => ({ block, cursor: 0 })

function wrapText(doc: jsPDF, text: string, maxWidth: number): string[] {
  // jsPDF splitTextToSize handles word-wrap
  return doc.splitTextToSize(text, maxWidth)
}

function pageNumber(doc: jsPDF, n: number) {
  doc.setFontSize(FONT_SIZE)
  doc.setFont("Courier", "normal")
  const label = `${n}.`
  doc.text(label, PAGE_W - MARGIN_RIGHT, MARGIN_TOP - LINE_H, { align: "right" })
}

export interface ScreenplaySubmissionOptions {
  /** Leave out the authors, credit, contact and notes, for blind reading. */
  anonymous?: boolean
  /** Print the newest revision's asterisks and page headers, and the revision
   *  history on the title page. On unless turned off. */
  revisionMarks?: boolean
}

/** "Blue Rev. 12/19/26", as a revised page's header reads. */
const revisionLabel = (set: RevisionSet) => `${set.color} Rev. ${revisionDate(set.date)}`

const lines = (text: string | undefined) => (text ? text.split(/\r?\n/).map(line => line.trim()).filter(Boolean) : [])

/** The title page: title, credit, authors and source centred a third of the
 *  way down; contact lower left; draft and notes lower right. */
function writeTitlePage(doc: jsPDF, title: string, page: TitlePage, anonymous: boolean, history: RevisionSet[]) {
  doc.setFont("Courier", "normal")
  doc.setFontSize(FONT_SIZE)
  const centre = (texts: string[], startY: number) => {
    let at = startY
    for (const text of texts) {
      for (const row of wrapText(doc, text, TEXT_W)) {
        doc.text(row, MARGIN_LEFT + TEXT_W / 2, at, { align: "center" })
        at += LINE_H
      }
    }
    return at
  }

  doc.setFont("Courier", "bold")
  let y = centre([title.toUpperCase() || "UNTITLED"], 252) // 3.5"
  doc.setFont("Courier", "normal")
  const authors = anonymous ? [] : lines(page.authors)
  if (authors.length) {
    y = centre([page.credit || "Written by"], y + LINE_H * 3)
    y = centre(authors, y + LINE_H)
  }
  if (page.source) centre(lines(page.source), y + LINE_H * 2)

  const bottom = PAGE_H - MARGIN_BOTTOM
  const contact = anonymous ? [] : lines(page.contact)
  contact.forEach((row, index) => doc.text(row, MARGIN_LEFT, bottom - (contact.length - 1 - index) * LINE_H))
  const right = [...history.map(revisionLabel), ...lines(page.draftDate), ...(anonymous ? [] : lines(page.notes))]
  right.forEach((row, index) => doc.text(row, PAGE_W - MARGIN_RIGHT, bottom - (right.length - 1 - index) * LINE_H, { align: "right" }))
}

function buildScreenplayPDF(project: FullProject, options: ScreenplaySubmissionOptions = {}): { doc: jsPDF; layout: ScreenplayLayout } {
  const doc = new jsPDF({
    unit: "pt",
    format: "letter",
    orientation: "portrait",
  })

  doc.setFont("Courier", "normal")
  doc.setFontSize(FONT_SIZE)

  let y = MARGIN_TOP
  let page = 1
  let characterCue = ""
  const layout: ScreenplayLayout = { pages: 0, pageHeight: BODY_H, scenes: [], elementPages: new Map() }
  /** The cursor as an offset down the body text, across pages. */
  const offset = () => (page - 1) * BODY_H + (y - MARGIN_TOP)
  /** Elements whose page is the one their first printed row lands on. */
  let unplaced: string[] = []
  const revisions = readRevisions(project.metadata)
  const latest = options.revisionMarks === false ? undefined : latestRevision(revisions)
  /** Whether the rows being drawn belong to something changed in the newest revision. */
  let revised = false
  /** Body pages that carry a revision asterisk. */
  const revisedPages = new Set<number>()

  function ensureSpace(needed: number) {
    if (y + needed > PAGE_H - MARGIN_BOTTOM) {
      doc.addPage()
      page++
      pageNumber(doc, page)
      y = MARGIN_TOP
    }
  }

  function writeBlock(
    lines: string[],
    x: number,
    bold = false,
    uppercase = false,
    rightAlign = false,
    source?: RowSource,
    italic = false,
  ) {
    doc.setFont("Courier", bold ? "bold" : italic ? "italic" : "normal")
    for (const line of lines) {
      const out = uppercase ? line.toUpperCase() : line
      ensureSpace(LINE_H)
      drawRow(out, line, x, y, rightAlign, source)
      y += LINE_H
    }
    doc.setFont("Courier", "normal")
  }

  /** Draws one row at an absolute baseline, in the block's colours. */
  function drawRow(out: string, line: string, x: number, atY: number, rightAlign = false, source?: RowSource) {
    for (const id of unplaced) layout.elementPages.set(id, page)
    unplaced = []
    if (revised) {
      doc.text("*", PAGE_W - 30, atY)
      revisedPages.add(page)
    }
    let start = 0
    if (source) {
      const found = source.block.text.indexOf(line, source.cursor)
      start = found < 0 ? source.cursor : found
      source.cursor = start + line.length
    }
    if (source?.block.marks.length) {
      const left = rightAlign ? MARGIN_LEFT + TEXT_W - doc.getTextWidth(out) : MARGIN_LEFT + x
      drawColoredRow(doc, out, start, source.block.marks, left, atY)
    } else if (rightAlign) {
      doc.text(out, MARGIN_LEFT + TEXT_W, atY, { align: "right" })
    } else {
      doc.text(out, MARGIN_LEFT + x, atY)
    }
  }

  /** A parenthetical bracketed exactly once, whether or not the writer typed the brackets. */
  function parenthetical(block: ColoredText): ColoredText {
    const opens = block.text.startsWith("(")
    const inner: ColoredText = {
      text: block.text.slice(opens ? 1 : 0, block.text.endsWith(")") ? -1 : undefined),
      marks: block.marks.map(mark => ({ ...mark, start: mark.start - (opens ? 1 : 0), end: mark.end - (opens ? 1 : 0) })),
    }
    return wrapColored(inner, "(", ")")
  }

  /** A cue's printed text, with an automatic (CONT'D) when the speaker continues. */
  function cueText(block: ColoredText, continued: boolean): ColoredText {
    return continued ? { text: `${block.text} (CONT'D)`, marks: block.marks } : block
  }

  /** Dialogue or lyrics, split across pages with (MORE) and a continued cue. */
  function writeSpeechLines(block: ColoredText, italic: boolean) {
    const lines = wrapText(doc, block.text, MAX_W.dialogue)
    const source = rowSource(block)
    for (let index = 0; index < lines.length; index++) {
      const hasMore = index < lines.length - 1
      if (y + LINE_H * (hasMore ? 2 : 1) > PAGE_H - MARGIN_BOTTOM) {
        if (index > 0) {
          doc.text("(MORE)", MARGIN_LEFT + COL.dialogue + MAX_W.dialogue, y, { align: "right" })
          doc.addPage()
          page++
          pageNumber(doc, page)
          y = MARGIN_TOP
          if (characterCue) writeBlock([`${characterCue} (CONT'D)`], COL.character)
        } else ensureSpace(LINE_H * 2)
      }
      writeBlock([lines[index]], COL.dialogue, false, false, false, source, italic)
    }
  }

  /** One column of a dual-dialogue pair as positioned rows, top to bottom. */
  function dualColumn(elements: ProjectElement[], column: number, continued: Set<string>) {
    const left = DUAL.columns[column]
    const rows: Array<{ out: string; line: string; x: number; source: RowSource; style: "normal" | "italic" }> = []
    elements.forEach((element, index) => {
      let block = screenplayText(element.content || "")
      if (!block.text) return
      let x = left + DUAL.dialogue
      let width = DUAL.dialogueWidth
      let uppercase = false
      let style: "normal" | "italic" = "normal"
      if (index === 0) {
        block = cueText(block, continued.has(element.id))
        x = left + DUAL.character
        width = DUAL.dialogueWidth - DUAL.character
        uppercase = true
      } else if (element.element_type === "PARENTHETICAL") {
        block = parenthetical(block)
        x = left + DUAL.parenthetical
        width = DUAL.parentheticalWidth
      } else if (element.element_type === "LYRICS") {
        style = "italic"
      }
      const source = rowSource(block)
      for (const line of wrapText(doc, block.text, width)) {
        rows.push({ out: uppercase ? line.toUpperCase() : line, line, x, source, style })
      }
    })
    return rows
  }

  /** Two speeches side by side, kept together on one page when they fit. */
  function writeDual(leftSpeech: ProjectElement[], rightSpeech: ProjectElement[], continued: Set<string>) {
    const columns = [dualColumn(leftSpeech, 0, continued), dualColumn(rightSpeech, 1, continued)]
    const height = Math.max(columns[0].length, columns[1].length) * LINE_H
    y += LINE_H // blank line before the cues
    if (height > PAGE_H - MARGIN_TOP - MARGIN_BOTTOM) {
      // Taller than a page: print the speeches one after the other instead.
      columns.forEach((rows, column) => {
        for (const row of rows) {
          ensureSpace(LINE_H)
          doc.setFont("Courier", row.style)
          drawRow(row.out, row.line, row.x - DUAL.columns[column], y, false, row.source)
          y += LINE_H
        }
        y += LINE_H
      })
      doc.setFont("Courier", "normal")
      characterCue = ""
      return
    }
    ensureSpace(height)
    const top = y
    for (const rows of columns) {
      rows.forEach((row, index) => {
        doc.setFont("Courier", row.style)
        drawRow(row.out, row.line, row.x, top + index * LINE_H, false, row.source)
      })
    }
    doc.setFont("Courier", "normal")
    y = top + height
    characterCue = ""
  }

  writeTitlePage(doc, project.title, readTitlePage(project.metadata), options.anonymous === true, latest ? revisions.sets : [])

  doc.addPage()
  page = 1
  pageNumber(doc, page)
  y = MARGIN_TOP

  // Scenes sorted by order_index
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)

  const numbers = readScreenplaySettings(project.metadata).sceneNumbers
    ? sceneNumbers(scenes, scene => lockedSceneNumber(scene.content))
    : null

  for (const scene of scenes) {
    const elements = [...(scene.elements ?? [])].sort(
      (a, b) => a.line_number - b.line_number,
    )
    const continued = continuedCueIds(elements, element => screenplayText(element.content || "").text)

    // Scene heading
    ensureSpace(LINE_H * 2)
    y += LINE_H // blank line before scene heading
    const heading = screenplayText(scene.scene_heading || "SCENE")
    const headingLines = wrapText(doc, heading.text, MAX_W.scene)
    ensureSpace(LINE_H * headingLines.length)
    unplaced = [] // an element that printed nothing has no page
    const sceneLayout: SceneLayout = { sceneId: scene.id, page, start: offset(), end: 0 }
    layout.scenes.push(sceneLayout)
    revised = !!latest && sceneRevision(scene) === latest.id
    const number = numbers?.get(scene.id)
    if (number) {
      // Both margins, level with the heading's first line, as shooting scripts print them.
      doc.setFont("Courier", "bold")
      doc.text(number, MARGIN_LEFT - 18, y, { align: "right" })
      doc.text(number, PAGE_W - MARGIN_RIGHT + 18, y)
      doc.setFont("Courier", "normal")
    }
    writeBlock(headingLines, COL.scene, true, true, false, rowSource(heading))

    for (const run of groupSpeeches(elements)) {
      if (run.kind === "dual") {
        unplaced = [...run.left, ...run.right].map(element => element.id)
        revised = !!latest && [...run.left, ...run.right].some((element) => elementRevision(element) === latest.id)
        writeDual(run.left, run.right, continued)
        continue
      }
      const el = run.element
      unplaced = [el.id]
      revised = !!latest && elementRevision(el) === latest.id
      const block = screenplayText(el.content || "")
      const content = block.text
      if (!content) continue

      switch (el.element_type) {
        case "ACTION":
        case "TEXT": {
          y += Math.round(LINE_H * 0.5) // half-line gap
          const lines = wrapText(doc, content, MAX_W.action)
          ensureSpace(lines.length * LINE_H)
          writeBlock(lines, COL.action, false, false, false, rowSource(block))
          break
        }
        case "CHARACTER":
        case "DUAL_DIALOG": {
          y += LINE_H // blank line before character cue
          const cue = parseCue(content)
          characterCue = cue.name
          // Keep the cue with at least the first line of its dialogue.
          ensureSpace(LINE_H * 3)
          const printed = cueText(block, continued.has(el.id))
          writeBlock(wrapText(doc, printed.text, MAX_W.character), COL.character, false, true, false, rowSource(printed))
          break
        }
        case "PARENTHETICAL": {
          const wrapped = parenthetical(block)
          ensureSpace(LINE_H)
          writeBlock(wrapText(doc, wrapped.text, MAX_W.parenthetical), COL.parenthetical, false, false, false, rowSource(wrapped))
          break
        }
        case "DIALOG":
        case "DIALOGUE":
          writeSpeechLines(block, false)
          break
        case "LYRICS":
          writeSpeechLines(block, true)
          break
        case "TRANSITION": {
          y += LINE_H
          ensureSpace(LINE_H)
          writeBlock(wrapText(doc, content, MAX_W.transition), COL.transition, false, true, true, rowSource(block))
          y += LINE_H
          break
        }
        case "SHOT":
        case "SEQUENCE": {
          y += Math.round(LINE_H * 0.5)
          ensureSpace(LINE_H)
          writeBlock(wrapText(doc, content, MAX_W.action), COL.action, false, true, false, rowSource(block))
          break
        }
        case "NEW_ACT":
        case "END_ACT": {
          y += LINE_H
          ensureSpace(LINE_H)
          doc.setFont("Courier", "bold")
          doc.text(content.toUpperCase(), PAGE_W / 2, y, { align: "center" })
          y += LINE_H * 2
          doc.setFont("Courier", "normal")
          break
        }
        case "NOTE":
        case "OUTLINE":
          // Notes and outline beats are the writer's own; they never print.
          break
        default: {
          // A type this exporter doesn't know still prints, as action.
          y += Math.round(LINE_H * 0.5)
          const lines = wrapText(doc, content, MAX_W.action)
          ensureSpace(lines.length * LINE_H)
          writeBlock(lines, COL.action, false, false, false, rowSource(block))
        }
      }
    }
    sceneLayout.end = offset()
  }

  // A page with the newest changes says so in its header, beside the page number.
  if (latest) {
    for (const body of revisedPages) {
      doc.setPage(body + 1) // the title page comes first
      doc.setFont("Courier", "normal")
      doc.setFontSize(FONT_SIZE)
      doc.text(revisionLabel(latest), PAGE_W - MARGIN_RIGHT - 48, MARGIN_TOP - LINE_H, { align: "right" })
    }
  }

  layout.pages = page
  return { doc, layout }
}

/** How the script paginates, without saving anything: reports read lengths from it. */
export function screenplayLayout(project: FullProject): ScreenplayLayout {
  return buildScreenplayPDF(project).layout
}

/** A block's plain printed text, for reports and counts. */
export const screenplayPlainText = (content: string): string => screenplayText(content).text

/** Produces PDF bytes without opening a save dialog (Drive backup path). */
export function renderScreenplayPdfBytes(project: FullProject, options: ScreenplaySubmissionOptions = {}): Uint8Array {
  return new Uint8Array(buildScreenplayPDF(project, options).doc.output("arraybuffer"))
}

export function exportScreenplayToPDF(project: FullProject, options: ScreenplaySubmissionOptions = {}): Promise<SaveResult> {
  const filename = `${project.title.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "screenplay"}.pdf`
  return saveExport(filename, renderScreenplayPdfBytes(project, options), "application/pdf")
}
