/**
 * Where an action block may break across two printed pages: after a full
 * sentence, with at least two rows on each side, as printed scripts do.
 */

/** Rows a page must keep, and rows the next page must open with. */
const MIN_ROWS = 2

/** Short forms that end in a full stop without ending the sentence. */
const ABBREVIATION = /(?:^|[\s("'“‘])(?:\p{L}|Mr|Mrs|Ms|Mx|Dr|Prof|Sgt|Lt|Capt|Col|Gen|Det|Rev|St|Jr|Sr|No|vs)\.$/iu

/** A sentence's closing marks and the space after it, or a line break. */
const SENTENCE_END = /[.!?…]+["'”’)\]]*\s+|\s*\n\s*/g

/** Offsets where a new sentence starts, not counting the first. */
export function sentenceStarts(text: string): number[] {
  const starts: number[] = []
  for (const match of text.matchAll(SENTENCE_END)) {
    const next = match.index + match[0].length
    if (match.index === 0 || next >= text.length) continue
    const sentence = text.slice(0, next).trimEnd()
    // "He waits... then runs" carries on, and "Mr. Hale" is one name.
    if (!match[0].includes("\n") && (/^\p{Ll}/u.test(text.slice(next)) || ABBREVIATION.test(sentence))) continue
    starts.push(next)
  }
  return starts
}

export interface ActionBreak {
  /** The rows that stay on the page. */
  rows: string[]
  /** The text that carries on over the page. */
  rest: string
}

function breakAt(text: string, start: number, wrap: (text: string) => string[]): ActionBreak | undefined {
  const rows = wrap(text.slice(0, start).trimEnd())
  const rest = text.slice(start)
  return rows.length >= MIN_ROWS && wrap(rest).length >= MIN_ROWS ? { rows, rest } : undefined
}

/** The break that keeps the most text within `room` rows, if there is one. */
export function lastBreakWithin(text: string, room: number, wrap: (text: string) => string[]): ActionBreak | undefined {
  if (room < MIN_ROWS) return undefined
  for (const start of sentenceStarts(text).reverse()) {
    const found = breakAt(text, start, wrap)
    if (found && found.rows.length <= room) return found
  }
  return undefined
}

/** The fewest rows of a block that can share a page with what comes before it. */
export function openingRows(text: string, wrap: (text: string) => string[]): number {
  for (const start of sentenceStarts(text)) {
    const found = breakAt(text, start, wrap)
    if (found) return found.rows.length
  }
  return wrap(text).length
}
