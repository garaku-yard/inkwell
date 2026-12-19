/**
 * Screenplay revisions, as production tracks them. Once a script is out, each
 * round of changes is a revision set with a colour, in the industry's fixed
 * order (Blue, Pink, Yellow, …), and every line changed in that round carries
 * the set's mark: an asterisk in the margin and the colour in the page header.
 *
 * Sets live in the project's screenplay metadata. A changed element stores the
 * set's id under `formatting.revision`; a changed scene heading stores it in
 * the scene's document metadata. While a set is active, edits are marked as
 * they happen, the way Final Draft's revision mode works.
 */

import type { ProjectMetadata } from "@/lib/project-metadata"
import { readDocumentMetadata } from "@/lib/editor/document-metadata"

export interface RevisionSet {
  id: string
  /** "Blue", "Pink", … "Double Blue". */
  color: string
  /** The day the set was started, YYYY-MM-DD. */
  date: string
}

export interface Revisions {
  sets: RevisionSet[]
  /** The set new edits are marked with; none while marking is off. */
  active?: string
}

/** The first draft is white; revisions run through these, then repeat as Double, Triple. */
const ORDER = ["Blue", "Pink", "Yellow", "Green", "Goldenrod", "Buff", "Salmon", "Cherry"]
const CYCLE = ["White", ...ORDER]
const ROUNDS = ["Double", "Triple", "Quadruple"]

/** The colour of the `index`th revision (0 is the first, Blue). */
export function revisionColor(index: number): string {
  if (index < ORDER.length) return ORDER[index]
  const later = index - ORDER.length
  const round = Math.floor(later / CYCLE.length)
  return `${ROUNDS[round] ?? `${round + 2}x`} ${CYCLE[later % CYCLE.length]}`
}

/** Paper colours for showing a set on screen. Repeat rounds use the base colour. */
const SWATCH: Record<string, string> = {
  White: "#d4d4d4", Blue: "#7aa7e0", Pink: "#e98fb0", Yellow: "#e2c53d", Green: "#79bf74",
  Goldenrod: "#d9a520", Buff: "#d2b37a", Salmon: "#ee9272", Cherry: "#d2485a",
}

export function revisionSwatch(color: string): string {
  return SWATCH[color.split(" ").pop() ?? ""] ?? SWATCH.White
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value)

export function readRevisions(metadata: ProjectMetadata | undefined): Revisions {
  const screenplay = metadata?.screenplay
  const value = isObject(screenplay) ? screenplay.revisions : undefined
  if (!isObject(value) || !Array.isArray(value.sets)) return { sets: [] }
  const sets = value.sets.filter((set): set is RevisionSet =>
    isObject(set) && typeof set.id === "string" && typeof set.color === "string" && typeof set.date === "string")
  const active = typeof value.active === "string" && sets.some((set) => set.id === value.active) ? value.active : undefined
  return active ? { sets, active } : { sets }
}

export function withRevisions(metadata: ProjectMetadata | undefined, revisions: Revisions): ProjectMetadata {
  const current = metadata?.screenplay
  const base = isObject(current) ? current : {}
  return { ...(metadata ?? {}), screenplay: { ...base, revisions: { ...revisions } } }
}

/** A new set in the next colour, made active. */
export function startRevision(revisions: Revisions, date: string, id = crypto.randomUUID()): Revisions {
  const set = { id, color: revisionColor(revisions.sets.length), date }
  return { sets: [...revisions.sets, set], active: set.id }
}

/** The newest set: the one whose marks print as asterisks. */
export function latestRevision(revisions: Revisions): RevisionSet | undefined {
  return revisions.sets[revisions.sets.length - 1]
}

/** The set an element was last changed in. */
export function elementRevision(element: { formatting?: Record<string, string> }): string | undefined {
  return element.formatting?.revision || undefined
}

/** The set a scene heading was last changed in. */
export function sceneRevision(scene: { content?: string }): string | undefined {
  return readDocumentMetadata(scene.content ?? "").revision || undefined
}

/** An element's formatting carrying `revision`, or null when it already does. */
export function markedFormatting(formatting: Record<string, string> | undefined, revision: string): Record<string, string> | null {
  return formatting?.revision === revision ? null : { ...(formatting ?? {}), revision }
}

/** "12/19/26", the way revision headers date a page. */
export function revisionDate(date: string): string {
  const [year, month, day] = date.split("-")
  return year && month && day ? `${month}/${day}/${year.slice(-2)}` : date
}
