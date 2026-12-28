/**
 * Revision sets as Final Draft names and numbers them. FDX has no published
 * specification; this follows files Final Draft itself saved: a set is
 * "Blue Rev. (12/19/26)", repeat rounds are "2nd Blue", and changed text
 * carries the set's number as RevisionID, where 0 means unchanged.
 */

import { revisionColor, revisionDate, type Revisions, type RevisionSet } from "@/lib/screenplay/revisions"

/** Final Draft's paper colours, 16 bits a channel. */
const PAGE_COLORS: Record<string, string> = {
  White: "#FFFFFFFFFFFF", Blue: "#C6C6EDEDFEFE", Pink: "#FDFDCCCCD4D4", Yellow: "#FDFDFFFFABAB", Green: "#D1D1FEFED0D0",
  Goldenrod: "#FAFACDCD3939", Buff: "#FCFCEDED9D9D", Salmon: "#F8F8AEAE8E8E", Cherry: "#FBFBA4A4B4B4",
}

export const revisionPageColor = (color: string) => PAGE_COLORS[color.split(" ").pop() ?? ""] ?? PAGE_COLORS.White

const ROUNDS: Array<[inkwell: string, finalDraft: string]> = [["Double", "2nd"], ["Triple", "3rd"], ["Quadruple", "4th"]]

export function finalDraftRevisionName(set: RevisionSet): string {
  const [first, ...rest] = set.color.split(" ")
  const round = ROUNDS.find(([name]) => name === first)
  const color = round && rest.length ? [round[1], ...rest].join(" ") : set.color
  return `${color} Rev. (${set.date ? revisionDate(set.date) : "mm/dd/yy"})`
}

function parseDate(name: string): string {
  const match = /(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/.exec(name)
  if (!match) return ""
  const [, month, day, year] = match
  return `${year.length === 2 ? `20${year}` : year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
}

function parseColor(name: string, number: number): string {
  const [first, ...rest] = name.replace(/\(.*$/, "").replace(/[\d/]+\/\d+/, "")
    .replace(/\b(Rev|Revisions?|Pages?)\b\.?/i, "").trim().split(/\s+/)
  if (!first) return revisionColor(number - 1)
  const round = ROUNDS.find(([, ordinal]) => ordinal === first)
  return [round && rest.length ? round[0] : first, ...rest].join(" ")
}

/** The id an imported set gets from its Final Draft number. */
export const importedRevisionId = (number: number) => `fdx-${number}`

/**
 * The sets a script has reached. Final Draft lists every colour it could ever
 * use, so the ones after the last set used, dated or being written in are left out.
 */
export function parseRevisions(block: Element | undefined, used: Iterable<number>): Revisions | undefined {
  if (!block) return undefined
  const listed = [...block.children].filter((node) => node.tagName === "Revision")
    .map((node) => ({ number: Number(node.getAttribute("ID")), name: node.getAttribute("Name") ?? "" }))
    .filter(({ number }) => Number.isInteger(number) && number > 0)
    .sort((a, b) => a.number - b.number)
  const writing = block.getAttribute("RevisionMode") === "Yes" ? Number(block.getAttribute("ActiveSet")) : 0
  const reached = Math.max(0, writing || 0, ...used, ...listed.filter(({ name }) => parseDate(name)).map(({ number }) => number))
  const sets = listed.filter(({ number }) => number <= reached)
    .map(({ number, name }): RevisionSet => ({ id: importedRevisionId(number), color: parseColor(name, number), date: parseDate(name) }))
  if (!sets.length) return undefined
  const active = sets.find((set) => set.id === importedRevisionId(writing))?.id
  return active ? { sets, active } : { sets }
}
