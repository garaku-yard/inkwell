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
import { lastBreakWithin, openingRows } from "@/lib/screenplay/action-breaks"
import { PageLabeller, compareSceneNumbers, omittedToPrint, readLockedPages } from "@/lib/screenplay/locked-pages"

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
  /** The body page each printed scene heading and element starts on. */
  elementPages: Map<string, number>
  /** Each body page's printed number: 1, 2, … or, with pages locked, 12A, 12-13. */
  labels: string[]
  /** The scene or element each body page starts with, or null when it starts
   *  partway through one. Locking pages records these. */
  pageStarts: Array<string | null>
  /** The scene or element whose text is first on each body page, and how far
   *  into that text the page picks up. Unknown inside a long dual dialogue. */
  pageText: Array<{ id: string; offset: number } | undefined>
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

function pageNumber(doc: jsPDF, label: string) {
  doc.setFontSize(FONT_SIZE)
  doc.setFont("Courier", "normal")
  doc.text(`${label}.`, PAGE_W - MARGIN_RIGHT, MARGIN_TOP - LINE_H, { align: "right" })
}

export interface ScreenplaySubmissionOptions {
  /** Leave out the authors, credit, contact and notes, for blind reading. */
  anonymous?: boolean
  /** Print the newest revision's asterisks and page headers, and the revision
   *  history on the title page. On unless turned off. */
  revisionMarks?: boolean
}

/** "Blue Rev. 12/19/26", as a revised page's header reads. */
const revisionLabel = (set: RevisionSet) => `${set.color} Rev. ${revisionDate(set.date)}`.trim()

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
  const layout: ScreenplayLayout = {
    pages: 0, pageHeight: BODY_H, scenes: [], elementPages: new Map(), labels: [], pageStarts: [], pageText: [],
  }
  const labeller = new PageLabeller(readLockedPages(project.metadata))
  /** Whether anything has printed on the current page yet. */
  let pageHasRows = false
  /** The cursor as an offset down the body text, across pages. */
  const offset = () => (page - 1) * BODY_H + (y - MARGIN_TOP)
  /** Elements whose page is the one their first printed row lands on. */
  let unplaced: string[] = []
  /** The scene or element being printed; none for a dual pair, whose rows interleave. */
  let printing: string | undefined
  const revisions = readRevisions(project.metadata)
  const latest = options.revisionMarks === false ? undefined : latestRevision(revisions)
  /** Whether the rows being drawn belong to something changed in the newest revision. */
  let revised = false
  /** Body pages that carry a revision asterisk. */
  const revisedPages = new Set<number>()

  /** Starts the next body page; numbered as an overflow unless it opens a locked page. */
  function newPage(locked?: number) {
    doc.addPage()
    page++
    y = MARGIN_TOP
    pageHasRows = false
    if (locked === undefined) labeller.overflowPage()
    else labeller.lockedPage(locked, false)
  }

  /** Before a scene or element prints: one that opens a locked page starts it. */
  function startItem(ids: string[]) {
    const opened = ids.map(id => labeller.opens(id)).filter((index): index is number => index !== undefined)
    if (!opened.length) return
    const index = Math.min(...opened)
    if (pageHasRows) newPage(index)
    else labeller.lockedPage(index, true)
  }

  function ensureSpace(needed: number) {
    if (y + needed > PAGE_H - MARGIN_BOTTOM) newPage()
  }

  /** Space before a block. A page never opens with it, whether the text ran
   *  onto the page or a lock started it; otherwise a full page wouldn't fit
   *  once locked and would spill onto an A page. */
  function gapBefore(height: number) {
    if (pageHasRows) y += height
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

  /** Records the page the current item is on, and that the page has something on it. */
  function placeItem() {
    if (!pageHasRows) layout.pageStarts[page - 1] = unplaced[0] ?? null
    pageHasRows = true
    for (const id of unplaced) layout.elementPages.set(id, page)
    unplaced = []
  }

  /** Draws one row at an absolute baseline, in the block's colours. */
  function drawRow(out: string, line: string, x: number, atY: number, rightAlign = false, source?: RowSource) {
    placeItem()
    if (revised) {
      doc.text("*", PAGE_W - 30, atY)
      revisedPages.add(page)
    }
    let start = 0
    if (source) {
      const found = source.block.text.indexOf(line, source.cursor)
      start = found < 0 ? source.cursor : found
      source.cursor = start + line.length
      if (printing) layout.pageText[page - 1] ??= { id: printing, offset: start }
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
          newPage()
          if (characterCue) writeBlock([`${characterCue} (CONT'D)`], COL.character)
        } else ensureSpace(LINE_H * 2)
      }
      writeBlock([lines[index]], COL.dialogue, false, false, false, source, italic)
    }
  }

  const wrapAction = (text: string) => wrapText(doc, text, MAX_W.action)

  /** Action, broken after a sentence when it runs past the foot of the page.
   *  With no sentence to break after, it moves to the next page whole. */
  function writeAction(block: ColoredText) {
    const source = rowSource(block)
    let text = block.text
    for (;;) {
      const lines = wrapAction(text)
      const room = Math.floor((PAGE_H - MARGIN_BOTTOM - y) / LINE_H)
      const split = lines.length > room ? lastBreakWithin(text, room, wrapAction) : undefined
      if (!split) {
        if (lines.length > room && pageHasRows) {
          newPage()
          continue // a block longer than a page may still break on the next one
        }
        writeBlock(lines, COL.action, false, false, false, source)
        return
      }
      writeBlock(split.rows, COL.action, false, false, false, source)
      newPage()
      text = split.rest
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

  const dualHeight = (left: unknown[], right: unknown[]) => Math.max(left.length, right.length) * LINE_H

  /** Two speeches side by side, kept together on one page when they fit. */
  function writeDual(leftSpeech: ProjectElement[], rightSpeech: ProjectElement[], continued: Set<string>) {
    const columns = [dualColumn(leftSpeech, 0, continued), dualColumn(rightSpeech, 1, continued)]
    const height = dualHeight(columns[0], columns[1])
    gapBefore(LINE_H) // blank line before the cues
    if (height > BODY_H) {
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
  y = MARGIN_TOP
  labeller.overflowPage()

  // Scenes sorted by order_index
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)

  const numbers = readScreenplaySettings(project.metadata).sceneNumbers
    ? sceneNumbers(scenes, scene => lockedSceneNumber(scene.content))
    : null

  /** A scene number in both margins, level with a heading's first line, as shooting scripts print them. */
  function marginNumbers(number: string) {
    doc.setFont("Courier", "bold")
    doc.text(number, MARGIN_LEFT - 18, y, { align: "right" })
    doc.text(number, PAGE_W - MARGIN_RIGHT + 18, y)
    doc.setFont("Courier", "normal")
  }

  /** The first block that prints after a heading, and the height it needs. */
  function leadOf(elements: ProjectElement[], continued: Set<string>): { id: string; height: number } | undefined {
    for (const run of groupSpeeches(elements)) {
      if (run.kind === "dual") {
        // Kept together, so the heading needs room for the whole pair.
        const height = dualHeight(dualColumn(run.left, 0, continued), dualColumn(run.right, 1, continued))
        return { id: run.left[0].id, height: height > BODY_H ? LINE_H * 2 : LINE_H + height }
      }
      const el = run.element
      const text = screenplayText(el.content || "").text
      if (!text || el.element_type === "NOTE" || el.element_type === "OUTLINE") continue
      switch (el.element_type) {
        case "CHARACTER":
        case "DUAL_DIALOG":
          return { id: el.id, height: LINE_H * 4 } // blank line, then the three a cue keeps together
        case "ACTION":
        case "TEXT":
          return { id: el.id, height: Math.round(LINE_H * 0.5) + openingRows(text, wrapAction) * LINE_H }
        default:
          return { id: el.id, height: LINE_H * 2 }
      }
    }
    return undefined
  }

  // Deleted scenes whose numbers were locked keep their place as OMITTED,
  // printed in number order before the first scene that follows them.
  const omitted = numbers ? omittedToPrint(project.metadata, numbers.values()) : []
  function writeOmitted(before?: string) {
    while (omitted.length && (before === undefined || compareSceneNumbers(omitted[0], before) < 0)) {
      const number = omitted.shift()!
      startItem([`omitted:${number}`])
      ensureSpace(LINE_H * 2)
      y += LINE_H
      unplaced = [`omitted:${number}`]
      printing = undefined
      revised = false // a placeholder isn't a change of its own
      marginNumbers(number)
      writeBlock(["OMITTED"], COL.scene, true)
    }
  }

  for (const scene of scenes) {
    const elements = [...(scene.elements ?? [])].sort(
      (a, b) => a.line_number - b.line_number,
    )
    const continued = continuedCueIds(elements, element => screenplayText(element.content || "").text)

    const number = numbers?.get(scene.id)
    if (number) writeOmitted(number)

    // Scene heading, kept on the page with the first block after it: a
    // heading never ends a page alone, and moves with a block that opens a
    // locked page.
    const heading = screenplayText(scene.scene_heading || "SCENE")
    const headingLines = wrapText(doc, heading.text, MAX_W.scene)
    const lead = leadOf(elements, continued)
    startItem(lead ? [scene.id, lead.id] : [scene.id])
    ensureSpace(Math.min(LINE_H * (1 + headingLines.length) + (lead?.height ?? 0), BODY_H))
    y += LINE_H // blank line before scene heading
    unplaced = [scene.id] // an element that printed nothing has no page
    printing = scene.id
    const sceneLayout: SceneLayout = { sceneId: scene.id, page, start: offset(), end: 0 }
    layout.scenes.push(sceneLayout)
    revised = !!latest && sceneRevision(scene) === latest.id
    if (number) marginNumbers(number)
    writeBlock(headingLines, COL.scene, true, true, false, rowSource(heading))

    for (const run of groupSpeeches(elements)) {
      if (run.kind === "dual") {
        const ids = [...run.left, ...run.right].map(element => element.id)
        startItem(ids)
        unplaced = ids
        printing = undefined
        revised = !!latest && [...run.left, ...run.right].some((element) => elementRevision(element) === latest.id)
        writeDual(run.left, run.right, continued)
        continue
      }
      const el = run.element
      revised = !!latest && elementRevision(el) === latest.id
      const block = screenplayText(el.content || "")
      const content = block.text
      if (!content || el.element_type === "NOTE" || el.element_type === "OUTLINE") {
        unplaced = []
        continue
      }
      startItem([el.id])
      unplaced = [el.id]
      printing = el.id

      switch (el.element_type) {
        case "ACTION":
        case "TEXT":
          gapBefore(Math.round(LINE_H * 0.5)) // half-line gap
          writeAction(block)
          break
        case "CHARACTER":
        case "DUAL_DIALOG": {
          gapBefore(LINE_H) // blank line before character cue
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
          gapBefore(LINE_H)
          ensureSpace(LINE_H)
          writeBlock(wrapText(doc, content, MAX_W.transition), COL.transition, false, true, true, rowSource(block))
          y += LINE_H
          break
        }
        case "SHOT":
        case "SEQUENCE": {
          gapBefore(Math.round(LINE_H * 0.5))
          ensureSpace(LINE_H)
          writeBlock(wrapText(doc, content, MAX_W.action), COL.action, false, true, false, rowSource(block))
          break
        }
        case "NEW_ACT":
        case "END_ACT": {
          gapBefore(LINE_H)
          ensureSpace(LINE_H)
          placeItem()
          layout.pageText[page - 1] ??= { id: el.id, offset: 0 }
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
        default:
          // A type this exporter doesn't know still prints, as action.
          gapBefore(Math.round(LINE_H * 0.5))
          writeAction(block)
      }
    }
    sceneLayout.end = offset()
  }

  writeOmitted()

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
  layout.labels = labeller.finish()
  layout.labels.forEach((label, index) => {
    doc.setPage(index + 2) // the title page comes first
    pageNumber(doc, label)
  })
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
