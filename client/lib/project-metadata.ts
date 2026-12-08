/**
 * Project-level document metadata: one JSON object per project, stored in
 * `projects.metadata_json` on desktop and server and carried by sync and .iw.
 * Each format owns a key; the screenplay title page is the first. Keys this
 * version doesn't know are kept as they are, so a newer client's data
 * survives an older one saving.
 */

/** A screenplay title page. Every field is optional plain text; multi-line
 *  fields keep their line breaks. The title itself is the project's title. */
export interface TitlePage {
  /** Credit line above the authors, e.g. "Written by" or "Screenplay by". */
  credit?: string
  /** Author names, one per line. */
  authors?: string
  /** Source material, e.g. "Based on the novel by Ada Brook". */
  source?: string
  /** Draft name and date, e.g. "Second Draft, 8 December 2026". */
  draftDate?: string
  /** Contact details for the lower left, one line each. */
  contact?: string
  /** Lower-right notes such as a registration or copyright line. */
  notes?: string
}

export interface ProjectMetadata {
  titlePage?: TitlePage
  [key: string]: unknown
}

const TITLE_PAGE_FIELDS = ["credit", "authors", "source", "draftDate", "contact", "notes"] as const

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value)

/** Reads stored metadata, tolerating anything malformed as empty. */
export function parseProjectMetadata(json: string | null | undefined): ProjectMetadata {
  if (!json) return {}
  try {
    const value: unknown = JSON.parse(json)
    return isObject(value) ? (value as ProjectMetadata) : {}
  } catch {
    return {}
  }
}

/** The title page's known text fields, trimmed; empty fields are dropped. */
export function readTitlePage(metadata: ProjectMetadata | undefined): TitlePage {
  const source = isObject(metadata?.titlePage) ? metadata.titlePage : {}
  const page: TitlePage = {}
  for (const field of TITLE_PAGE_FIELDS) {
    const value = (source as Record<string, unknown>)[field]
    if (typeof value === "string" && value.trim()) page[field] = value.trim()
  }
  return page
}

/** Metadata with the title page replaced, every other key kept. */
export function withTitlePage(metadata: ProjectMetadata | undefined, titlePage: TitlePage): ProjectMetadata {
  return { ...(metadata ?? {}), titlePage: readTitlePage({ titlePage }) }
}
