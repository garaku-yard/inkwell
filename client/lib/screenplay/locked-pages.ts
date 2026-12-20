/**
 * Locked pages and omitted scenes, the two ways a production script keeps
 * its references stable once it's out.
 *
 * Locking pages records what each printed page starts with. From then on a
 * page that grows spills onto A pages (12A, 12B) instead of pushing every
 * later page along, and a page whose material is gone folds into the one
 * before it, numbered as a range (12-13).
 *
 * With scene numbers locked, deleting a scene keeps its number in the script
 * as an OMITTED placeholder, so scene 13 is still scene 13.
 */

import type { ProjectMetadata } from "@/lib/project-metadata"

export interface LockedPage {
  label: string
  /** The scene or element the page starts with; null when it starts partway
   *  through one (a speech continued from the page before). */
  start: string | null
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value)

function screenplayOf(metadata: ProjectMetadata | undefined): Record<string, unknown> {
  const value = metadata?.screenplay
  return isObject(value) ? value : {}
}

function withScreenplay(metadata: ProjectMetadata | undefined, changes: Record<string, unknown>): ProjectMetadata {
  const next = { ...screenplayOf(metadata), ...changes }
  for (const key of Object.keys(changes)) if (changes[key] === undefined) delete next[key]
  return { ...(metadata ?? {}), screenplay: next }
}

/** The locked pages, or none when pages aren't locked. */
export function readLockedPages(metadata: ProjectMetadata | undefined): LockedPage[] | undefined {
  const value = screenplayOf(metadata).lockedPages
  if (!Array.isArray(value) || value.length === 0) return undefined
  const pages = value.filter((page): page is LockedPage =>
    isObject(page) && typeof page.label === "string" && (typeof page.start === "string" || page.start === null))
  return pages.length ? pages : undefined
}

export function withLockedPages(metadata: ProjectMetadata | undefined, pages: LockedPage[] | undefined): ProjectMetadata {
  return withScreenplay(metadata, { lockedPages: pages })
}

/** Numbers of deleted scenes that print as OMITTED. */
export function readOmittedScenes(metadata: ProjectMetadata | undefined): string[] {
  const value = screenplayOf(metadata).omittedScenes
  return Array.isArray(value) ? value.filter((number): number is string => typeof number === "string" && !!number) : []
}

export function withOmittedScenes(metadata: ProjectMetadata | undefined, numbers: string[]): ProjectMetadata {
  return withScreenplay(metadata, { omittedScenes: numbers.length ? numbers : undefined })
}

/** The metadata with a deleted scene's locked number kept as OMITTED, or
 *  null when the scene had no locked number to keep. */
export function withSceneOmitted(metadata: ProjectMetadata | undefined, number: string | undefined): ProjectMetadata | null {
  if (!number) return null
  const current = readOmittedScenes(metadata)
  return current.includes(number) ? null : withOmittedScenes(metadata, [...current, number])
}

/** The OMITTED numbers to print, in order: a number a scene holds again (a
 *  deletion undone) isn't omitted any more. */
export function omittedToPrint(metadata: ProjectMetadata | undefined, inUse: Iterable<string>): string[] {
  const used = new Set(inUse)
  return readOmittedScenes(metadata).filter((number) => !used.has(number)).sort(compareSceneNumbers)
}

const NUMBER = /^([A-Z]*)(\d+)([A-Z]*)$/

/** Script order of two scene numbers: 12 < 12A < 12B < 13, and A1 < 1. */
export function compareSceneNumbers(a: string, b: string): number {
  const x = NUMBER.exec(a)
  const y = NUMBER.exec(b)
  if (!x || !y) return a.localeCompare(b)
  return Number(x[2]) - Number(y[2])
    || (x[1] ? (y[1] ? x[1].localeCompare(y[1]) : -1) : y[1] ? 1 : 0)
    || x[3].length - y[3].length || x[3].localeCompare(y[3])
}

/** The letters after `suffix`: "" → "A", "A" → "B", "Z" → "AA". */
function nextSuffix(suffix: string): string {
  if (!suffix) return "A"
  const last = suffix[suffix.length - 1]
  return last === "Z" ? `${suffix}A` : `${suffix.slice(0, -1)}${String.fromCharCode(last.charCodeAt(0) + 1)}`
}

/**
 * Labels body pages as a layout produces them. Without a lock pages number
 * 1, 2, 3. With one, the layout asks `opens(id)` before each scene or
 * element, and starts a new page (`lockedPage`) when it opens a locked page;
 * any other new page is an overflow (`overflowPage`).
 */
export class PageLabeller {
  readonly labels: string[] = []
  private current = -1
  private suffix = ""
  private readonly starts = new Map<string, number>()

  constructor(private readonly locked: LockedPage[] | undefined) {
    locked?.forEach((page, index) => { if (page.start) this.starts.set(page.start, index) })
  }

  /** The locked page this scene or element opens, if it's still ahead. */
  opens(id: string): number | undefined {
    const index = this.starts.get(id)
    return index !== undefined && index > this.current ? index : undefined
  }

  /** A page the layout ran onto. It's the next locked page when that one
   *  started mid-speech; otherwise an A page after the current one. */
  overflowPage(): string {
    const locked = this.locked
    if (!locked) return this.push(String(this.labels.length + 1))
    const following = locked[this.current + 1]
    if (following && (following.start === null || this.current < 0)) {
      this.current++
      this.suffix = ""
      return this.push(following.label)
    }
    if (this.current < 0) return this.push(String(this.labels.length + 1))
    this.suffix = nextSuffix(this.suffix)
    return this.push(`${locked[this.current].label}${this.suffix}`)
  }

  /** Locked page `index` begins. `reuse` relabels the page just started (it
   *  holds nothing yet) instead of counting a new one. */
  lockedPage(index: number, reuse: boolean): string {
    const locked = this.locked!
    if (reuse) this.labels.pop()
    this.foldSkipped(index)
    this.current = index
    this.suffix = ""
    return this.push(locked[index].label)
  }

  /** Locked pages after the last one printed are gone: fold them into it. */
  finish(): string[] {
    if (this.locked) this.foldSkipped(this.locked.length)
    return this.labels
  }

  private foldSkipped(upTo: number) {
    const locked = this.locked!
    if (upTo - 1 > this.current && this.labels.length) {
      this.labels[this.labels.length - 1] += `-${locked[upTo - 1].label}`
    }
  }

  private push(label: string) {
    this.labels.push(label)
    return label
  }
}
