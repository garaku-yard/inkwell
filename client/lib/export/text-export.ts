import type { FullProject, ProjectElement } from "@/services/project"
import { inlineToMarkdown, plainInlineText } from "@/lib/editor/inline-content"
import { parseStatInstance, statInstanceToText } from "@/lib/ttrpg/stat-schemas"
import { parseTtrpgBlock, ttrpgBlockToText } from "@/lib/ttrpg/blocks"
import { parseRuleBox } from "@/lib/ttrpg/rule-box"
import { novelBlockText, novelNumbering, novelReferenceLabel, parseNovelBlock } from "@/lib/editor/novel-blocks"
import { parseTriggerBlock } from "@/lib/interactive-fiction/runtime"
import { comicPages, pageScriptHeading } from "@/lib/comic/pages"
import { frontMatterLines, readFrontMatter } from "@/lib/comic/front-matter"
import { letteringPrefix, pageLettering } from "@/lib/comic/lettering"
import { saveExport, type SaveResult } from "@/lib/export/save-file"

function elementText(project: FullProject, el: ProjectElement): string {
  if (el.element_type === "trigger") {
    try {
      const trigger = parseTriggerBlock(el.content)
      return [
        `TRIGGER ${trigger.event} — ${trigger.label}${trigger.once ? " (once)" : " (repeatable)"}`,
        trigger.note,
        ...trigger.actions.map((action, index) => `${index + 1}. ${action.kind}: ${plainInlineText(action.content)}`),
      ].filter(Boolean).join("\n")
    } catch {
      return "TRIGGER — invalid structured data"
    }
  }
  const novel = parseNovelBlock(el)
  if (novel) {
    const numbers = novelNumbering(project)
    const label = novel.kind === "figure" ? numbers.figureLabels.get(el.id)
      : novel.kind === "step" ? numbers.stepLabels.get(el.id)
      : novel.kind === "cross_reference" ? novelReferenceLabel(novel, numbers) : undefined
    return novelBlockText(novel, label, numbers)
  }
  if (el.element_type === "rule_box") {
    const rule = parseRuleBox(el.content)
    return [rule.name, rule.content].filter(Boolean).join("\n")
  }
  if (el.element_type === "ttrpg_stat") {
    const instance = parseStatInstance(el.content)
    if (instance) return statInstanceToText(instance, project.ttrpg_stat_schemas?.find((schema) => schema.id === instance.schemaId))
  }
  const block = parseTtrpgBlock(el.element_type, el.content)
  if (block) {
    const target = block.kind === "cross_reference" && (!block.targetProjectId || block.targetProjectId === project.id)
      ? project.scenes?.flatMap((scene) => scene.elements ?? []).find((item) => item.id === block.targetId)
      : undefined
    const targetStat = target?.element_type === "ttrpg_stat" ? parseStatInstance(target.content) : null
    const targetBlock = target ? parseTtrpgBlock(target.element_type, target.content) : null
    const targetName = targetStat?.name || (targetBlock ? ttrpgBlockToText(targetBlock).split("\n")[0] : target?.content.slice(0, 60))
    return ttrpgBlockToText(block, targetName)
  }
  return plainInlineText(el.content)
}

function markdownElementText(project: FullProject, el: ProjectElement): string {
  if (el.element_type === "trigger") return elementText(project, el)
  if (parseNovelBlock(el)) return elementText(project, el)
  if (el.element_type === "rule_box") {
    const rule = parseRuleBox(el.content)
    return [rule.name ? `**${rule.name}**` : "", inlineToMarkdown(rule.content)].filter(Boolean).join("\n\n")
  }
  return el.element_type.startsWith("ttrpg_") ? elementText(project, el) : inlineToMarkdown(el.content)
}

/** Saves a string as a file (Save dialog on desktop, download on web). */
function download(filename: string, content: string, mime = "text/plain"): Promise<SaveResult> {
  return saveExport(filename, content, mime)
}

function slug(title: string) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project"
}

/** Serialises any project to a plain-text document. */
export function exportProjectToText(project: FullProject): Promise<SaveResult> {
  if (project.category === "poetry") {
    return download(`${slug(project.title)}.txt`, projectToVerseText(project))
  }
  if (project.category === "comic_script") {
    return download(`${slug(project.title)}.txt`, projectToComicText(project))
  }
  const lines: string[] = [project.title, "=".repeat(project.title.length), ""]

  for (const scene of project.scenes ?? []) {
    if (scene.scene_heading) {
      lines.push(scene.scene_heading)
      lines.push("-".repeat(scene.scene_heading.length))
    }
    for (const el of scene.elements ?? []) {
      const content = elementText(project, el)
      if (!content.trim()) continue
      lines.push(content)
      lines.push("")
    }
    lines.push("")
  }

  return download(`${slug(project.title)}.txt`, lines.join("\n"))
}

/** A comic script as plain text, with the page, panel and lettering labels the
 *  PDF and Word exports carry. */
export function projectToComicText(project: FullProject): string {
  const lines: string[] = [project.title, "=".repeat(project.title.length), ""]
  const matter = readFrontMatter(project.metadata)
  const opening = [matter.issue, matter.credits, matter.draft, matter.contact].flatMap(frontMatterLines)
  if (opening.length > 0) lines.push(...opening, "")
  for (const [heading, text] of [["CAST", matter.cast], ["RECAP", matter.recap]] as const) {
    if (text) lines.push(heading, "-".repeat(heading.length), "", ...frontMatterLines(text), "")
  }
  const pages = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)
  const numbered = comicPages(pages)
  pages.forEach((page, index) => {
    const heading = pageScriptHeading(numbered[index])
    lines.push(heading, "-".repeat(heading.length), "")
    const elements = [...(page.elements ?? [])].sort((a, b) => a.line_number - b.line_number)
    const { numbers } = pageLettering(elements)
    let panel = 0
    for (const el of elements) {
      const text = plainInlineText(el.content)
      if (el.element_type === "panel") {
        // An undescribed panel still holds the lettering below it.
        lines.push(`PANEL ${++panel}`, ...(text.trim() ? [text] : []), "")
        continue
      }
      if (!text.trim()) continue
      if (el.element_type === "character") lines.push(text.toUpperCase())
      else {
        const number = numbers.get(el.id)
        lines.push(`${number === undefined ? "" : `${number}. `}${letteringPrefix(el)}${text}`, "")
      }
    }
    lines.push("")
  })
  return lines.join("\n")
}

/** A readable poem text file with explicit boundaries only for collections. */
export function projectToVerseText(project: FullProject): string {
  const scenes = [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)
  return scenes.map((scene) => {
    const lines = [...(scene.elements ?? [])].sort((a, b) => a.line_number - b.line_number).map((el) =>
      el.element_type === "stanza_break" ? "" : plainInlineText(el.content),
    )
    return `${scenes.length > 1 ? `:::inkwell-poem ${JSON.stringify(scene.scene_heading)}\n` : ""}${lines.join("\n")}`
  }).join("\n\n")
}

/** Exports a prose project as a Markdown document. */
export function exportProjectToMarkdown(project: FullProject): Promise<SaveResult> {
  return download(`${slug(project.title)}.md`, projectToMarkdown(project), "text/markdown")
}

/** Shared serializer for file export and MCP text results. */
export function projectToMarkdown(project: FullProject, sectionId?: string): string {
  const lines: string[] = sectionId ? [] : [`# ${project.title}`, ""]

  for (const scene of project.scenes ?? []) {
    if (sectionId && scene.id !== sectionId) continue
    if (scene.scene_heading) lines.push(`## ${scene.scene_heading}`, "")
    for (const el of scene.elements ?? []) {
      if (!elementText(project, el).trim()) continue
      const content = markdownElementText(project, el)
      if (el.element_type === "h2" || el.element_type === "chapter_heading") {
        lines.push(`### ${content}`, "")
      } else if (el.element_type === "heading_2") {
        lines.push(`#### ${content}`, "")
      } else if (el.element_type === "heading_3") {
        lines.push(`##### ${content}`, "")
      } else if (el.element_type === "scene_break") {
        lines.push("---", "")
      } else {
        lines.push(content, "")
      }
    }
  }

  return lines.join("\n")
}

/** Triggers the browser print dialog — works as a basic PDF for any format. */
export function exportProjectViaPrint() {
  window.print()
}
