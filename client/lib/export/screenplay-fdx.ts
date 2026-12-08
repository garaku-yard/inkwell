import type { FullProject } from "@/services/project"
import { editorHtmlToInline, readInlineRuns } from "@/lib/editor/inline-content"
import { saveExport, type SaveResult } from "@/lib/export/save-file"
import { groupSpeeches } from "@/lib/screenplay/speech"
import type { ProjectElement } from "@/services/project"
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

function fdxRuns(content: string): string {
  return readInlineRuns(editorHtmlToInline(content)).map(run => {
    const styles = [run.strong && "Bold", run.emphasis && "Italic", run.underline && "Underline"].filter(Boolean)
    const color = run.color ? ` Color="${fdxColor(run.color)}"` : ""
    return `<Text${styles.length ? ` Style="${styles.join("+")}"` : ""}${color}>${escapeXml(run.text)}</Text>`
  }).join("")
}

/** One element as FDX paragraph lines, or none for notes, outline beats and
 *  empty elements. Inside a DualDialogue the second Character is identified by
 *  its position, so it needs no InkwellType. */
function fdxParagraph(el: ProjectElement, indent: string, inDual: boolean): string[] {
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

  return [
    `${indent}<Paragraph Type="${fdxType}"${keepType ? ` InkwellType="${escapeXml(el.element_type)}"` : ""}>`,
    `${indent}  ${fdxRuns(text)}`,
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

export function buildScreenplayFdx(project: FullProject): string {
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)

  const paragraphs: string[] = []
  const numbers = readScreenplaySettings(project.metadata).sceneNumbers
    ? sceneNumbers(scenes, scene => lockedSceneNumber(scene.content))
    : null

  for (const scene of scenes) {
    // Scene heading, numbered the way Final Draft stores it when numbers are on.
    const number = numbers?.get(scene.id)
    paragraphs.push(
      `    <Paragraph${number ? ` Number="${escapeXml(number)}"` : ""} Type="Scene Heading">`,
      `      ${fdxRuns(scene.scene_heading || "SCENE")}`,
      `    </Paragraph>`,
    )

    const elements = [...(scene.elements ?? [])].sort(
      (a, b) => a.line_number - b.line_number,
    )

    for (const run of groupSpeeches(elements)) {
      if (run.kind === "dual") {
        // Final Draft nests both speeches in one typeless paragraph; the
        // second Character inside starts the right-hand column.
        const inner = [...run.left, ...run.right].flatMap(el => fdxParagraph(el, "        ", true))
        paragraphs.push(`    <Paragraph>`, `      <DualDialogue>`, ...inner, `      </DualDialogue>`, `    </Paragraph>`)
        continue
      }
      paragraphs.push(...fdxParagraph(run.element, "    ", false))
    }
  }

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
    `</FinalDraft>`,
  ].join("\n")
}

export function exportScreenplayToFDX(project: FullProject): Promise<SaveResult> {
  return saveExport(`${project.title.replace(/[^a-z0-9]/gi, "_").toLowerCase() || "screenplay"}.fdx`, buildScreenplayFdx(project), "application/xml")
}
