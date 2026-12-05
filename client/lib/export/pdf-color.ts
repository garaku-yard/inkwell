import type { jsPDF } from "jspdf"

import type { InlineRun } from "@/lib/editor/inline-content"

/** A colored stretch of a block's visible text, by UTF-16 offset. */
export interface ColorMark {
  start: number
  end: number
  color: string
}

/** A block's visible text plus where its authored colors fall. */
export interface ColoredText {
  text: string
  marks: ColorMark[]
}

export function coloredText(runs: InlineRun[]): ColoredText {
  let cursor = 0
  const marks: ColorMark[] = []
  for (const run of runs) {
    const start = cursor
    cursor += run.text.length
    if (run.color) marks.push({ start, end: cursor, color: run.color })
  }
  return { text: runs.map((run) => run.text).join(""), marks }
}

/** Trims surrounding whitespace, moving the marks with the text. */
export function trimColored({ text, marks }: ColoredText): ColoredText {
  const lead = text.length - text.trimStart().length
  const trimmed = text.trim()
  return {
    text: trimmed,
    marks: marks
      .map((mark) => ({ ...mark, start: Math.max(0, mark.start - lead), end: Math.min(trimmed.length, mark.end - lead) }))
      .filter((mark) => mark.end > mark.start),
  }
}

/** Puts `prefix` and `suffix` around the text, shifting the marks to match. */
export function wrapColored({ text, marks }: ColoredText, prefix: string, suffix: string): ColoredText {
  return { text: `${prefix}${text}${suffix}`, marks: marks.map((mark) => ({ ...mark, start: mark.start + prefix.length, end: mark.end + prefix.length })) }
}

function setColor(doc: jsPDF, color: string | null) {
  if (!color) { doc.setTextColor(0); return }
  const hex = color.slice(1)
  doc.setTextColor(Number.parseInt(hex.slice(0, 2), 16), Number.parseInt(hex.slice(2, 4), 16), Number.parseInt(hex.slice(4, 6), 16))
}

/**
 * Draws one wrapped row of a block, switching colour at each mark boundary.
 * `start` is where the row begins in the block's text; `out` is the row as
 * printed (it may be uppercased, which keeps offsets for screenplay text).
 * Leaves the text colour black.
 */
export function drawColoredRow(doc: jsPDF, out: string, start: number, marks: ColorMark[], left: number, y: number) {
  const end = start + out.length
  const cuts = new Set([start, end])
  for (const mark of marks) {
    if (mark.end <= start || mark.start >= end) continue
    cuts.add(Math.max(start, mark.start))
    cuts.add(Math.min(end, mark.end))
  }
  const bounds = [...cuts].sort((a, b) => a - b)
  for (let i = 0; i < bounds.length - 1; i++) {
    const from = bounds[i]
    const to = bounds[i + 1]
    const mark = marks.find((item) => item.start <= from && item.end >= to)
    setColor(doc, mark?.color ?? null)
    doc.text(out.slice(from - start, to - start), left + doc.getTextWidth(out.slice(0, from - start)), y)
  }
  doc.setTextColor(0)
}
