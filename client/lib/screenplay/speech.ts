/**
 * Screenplay speech structure, shared by the editor and the PDF/FDX exports.
 *
 * A speech is a character cue followed by its parentheticals, dialogue and
 * lyrics. Dual dialogue is stored as an element type: a `DUAL_DIALOG` cue
 * opens the right-hand column beside the speech just before it. Character
 * extensions stay in the cue's text ("MARA (V.O.)"), as Final Draft and
 * Fountain keep them, and (CONT'D) is derived at display and export time,
 * never stored.
 */

/** Element types that open a speech. */
export const CUE_TYPES: ReadonlySet<string> = new Set(["CHARACTER", "DUAL_DIALOG"])

/** Element types that belong to the speech whose cue precedes them. */
export const SPEECH_TYPES: ReadonlySet<string> = new Set(["PARENTHETICAL", "DIALOG", "DIALOGUE", "LYRICS"])

/** Element types that end a run of action between two cues of one speaker. */
const CONTINUITY_BREAKS: ReadonlySet<string> = new Set(["NEW_ACT", "END_ACT"])

export interface Cue {
  /** Speaker name, uppercased, without extensions. */
  name: string
  /** Extensions in the order written, without brackets, uppercased: V.O., O.S., CONT'D. */
  extensions: string[]
}

/** Splits a cue's plain text into the speaker's name and its extensions. */
export function parseCue(text: string): Cue {
  let rest = text.replace(/\s+/g, " ").trim().toUpperCase()
  const extensions: string[] = []
  for (let match = rest.match(/\s*\(([^()]*)\)$/); match; match = rest.match(/\s*\(([^()]*)\)$/)) {
    const extension = match[1].trim()
    if (extension) extensions.unshift(extension)
    rest = rest.slice(0, match.index).trimEnd()
  }
  return { name: rest, extensions }
}

/** True when a cue already carries a typed (CONT'D), however it was spelled. */
export function hasContinued(cue: Cue): boolean {
  return cue.extensions.some(extension => /^CONT[’'`]?D\.?$|^CONTINUED$/.test(extension))
}

interface ElementLike { element_type: string }

/** One unit of a scene's layout: an element on its own, or two speeches side by side. */
export type SpeechRun<E> =
  | { kind: "element"; element: E }
  | { kind: "dual"; left: E[]; right: E[] }

/** The cue and its following speech elements, starting at `start`. */
function speechAt<E extends ElementLike>(elements: E[], start: number): E[] {
  let end = start + 1
  while (end < elements.length && SPEECH_TYPES.has(elements[end].element_type)) end++
  return elements.slice(start, end)
}

/**
 * Groups one scene's elements (in script order) into layout runs. A
 * `CHARACTER` speech followed directly by a `DUAL_DIALOG` speech becomes one
 * dual run. A `DUAL_DIALOG` cue with no speech before it lays out as an
 * ordinary cue, so nothing is hidden.
 */
export function groupSpeeches<E extends ElementLike>(elements: E[]): SpeechRun<E>[] {
  const runs: SpeechRun<E>[] = []
  let index = 0
  while (index < elements.length) {
    const element = elements[index]
    if (element.element_type === "CHARACTER") {
      const left = speechAt(elements, index)
      const next = elements[index + left.length]
      if (next?.element_type === "DUAL_DIALOG") {
        const right = speechAt(elements, index + left.length)
        runs.push({ kind: "dual", left, right })
        index += left.length + right.length
        continue
      }
    }
    runs.push({ kind: "element", element })
    index++
  }
  return runs
}

/**
 * The cue type to store for a cue placed at `index` in one scene's elements
 * (the elements before it in script order). `DUAL_DIALOG` stays dual only
 * when a `CHARACTER` speech ends right before it, the pairing
 * `groupSpeeches` lays out; with no first speaker it becomes `CHARACTER`.
 */
export function cueTypeAt<E extends ElementLike>(elements: E[], index: number, type: string): string {
  if (type !== "DUAL_DIALOG") return type
  let before = index - 1
  while (before >= 0 && SPEECH_TYPES.has(elements[before].element_type)) before--
  return before >= 0 && elements[before].element_type === "CHARACTER" ? type : "CHARACTER"
}

/**
 * Ids of the cues in one scene that print with an automatic (CONT'D): the
 * same speaker speaks again after other material in the same scene. Cues in
 * a dual pair never continue and reset the speaker, as do act breaks; a cue
 * whose writer already typed (CONT'D) keeps its own.
 */
export function continuedCueIds<E extends ElementLike & { id: string }>(
  elements: E[],
  cueText: (element: E) => string,
): Set<string> {
  const continued = new Set<string>()
  let lastSpeaker: string | null = null
  for (const run of groupSpeeches(elements)) {
    if (run.kind === "dual") {
      lastSpeaker = null
      continue
    }
    const { element } = run
    if (CONTINUITY_BREAKS.has(element.element_type)) {
      lastSpeaker = null
      continue
    }
    if (!CUE_TYPES.has(element.element_type)) continue
    const cue = parseCue(cueText(element))
    if (!cue.name) continue
    if (cue.name === lastSpeaker && !hasContinued(cue)) continued.add(element.id)
    lastSpeaker = cue.name
  }
  return continued
}
