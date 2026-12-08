/**
 * Screenplay scene numbers. Unlocked, scenes number 1, 2, 3 in script order.
 * Locking stores each scene's number in its metadata; after that a scene
 * added between 12 and 13 becomes 12A (then 12B), one added before the first
 * locked scene becomes A1, and locked numbers never move. Unlocking clears
 * the stored numbers so the script renumbers in order.
 */

import { readDocumentMetadata } from "@/lib/editor/document-metadata"
import type { ProjectMetadata } from "@/lib/project-metadata"

/** Project-level screenplay settings, stored under `screenplay` in project metadata. */
export interface ScreenplaySettings {
  /** Show scene numbers in the editor, PDF and FDX. Off by default: spec
   *  scripts are usually sent without them. */
  sceneNumbers?: boolean
}

export function readScreenplaySettings(metadata: ProjectMetadata | undefined): ScreenplaySettings {
  const value = metadata?.screenplay
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return (value as ScreenplaySettings).sceneNumbers === true ? { sceneNumbers: true } : {}
}

export function withScreenplaySettings(metadata: ProjectMetadata | undefined, settings: ScreenplaySettings): ProjectMetadata {
  const current = metadata?.screenplay
  const base = current && typeof current === "object" && !Array.isArray(current) ? current : {}
  return { ...(metadata ?? {}), screenplay: { ...base, ...settings } }
}

/** A scene's locked number, if it has one. */
export function lockedSceneNumber(sceneContent: string | undefined): string | undefined {
  const value = readDocumentMetadata(sceneContent ?? "").sceneNumber?.trim().toUpperCase()
  return value || undefined
}

const NUMBER = /^([A-Z]*)(\d+)([A-Z]*)$/

/** The letter suffix after `suffix`: "" → "A", "A" → "B", "Z" → "AA". */
function nextSuffix(suffix: string): string {
  if (!suffix) return "A"
  const last = suffix[suffix.length - 1]
  return last === "Z" ? `${suffix}A` : `${suffix.slice(0, -1)}${String.fromCharCode(last.charCodeAt(0) + 1)}`
}

/**
 * Every scene's number, in script order, keyed by scene id. `locked` reads a
 * scene's stored number. A malformed stored number is used as written, and
 * scenes after it number from the previous well-formed one.
 */
export function sceneNumbers<S extends { id: string }>(scenes: S[], locked: (scene: S) => string | undefined): Map<string, string> {
  const numbers = new Map<string, string>()
  const stored = scenes.map(locked)
  if (stored.every(value => !value)) {
    scenes.forEach((scene, index) => numbers.set(scene.id, String(index + 1)))
    return numbers
  }

  const taken = new Set(stored.filter((value): value is string => !!value))
  const firstLocked = stored.findIndex(value => value && NUMBER.test(value))
  const firstNumber = firstLocked >= 0 ? NUMBER.exec(stored[firstLocked]!)![2] : "1"

  // Scenes before the first locked one take a letter prefix in script order: A1, B1, then 1.
  let prefix = ""
  for (let index = 0; index < Math.max(firstLocked, 0); index++) {
    if (stored[index]) continue
    do prefix = nextSuffix(prefix)
    while (taken.has(`${prefix}${firstNumber}`))
    taken.add(`${prefix}${firstNumber}`)
    numbers.set(scenes[index].id, `${prefix}${firstNumber}`)
  }

  let base = ""
  let suffix = ""
  scenes.forEach((scene, index) => {
    const value = stored[index]
    if (value) {
      numbers.set(scene.id, value)
      const parts = NUMBER.exec(value)
      if (parts && !parts[1]) {
        base = parts[2]
        suffix = parts[3]
      }
      return
    }
    if (numbers.has(scene.id)) return
    if (!base) {
      base = firstNumber
      suffix = ""
    }
    do suffix = nextSuffix(suffix)
    while (taken.has(`${base}${suffix}`))
    taken.add(`${base}${suffix}`)
    numbers.set(scene.id, `${base}${suffix}`)
  })
  return numbers
}
