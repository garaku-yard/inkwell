import { strToU8, zipSync, type Zippable } from "fflate"
import { jsPDF } from "jspdf"
import { plainInlineText, readInlineRuns, writeInlineRuns } from "@/lib/editor/inline-content"

import type { FullProject, ProjectElement } from "@/services/project"
import { letteringPrefix, pageLettering } from "@/lib/comic/lettering"
import { comicPages, pageScriptHeading } from "@/lib/comic/pages"
import { frontMatterLines, readFrontMatter } from "@/lib/comic/front-matter"
import { printableDescription } from "@/lib/project-description"
import { saveExport, type SaveResult } from "@/lib/export/save-file"

const PDF_WIDTH = 612
const PDF_HEIGHT = 792
const PDF_MARGIN = 72
const PDF_BODY_WIDTH = PDF_WIDTH - PDF_MARGIN * 2
const PDF_BOTTOM = PDF_HEIGHT - PDF_MARGIN

function orderedPages(project: FullProject) {
  return [...(project.scenes ?? [])].sort((a, b) => a.order_index - b.order_index)
}

function orderedElements(elements: ProjectElement[] | undefined) {
  return [...(elements ?? [])].sort((a, b) => a.line_number - b.line_number)
}

function filenameStem(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "comic-script"
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}

const writeUppercaseRuns = (content: string) => writeInlineRuns(readInlineRuns(content).map(run => ({ ...run, text: run.text.toUpperCase() })))
const prefixRuns = (prefix: string, content: string) => writeInlineRuns([{ text: prefix }, ...readInlineRuns(content)])


function buildComicScriptPdf(project: FullProject): jsPDF {
  const doc = new jsPDF({ unit: "pt", format: "letter", orientation: "portrait" })
  let y = PDF_MARGIN
  // The title, cast and recap sheets are unnumbered. Script-sheet numbering
  // starts at one.
  let manuscriptPage = 0
  let inScript = false

  const footer = () => {
    if (manuscriptPage === 0) return
    doc.setFont("courier", "normal")
    doc.setFontSize(9)
    doc.setTextColor(100)
    doc.text(String(manuscriptPage), PDF_WIDTH - PDF_MARGIN, PDF_HEIGHT - 34, { align: "right" })
    doc.setTextColor(0)
  }
  const newSheet = () => {
    footer()
    doc.addPage()
    if (inScript) manuscriptPage += 1
    y = PDF_MARGIN
  }
  const ensure = (height: number) => {
    if (y + height > PDF_BOTTOM) newSheet()
  }
  const paragraph = (
    text: string,
    options: { bold?: boolean; size?: number; indent?: number; align?: "left" | "right" | "center"; uppercase?: boolean; after?: number; number?: number } = {},
  ) => {
    const runs = readInlineRuns(text).map(run => ({ ...run, text: options.uppercase ? run.text.toUpperCase() : run.text }))
    const content = runs.map(run => run.text).join("")
    if (!content.trim()) return
    const size = options.size ?? 11
    const indent = options.indent ?? 0
    const align = options.align ?? "left"
    const width = PDF_BODY_WIDTH - indent * (align === "left" ? 1 : 0)
    doc.setFont("courier", options.bold ? "bold" : "normal")
    doc.setFontSize(size)
    const lines = doc.splitTextToSize(content, width) as string[]
    const lineHeight = size * 1.35
    ensure(lines.length * lineHeight + (options.after ?? 5))
    if (options.number !== undefined) doc.text(String(options.number), PDF_MARGIN - 12, y, { align: "right" })
    const x = align === "center"
      ? PDF_WIDTH / 2
      : align === "right"
        ? PDF_WIDTH - PDF_MARGIN
        : PDF_MARGIN + indent
    let cursor = 0
    const colored = runs.flatMap(run => {
      const start = cursor
      cursor += run.text.length
      return run.color ? [{ start, end: cursor, color: run.color }] : []
    })
    cursor = 0
    for (const row of lines) {
      const rowStart = content.indexOf(row, cursor)
      const start = rowStart < 0 ? cursor : rowStart
      const end = start + row.length
      const left = align === "center" ? x - doc.getTextWidth(row) / 2 : align === "right" ? x - doc.getTextWidth(row) : x
      const boundaries = [start, end, ...colored.flatMap(mark => [Math.max(start, Math.min(end, mark.start)), Math.max(start, Math.min(end, mark.end))])].sort((a, b) => a - b)
      for (let i = 0; i < boundaries.length - 1; i++) {
        const from = boundaries[i]
        const to = boundaries[i + 1]
        if (from === to) continue
        const mark = colored.find(item => item.start <= from && item.end >= to)
        if (mark) {
          const hex = mark.color.slice(1)
          doc.setTextColor(Number.parseInt(hex.slice(0, 2), 16), Number.parseInt(hex.slice(2, 4), 16), Number.parseInt(hex.slice(4, 6), 16))
        } else doc.setTextColor(0)
        doc.text(content.slice(from, to), left + doc.getTextWidth(row.slice(0, from - start)), y)
      }
      cursor = end
      y += lineHeight
    }
    doc.setTextColor(0)
    y += options.after ?? 5
  }

  const matter = readFrontMatter(project.metadata)
  let titleY = 300
  const centered = (text: string, size: number, options: { bold?: boolean; before?: number } = {}) => {
    doc.setFont("courier", options.bold ? "bold" : "normal")
    doc.setFontSize(size)
    const lines = doc.splitTextToSize(text, PDF_BODY_WIDTH) as string[]
    titleY += options.before ?? 0
    doc.text(lines, PDF_WIDTH / 2, titleY, { align: "center" })
    titleY += lines.length * size * 1.35
  }
  centered((project.title || "Untitled Comic").toUpperCase(), 24, { bold: true })
  if (matter.issue) centered(matter.issue, 12)
  centered("COMIC SCRIPT", 12, { before: 26 })
  frontMatterLines(matter.credits).forEach((line, index) => centered(line, 11, { before: index === 0 ? 22 : 0 }))
  if (matter.draft) centered(matter.draft, 11, { before: 18 })
  const description = printableDescription(project.description)
  if (description) centered(description, 10, { before: 26 })
  const contact = frontMatterLines(matter.contact)
  if (contact.length > 0) {
    y = PDF_BOTTOM - contact.length * 11 * 1.35
    // A long title sheet leaves no room at the foot, so contact goes overleaf.
    if (y < titleY) newSheet()
    for (const line of contact) paragraph(line, { after: 0 })
  }
  for (const [heading, text] of [["CAST", matter.cast], ["RECAP", matter.recap]] as const) {
    if (!text) continue
    newSheet()
    paragraph(heading, { bold: true, size: 13, after: 14 })
    for (const line of frontMatterLines(text)) paragraph(line, { after: 8 })
  }

  inScript = true
  const pages = orderedPages(project)
  const numbered = comicPages(pages)
  pages.forEach((page, pageIndex) => {
    newSheet()
    paragraph(pageScriptHeading(numbered[pageIndex]), { bold: true, size: 13, after: 14 })

    let panelNumber = 0
    const elements = orderedElements(page.elements)
    const { numbers } = pageLettering(elements)
    for (const element of elements) {
      const content = element.content ?? ""
      // An undescribed panel still holds the lettering below it.
      if (!plainInlineText(content).trim() && element.element_type !== "panel") continue
      const number = numbers.get(element.id)
      switch (element.element_type) {
        case "panel":
          panelNumber += 1
          paragraph(`PANEL ${panelNumber}`, { bold: true, uppercase: true, after: 2 })
          paragraph(content, { after: 10 })
          break
        case "character":
          paragraph(content, { bold: true, uppercase: true, indent: 72, after: 1 })
          break
        case "balloon":
          paragraph(prefixRuns(letteringPrefix(element), content), { indent: 90, after: 7, number })
          break
        case "caption":
          paragraph(prefixRuns(letteringPrefix(element), content), { after: 8, number })
          break
        case "sfx":
          paragraph(prefixRuns(letteringPrefix(element), content), { bold: true, uppercase: true, after: 8, number })
          break
        case "transition":
          paragraph(content, { bold: true, uppercase: true, align: "right", after: 10 })
          break
        case "artist_note":
        case "letterer_note":
          paragraph(prefixRuns(letteringPrefix(element), content), { after: 8 })
          break
        default:
          paragraph(content)
      }
    }
  })

  if (pages.length === 0) {
    newSheet()
    paragraph("This comic script does not contain any pages yet.")
  }
  footer()
  return doc
}

/** Produces a print-ready comic-script PDF without opening a download dialog. */
export function renderComicScriptPdfBytes(project: FullProject): Uint8Array {
  return new Uint8Array(buildComicScriptPdf(project).output("arraybuffer"))
}

function wordParagraph(
  text: string,
  options: { style?: string; pageBreakBefore?: boolean; keepNext?: boolean; number?: number } = {},
): string {
  const properties = [
    options.style ? `<w:pStyle w:val="${options.style}"/>` : "",
    options.pageBreakBefore ? "<w:pageBreakBefore/>" : "",
    options.keepNext ? "<w:keepNext/>" : "",
  ].join("")
  const runs = readInlineRuns(text).map(run => `<w:r>${run.color ? `<w:rPr><w:color w:val="${run.color.slice(1).toUpperCase()}"/></w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`).join("")
  // The style's hanging indent puts the number in the margin and the tab
  // brings the text back to its usual place.
  const number = options.number === undefined ? "" : `<w:r><w:t>${options.number}</w:t></w:r><w:r><w:tab/></w:r>`
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${number}${runs}</w:p>`
}

function comicDocumentXml(project: FullProject): string {
  const matter = readFrontMatter(project.metadata)
  const paragraphs: string[] = [
    wordParagraph((project.title || "Untitled Comic").toUpperCase(), { style: "Title" }),
    ...(matter.issue ? [wordParagraph(matter.issue, { style: "Subtitle" })] : []),
    wordParagraph("COMIC SCRIPT", { style: "Subtitle" }),
    ...[...frontMatterLines(matter.credits), ...frontMatterLines(matter.draft)].map(line => wordParagraph(line, { style: "Credit" })),
  ]
  const description = printableDescription(project.description)
  if (description) paragraphs.push(wordParagraph(description, { style: "Description" }))
  frontMatterLines(matter.contact).forEach((line, index) => paragraphs.push(wordParagraph(line, { style: index === 0 ? "ContactFirst" : "Contact" })))
  for (const [heading, text] of [["CAST", matter.cast], ["RECAP", matter.recap]] as const) {
    if (!text) continue
    paragraphs.push(wordParagraph(heading, { style: "PageHeading", pageBreakBefore: true, keepNext: true }))
    for (const line of frontMatterLines(text)) paragraphs.push(wordParagraph(line))
  }

  const pages = orderedPages(project)
  const numbered = comicPages(pages)
  pages.forEach((page, pageIndex) => {
    paragraphs.push(wordParagraph(pageScriptHeading(numbered[pageIndex]), {
      style: "PageHeading",
      pageBreakBefore: true,
      keepNext: true,
    }))
    let panelNumber = 0
    const elements = orderedElements(page.elements)
    const { numbers } = pageLettering(elements)
    for (const element of elements) {
      const content = element.content ?? ""
      const empty = !plainInlineText(content).trim()
      // An undescribed panel still holds the lettering below it.
      if (empty && element.element_type !== "panel") continue
      const number = numbers.get(element.id)
      switch (element.element_type) {
        case "panel":
          panelNumber += 1
          paragraphs.push(wordParagraph(`PANEL ${panelNumber}`, { style: "PanelHeading", keepNext: true }))
          if (!empty) paragraphs.push(wordParagraph(content, { style: "PanelDescription" }))
          break
        case "character":
          paragraphs.push(wordParagraph(writeUppercaseRuns(content), { style: "Character", keepNext: true }))
          break
        case "balloon":
          paragraphs.push(wordParagraph(prefixRuns(letteringPrefix(element), content), { style: "Dialogue", number }))
          break
        case "caption":
          paragraphs.push(wordParagraph(prefixRuns(letteringPrefix(element), content), { style: "Caption", number }))
          break
        case "sfx":
          paragraphs.push(wordParagraph(prefixRuns(letteringPrefix(element), writeUppercaseRuns(content)), { style: "Sfx", number }))
          break
        case "transition":
          paragraphs.push(wordParagraph(writeUppercaseRuns(content), { style: "Transition" }))
          break
        case "artist_note":
        case "letterer_note":
          paragraphs.push(wordParagraph(prefixRuns(letteringPrefix(element), content), { style: "Note" }))
          break
        default:
          paragraphs.push(wordParagraph(content))
      }
    }
  })
  if (pages.length === 0) paragraphs.push(wordParagraph("This comic script does not contain any pages yet.", { pageBreakBefore: true }))

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
}

const WORD_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="4200" w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr><w:rPr><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Description"><w:name w:val="Description"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="480"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Credit"><w:name w:val="Credit"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Contact"><w:name w:val="Contact"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="ContactFirst"><w:name w:val="Contact First"/><w:basedOn w:val="Contact"/><w:pPr><w:spacing w:before="960" w:after="0"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:rPr><w:i/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="PageHeading"><w:name w:val="Page Heading"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="PanelHeading"><w:name w:val="Panel Heading"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="180" w:after="40"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="PanelDescription"><w:name w:val="Panel Description"/><w:basedOn w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Character"><w:name w:val="Character"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="1440"/><w:spacing w:before="120" w:after="20"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Dialogue"><w:name w:val="Dialogue"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="1800"/></w:tabs><w:ind w:left="1800" w:right="900" w:hanging="2280"/></w:pPr></w:style>
  <w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="Caption"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="0"/></w:tabs><w:ind w:left="0" w:hanging="480"/></w:pPr><w:rPr><w:i/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Sfx"><w:name w:val="SFX"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="left" w:pos="0"/></w:tabs><w:ind w:left="0" w:hanging="480"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Transition"><w:name w:val="Transition"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/></w:pPr><w:rPr><w:b/></w:rPr></w:style>
</w:styles>`

/** Produces a minimal standards-based Word document for artist/letterer handoff. */
export function renderComicScriptDocxBytes(project: FullProject): Uint8Array {
  const archive: Zippable = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/document.xml": strToU8(comicDocumentXml(project)),
    "word/styles.xml": strToU8(WORD_STYLES),
    "word/_rels/document.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
  }
  return zipSync(archive, { level: 6 })
}

export function exportComicScriptToPDF(project: FullProject): Promise<SaveResult> {
  return saveExport(`${filenameStem(project.title)}.pdf`, renderComicScriptPdfBytes(project), "application/pdf")
}

export function exportComicScriptToDOCX(project: FullProject): Promise<SaveResult> {
  return saveExport(
    `${filenameStem(project.title)}.docx`,
    renderComicScriptDocxBytes(project),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  )
}
