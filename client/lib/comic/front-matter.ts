/**
 * Comic front matter: what the title sheet, cast page and recap page print
 * before page one. Stored under `comic` in the project metadata, and shared by
 * the PDF, Word and text exports.
 */
import { plainInlineText } from "@/lib/editor/inline-content"
import type { ProjectMetadata } from "@/lib/project-metadata"
import { parseCue } from "@/lib/screenplay/speech"
import type { Scene } from "@/services/project"

/** Every field is optional plain text; multi-line fields keep their line
 *  breaks. The title itself is the project's title. */
export interface ComicFrontMatter {
  /** Issue or volume, e.g. "Issue 1 of 4". */
  issue?: string
  /** One credit per line, e.g. "Writer: Ada Brook". */
  credits?: string
  /** Draft name and date. */
  draft?: string
  /** Contact details for the title sheet, one line each. */
  contact?: string
  /** One character per line, e.g. "MARA: the pilot, forties". */
  cast?: string
  /** The story so far. */
  recap?: string
}

const FIELDS = ["issue", "credits", "draft", "contact", "cast", "recap"] as const

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** The known text fields, trimmed; empty fields are dropped. */
export function readFrontMatter(metadata: ProjectMetadata | undefined): ComicFrontMatter {
  const source = isObject(metadata?.comic) ? metadata.comic : {}
  const matter: ComicFrontMatter = {}
  for (const field of FIELDS) {
    const value = source[field]
    if (typeof value === "string" && value.trim()) matter[field] = value.trim()
  }
  return matter
}

/** Metadata with the front matter replaced. Other keys, including unknown ones
 *  under `comic`, are kept. */
export function withFrontMatter(metadata: ProjectMetadata | undefined, matter: ComicFrontMatter): ProjectMetadata {
  const comic: Record<string, unknown> = isObject(metadata?.comic) ? { ...metadata.comic } : {}
  for (const field of FIELDS) delete comic[field]
  return { ...(metadata ?? {}), comic: { ...comic, ...readFrontMatter({ comic: matter }) } }
}

/** A multi-line field's lines, without blank ones. */
export function frontMatterLines(value: string | undefined): string[] {
  return (value ?? "").split("\n").map((line) => line.trim()).filter(Boolean)
}

/** `cast` with a line added for everyone who speaks in the script and isn't
 *  listed yet, in order of appearance. */
export function castWithSpeakers(cast: string | undefined, scenes: Pick<Scene, "elements">[]): string {
  const lines = frontMatterLines(cast)
  const listed = new Set(lines.map((line) => parseCue(line.split(":")[0]).name))
  for (const element of scenes.flatMap((scene) => scene.elements ?? [])) {
    if (element.element_type !== "character") continue
    const { name } = parseCue(plainInlineText(element.content))
    if (!name || listed.has(name)) continue
    listed.add(name)
    lines.push(`${name}: `)
  }
  return lines.join("\n")
}
