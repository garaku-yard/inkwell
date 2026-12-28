import type { FullProject } from "@/services/project"
import { editorHtmlToInline, readInlineRuns } from "@/lib/editor/inline-content"
import { saveExport, type SaveResult } from "@/lib/export/save-file"
import { groupSpeeches } from "@/lib/screenplay/speech"
import type { ProjectElement } from "@/services/project"
import type { ScreenplayLayout } from "@/lib/export/screenplay-pdf"
import { finalDraftRevisionName, revisionPageColor } from "@/lib/screenplay/fdx-revisions"
import { compareSceneNumbers, omittedToPrint, readLockedPages } from "@/lib/screenplay/locked-pages"
import { elementRevision, readRevisions, sceneRevision } from "@/lib/screenplay/revisions"
import { readTitlePage } from "@/lib/project-metadata"
import { lockedSceneNumber, readScreenplaySettings, sceneNumbers } from "@/lib/screenplay/scene-numbers"

// Maps our element types to Final Draft paragraph types
const FDX_TYPE: Record<string, string> = {
  ACTION:        "Action",
  TEXT:          "Action",
  CHARACTER:     "Character",
  PARENTHETICAL: "Parenthetical",
  DIALOG:        "Dialogue",
  DIALOGUE:      "Dialogue",
  TRANSITION:    "Transition",
  SHOT:          "Shot",
  NEW_ACT:       "Act Break",
  END_ACT:       "Act Break",
  DUAL_DIALOG:   "Character",
  LYRICS:        "Dialogue",
  SEQUENCE:      "Action",
}

/** Types Final Draft reads natively. Every other Inkwell type is written as
 *  its closest Final Draft paragraph plus an InkwellType attribute, so the
 *  words survive in Final Draft and the exact type comes back on import. */
const NATIVE = new Set(["ACTION", "CHARACTER", "PARENTHETICAL", "DIALOG", "DIALOGUE", "TRANSITION", "SHOT", "NEW_ACT"])

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

/** Final Draft writes colours as 16 bits a channel: #b42318 → #B4B423231818. */
function fdxColor(color: string): string {
  const [r, g, b] = [1, 3, 5].map(i => color.slice(i, i + 2).toUpperCase())
  return `#${r}${r}${g}${g}${b}${b}`
}

/** `revision` is the number of the set the text was last changed in. */
function fdxRuns(content: string, revision?: number): string {
  return readInlineRuns(editorHtmlToInline(content)).map(run => {
    const styles = [run.strong && "Bold", run.emphasis && "Italic", run.underline && "Underline"].filter(Boolean)
    const color = run.color ? ` Color="${fdxColor(run.color)}"` : ""
    return `<Text${styles.length ? ` Style="${styles.join("+")}"` : ""}${color}${revision ? ` RevisionID="${revision}"` : ""}>${escapeXml(run.text)}</Text>`
  }).join("")
}

const plainLength = (content: string) =>
  readInlineRuns(editorHtmlToInline(content)).reduce((length, run) => length + run.text.length, 0)

/** Records each paragraph as it is written: Final Draft places locked pages by
 *  counting characters from the start of the script, one more per paragraph. */
type Place = (id: string, content: string) => void

/** One element as FDX paragraph lines, or none for notes, outline beats and
 *  empty elements. Inside a DualDialogue the second Character is identified by
 *  its position, so it needs no InkwellType. */
function fdxParagraph(el: ProjectElement, indent: string, inDual: boolean, revision: number | undefined, place: Place): string[] {
  const content = el.content?.trim()
  if (!content) return []
  // Notes and outline beats are the writer's own; they never leave Inkwell.
  if (el.element_type === "NOTE" || el.element_type === "OUTLINE") return []

  const fdxType = FDX_TYPE[el.element_type] ?? "Action"
  const keepType = !NATIVE.has(el.element_type) && !(inDual && el.element_type === "DUAL_DIALOG")
  const text =
    el.element_type === "PARENTHETICAL"
      ? `(${content.replace(/^\(|\)$/g, "")})`
      : content
  place(el.id, text)

  return [
    `${indent}<Paragraph Type="${fdxType}"${keepType ? ` InkwellType="${escapeXml(el.element_type)}"` : ""}>`,
    `${indent}  ${fdxRuns(text, revision)}`,
    `${indent}</Paragraph>`,
  ]
}

/** Title page paragraphs. Final Draft reads them as aligned lines; the
 *  InkwellField attribute lets Inkwell read each field back on import. */
function titlePageParagraphs(project: FullProject): string[] {
  const page = readTitlePage(project.metadata)
  const out: string[] = []
  const line = (text: string, alignment: "Center" | "Left" | "Right", field?: string) =>
    out.push(`      <Paragraph Alignment="${alignment}"${field ? ` InkwellField="${field}"` : ""}>`, `        <Text>${escapeXml(text)}</Text>`, `      </Paragraph>`)
  const blank = (count: number) => { for (let i = 0; i < count; i++) line("", "Center") }
  const each = (text: string | undefined, alignment: "Center" | "Left" | "Right", field: string) => {
    for (const row of (text ?? "").split(/\r?\n/)) if (row.trim()) line(row.trim(), alignment, field)
  }

  line(project.title, "Center", "title")
  if (page.authors) {
    blank(3)
    line(page.credit || "Written by", "Center", "credit")
    blank(1)
    each(page.authors, "Center", "authors")
  }
  if (page.source) {
    blank(2)
    each(page.source, "Center", "source")
  }
  if (page.contact || page.draftDate || page.notes) blank(12)
  each(page.contact, "Left", "contact")
  each(page.draftDate, "Right", "draftDate")
  each(page.notes, "Right", "notes")
  return out
}

/** The revision sets, in Final Draft's numbering: the first is 1. */
function revisionsBlock(project: FullProject): string[] {
  const { sets, active } = readRevisions(project.metadata)
  if (!sets.length) return []
  const current = sets.findIndex(set => set.id === active) + 1 || sets.length
  return [
    `  <Revisions ActiveSet="${current}" Location="7.75" RevisionMode="${active ? "Yes" : "No"}" RevisionsShown="Active" ShowAllMarks="No" ShowAllSets="No" ShowPageColor="No">`,
    ...sets.map((set, index) =>
      `    <Revision Color="#000000000000" FullRevision="No" ID="${index + 1}" Mark="*" Name="${escapeXml(finalDraftRevisionName(set))}" PageColor="${revisionPageColor(set.color)}" Style=""/>`),
    `  </Revisions>`,
  ]
}

/**
 * The locked pages, at the character each one starts on. A pages are left out:
 * they are a locked page's overflow, which the reader lays out again, and how
 * Final Draft stores them isn't known. A range such as 12-13 keeps its first page.
 */
function lockedPagesBlock(layout: ScreenplayLayout, starts: Map<string, number>): string[] {
  const pages: string[] = []
  let last = -1
  layout.labels.forEach((label, index) => {
    const number = /^(\d+)(?:-\w+)?$/.exec(label)?.[1]
    const first = layout.pageStarts[index]
    const text = first === null ? layout.pageText[index] : { id: first, offset: 0 }
    const start = text && starts.get(text.id)
    if (!number || !text || start === undefined || start + text.offset <= last) return
    last = start + text.offset
    pages.push(`    <LockedPage LevelIndex="${pages.length}" LockLevel="0" PageNumber="${number}" Position="${last}"/>`)
  })
  return pages.length ? [`  <LockedPages>`, ...pages, `  </LockedPages>`] : []
}

/** `layout` is how the script prints; locked pages are written only with it. */
export function buildScreenplayFdx(project: FullProject, layout?: ScreenplayLayout): string {
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)

  const paragraphs: string[] = []
  const numbers = readScreenplaySettings(project.metadata).sceneNumbers
    ? sceneNumbers(scenes, scene => lockedSceneNumber(scene.content))
    : null

  const starts = new Map<string, number>()
  let offset = 0
  const place: Place = (id, content) => {
    starts.set(id, offset)
    offset += plainLength(content) + 1
  }
  const revisionNumbers = new Map(readRevisions(project.metadata).sets.map((set, index) => [set.id, index + 1]))
  const revisionOf = (id: string | undefined) => (id ? revisionNumbers.get(id) : undefined)

  // A deleted scene's locked number keeps its place, as it does in print.
  const omitted = numbers ? omittedToPrint(project.metadata, numbers.values()) : []
  const writeOmitted = (before?: string) => {
    while (omitted.length && (before === undefined || compareSceneNumbers(omitted[0], before) < 0)) {
      const number = omitted.shift()!
      place(`omitted:${number}`, "OMITTED")
      paragraphs.push(`    <Paragraph Number="${escapeXml(number)}" Type="Scene Heading">`, `      <Text>OMITTED</Text>`, `    </Paragraph>`)
    }
  }

  for (const scene of scenes) {
    // Scene heading, numbered the way Final Draft stores it when numbers are on.
    const number = numbers?.get(scene.id)
    if (number) writeOmitted(number)
    const heading = scene.scene_heading || "SCENE"
    place(scene.id, heading)
    paragraphs.push(
      `    <Paragraph${number ? ` Number="${escapeXml(number)}"` : ""} Type="Scene Heading">`,
      `      ${fdxRuns(heading, revisionOf(sceneRevision(scene)))}`,
      `    </Paragraph>`,
    )

    const elements = [...(scene.elements ?? [])].sort(
      (a, b) => a.line_number - b.line_number,
    )

    for (const run of groupSpeeches(elements)) {
      if (run.kind === "dual") {
        // Final Draft nests both speeches in one typeless paragraph; the
        // second Character inside starts the right-hand column.
        const inner = [...run.left, ...run.right].flatMap(el => fdxParagraph(el, "        ", true, revisionOf(elementRevision(el)), place))
        paragraphs.push(`    <Paragraph>`, `      <DualDialogue>`, ...inner, `      </DualDialogue>`, `    </Paragraph>`)
        continue
      }
      paragraphs.push(...fdxParagraph(run.element, "    ", false, revisionOf(elementRevision(run.element)), place))
    }
  }

  writeOmitted()

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>`,
    `<FinalDraft DocumentType="Script" Template="No" Version="5">`,
    `  <Content>`,
    ...paragraphs,
    `  </Content>`,
    `  <TitlePage>`,
    `    <Content>`,
    ...titlePageParagraphs(project),
    `    </Content>`,
    `  </TitlePage>`,
    `  <Header FooterFirstPageNumber="2" HeaderAndFooterVisibility="0" StartingPageNumber="1">`,
    `  </Header>`,
    `  <Footer>`,
    `  </Footer>`,
    ...(layout && readLockedPages(project.metadata) ? lockedPagesBlock(layout, starts) : []),
    ...revisionsBlock(project),
    `</FinalDraft>`,
  ].join("\n")
}

export async function exportScreenplayToFDX(project: FullProject): Promise<SaveResult> {
  // Only locked pages need the layout, and with it the PDF library.
  const layout = readLockedPages(project.metadata)
    ? (await import("@/lib/export/screenplay-pdf")).screenplayLayout(project)
    : undefined
  return saveExport(`${project.title.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "screenplay"}.fdx`, buildScreenplayFdx(project, layout), "application/xml")
}
