import { readFileSync, writeFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { buildScreenplayFdx } from "@/lib/export/screenplay-fdx"
import { renderScreenplayPdfBytes } from "@/lib/export/screenplay-pdf"
import { parseFdx } from "@/lib/import/screenplay-fdx"
import { editorHtmlToInline, readInlineRuns, writeInlineRuns } from "@/lib/editor/inline-content"
import type { FullProject, ProjectElement } from "@/services/project"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"

function fixture(): FullProject {
  const element = (type: string, content: string, line: number): ProjectElement => ({
    id: `e${line}`, project_id: "p", scene_id: "s", element_type: type, content, line_number: line,
    formatting: {}, created_at: "", updated_at: "",
  })
  return {
    id: "p", title: "The Crossing", description: "", owner_id: "u", category: "screenplay",
    status: "draft", is_starred: false, created_at: "", updated_at: "",
    scenes: [{ id: "s", project_id: "p", scene_heading: "INT. STATION - NIGHT", content: "", order_index: 0,
      created_at: "", updated_at: "", elements: [
        element("ACTION", "A <strong>train</strong> arrives &amp; stops.", 0),
        element("CHARACTER", "MARA", 1),
        element("DIALOG", "We have to cross before morning. ".repeat(120), 2),
      ] }],
  }
}

/** A scene with the given [type, content] elements, in order. */
function sceneOf(items: Array<[string, string]>): FullProject {
  const project = fixture()
  project.scenes![0].elements = items.map(([type, content], line) => ({
    id: `x${line}`, project_id: "p", scene_id: "s", element_type: type, content, line_number: line,
    formatting: {}, created_at: "", updated_at: "",
  }))
  return project
}

/** Each text-show operator's baseline y, keyed by its text, from an uncompressed jsPDF. */
function textRows(pdf: Uint8Array): Map<string, number[]> {
  const source = new TextDecoder("latin1").decode(pdf)
  const rows = new Map<string, number[]>()
  for (const match of source.matchAll(/[\d.]+ ([\d.]+) Td\s*\(((?:\\.|[^\\)])*)\) Tj/g)) {
    const text = match[2].replace(/\\(.)/g, "$1")
    rows.set(text, [...(rows.get(text) ?? []), Number(match[1])])
  }
  return rows
}

const DUAL_SCENE: Array<[string, string]> = [
  ["ACTION", "They both stand."],
  ["CHARACTER", "MARA"],
  ["DIALOG", "We leave tonight."],
  ["DUAL_DIALOG", "JON"],
  ["PARENTHETICAL", "overlapping"],
  ["DIALOG", "We stay."],
  ["ACTION", "Silence."],
]

describe("screenplay submission exports", () => {
  it("keeps typed paragraphs and inline emphasis through FDX import", () => {
    const fdx = buildScreenplayFdx(fixture())
    if (process.env.INKWELL_FDX_QA_PATH) writeFileSync(process.env.INKWELL_FDX_QA_PATH, fdx)
    expect(fdx).toContain('<Text Style="Bold">train</Text>')
    const parsed = parseFdx(fdx)
    expect(parsed.warnings).toEqual([])
    expect(parsed.unsupportedStyles).toEqual([])
    expect(parsed.scenes[0].elements[0]).toEqual({ type: "ACTION", content: "A <strong>train</strong> arrives &amp; stops." })
    expect(parsed.scenes[0].elements[1].type).toBe("CHARACTER")
    expect(parsed.scenes[0].elements[2].type).toBe("DIALOG")
  })

  it("keeps selected-text color through FDX export and import", () => {
    const project = fixture()
    project.scenes![0].elements![0].content = writeInlineRuns([{ text: "A " }, { text: "red", color: "#b42318" }, { text: " train." }])
    const fdx = buildScreenplayFdx(project)
    expect(fdx).toContain('<Text Color="#B4B423231818">red</Text>')
    const imported = parseFdx(fdx).scenes[0].elements[0].content
    expect(readInlineRuns(editorHtmlToInline(imported))).toEqual([{ text: "A " }, { text: "red", color: "#b42318" }, { text: " train." }])
  })

  it("leaves Final Draft's black ink uncoloured on import", () => {
    const fdx = buildScreenplayFdx(fixture()).replace('<Text Style="Bold">train</Text>', '<Text Style="Bold" Color="#000000000000">train</Text>')
    expect(parseFdx(fdx).scenes[0].elements[0].content).toBe("A <strong>train</strong> arrives &amp; stops.")
  })

  it("prints selected-text color in the screenplay PDF, wrapped dialogue included", () => {
    const project = fixture()
    const elements = project.scenes![0].elements!
    elements[0].content = writeInlineRuns([{ text: "A " }, { text: "red", color: "#b42318" }, { text: " train." }])
    elements[2].content = writeInlineRuns([{ text: "Cross now. ".repeat(30) }, { text: "Before morning.", color: "#2f6690" }])
    const pdf = new TextDecoder("latin1").decode(renderScreenplayPdfBytes(project))
    // jsPDF writes fill colours as "r g b rg" in 0–1 units.
    expect(pdf).toMatch(/0\.706 0\.137 0\.094 rg[\s\S]{0,200}\(red\)/)
    expect(pdf).toMatch(/0\.184 0\.4 0\.565 rg[\s\S]{0,200}\(Before morning\.\)/)
  })

  it("keeps words from an unfamiliar FDX paragraph and reports the type", () => {
    const fdx = buildScreenplayFdx(fixture()).replace('Type="Action"', 'Type="Singing"').replace('Style="Bold"', 'Style="Bold+AllCaps"')
    const parsed = parseFdx(fdx)
    expect(parsed.warnings).toEqual(["Singing"])
    expect(parsed.unsupportedStyles).toEqual(["AllCaps"])
    expect(parsed.scenes[0].elements[0].type).toBe("ACTION")
    expect(parsed.scenes[0].elements[0].content).toContain("train")
  })

  it("round-trips act break types within Inkwell FDX", () => {
    const data = fixture()
    data.scenes![0].elements!.push({ ...data.scenes![0].elements![0], id: "act", element_type: "END_ACT", content: "End of act", line_number: 3 })
    const parsed = parseFdx(buildScreenplayFdx(data))
    expect(parsed.scenes[0].elements.at(-1)?.type).toBe("END_ACT")
  })

  it("imports a screenplay file produced by an external FDX tool", () => {
    if (!process.env.INKWELL_EXTERNAL_FDX_PATH) return
    const parsed = parseFdx(readFileSync(process.env.INKWELL_EXTERNAL_FDX_PATH, "utf8"))
    expect(parsed.scenes.length).toBeGreaterThan(0)
    expect(parsed.scenes.flatMap(scene => scene.elements).some(item => item.type === "CHARACTER")).toBe(true)
    expect(parsed.scenes.flatMap(scene => scene.elements).some(item => item.type === "DIALOG")).toBe(true)
  })

  it("renders a long anonymous screenplay without author details", () => {
    const pdf = renderScreenplayPdfBytes({ ...fixture(), metadata: { titlePage: { authors: "Private Name", contact: "private@example.test" } } }, { anonymous: true })
    if (process.env.INKWELL_SCREENPLAY_QA_PDF) writeFileSync(process.env.INKWELL_SCREENPLAY_QA_PDF, pdf)
    expect(new TextDecoder().decode(pdf.slice(0, 4))).toBe("%PDF")
  })

  it("writes dual dialogue as Final Draft's DualDialogue and reads it back", () => {
    const fdx = buildScreenplayFdx(sceneOf(DUAL_SCENE))
    expect(fdx).toMatch(/<Paragraph>\s*<DualDialogue>[\s\S]*MARA[\s\S]*JON[\s\S]*<\/DualDialogue>\s*<\/Paragraph>/)
    expect(fdx).not.toContain('InkwellType="DUAL_DIALOG"')
    const parsed = parseFdx(fdx)
    expect(parsed.warnings).toEqual([])
    expect(parsed.scenes[0].elements.map(item => item.type)).toEqual(DUAL_SCENE.map(([type]) => type))
  })

  it("imports Final Draft dual dialogue without repeating its words as action", () => {
    const fdx = `<?xml version="1.0"?><FinalDraft DocumentType="Script" Version="5"><Content>
      <Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph>
      <Paragraph><DualDialogue>
        <Paragraph Type="Character"><Text>MARA</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Left.</Text></Paragraph>
        <Paragraph Type="Character"><Text>JON</Text></Paragraph>
        <Paragraph Type="Dialogue"><Text>Right.</Text></Paragraph>
      </DualDialogue></Paragraph>
    </Content></FinalDraft>`
    const parsed = parseFdx(fdx)
    expect(parsed.scenes[0].elements).toEqual([
      { type: "CHARACTER", content: "MARA" },
      { type: "DIALOG", content: "Left." },
      { type: "DUAL_DIALOG", content: "JON" },
      { type: "DIALOG", content: "Right." },
    ])
  })

  it("keeps lyrics, sequences and unknown types through FDX instead of dropping them", () => {
    const fdx = buildScreenplayFdx(sceneOf([
      ["CHARACTER", "MARA"], ["LYRICS", "Row, row, row"], ["SEQUENCE", "MONTAGE - PACKING"],
      ["TEXT", "Plain text"], ["NOTE", "private note"], ["MYSTERY", "Still here"],
    ]))
    expect(fdx).toContain('<Paragraph Type="Dialogue" InkwellType="LYRICS">')
    expect(fdx).toContain('<Paragraph Type="Action" InkwellType="SEQUENCE">')
    expect(fdx).toContain("Still here")
    expect(fdx).not.toContain("private note")
    const parsed = parseFdx(fdx)
    expect(parsed.scenes[0].elements.map(item => item.type)).toEqual(["CHARACTER", "LYRICS", "SEQUENCE", "TEXT", "ACTION"])
  })

  it("prints the two speeches of a dual pair side by side", () => {
    const rows = textRows(renderScreenplayPdfBytes(sceneOf(DUAL_SCENE)))
    expect(rows.get("MARA")).toHaveLength(1)
    expect(rows.get("JON")).toEqual(rows.get("MARA"))
    expect(rows.get("We leave tonight.")).toEqual(rows.get("(overlapping)"))
    expect(rows.get("We stay.")![0]).toBeLessThan(rows.get("MARA")![0])
  })

  it("prints an automatic (CONT'D) when the same speaker continues after action", () => {
    const rows = textRows(renderScreenplayPdfBytes(sceneOf([
      ["CHARACTER", "MARA"], ["DIALOG", "Wait."], ["ACTION", "She turns."],
      ["CHARACTER", "MARA"], ["DIALOG", "Go."],
    ])))
    expect(rows.get("MARA")).toHaveLength(1)
    expect(rows.get("MARA (CONT'D)")).toHaveLength(1)
  })

  it("prints lyrics, sequences and unknown types instead of dropping them", () => {
    const rows = textRows(renderScreenplayPdfBytes(sceneOf([
      ["CHARACTER", "MARA"], ["LYRICS", "Row, row, row"], ["SEQUENCE", "MONTAGE - PACKING"],
      ["NOTE", "private note"], ["MYSTERY", "Still here"],
    ])))
    expect(rows.has("Row, row, row")).toBe(true)
    expect(rows.has("MONTAGE - PACKING")).toBe(true)
    expect(rows.has("Still here")).toBe(true)
    expect(rows.has("private note")).toBe(false)
  })

  const TITLE_PAGE = {
    credit: "Screenplay by", authors: "Ada Brook\nBo Lind", source: "Based on the novel by Cy Hale",
    draftDate: "Second draft, 8 December 2026", contact: "Ada Brook\nada@example.test", notes: "Registered",
  }

  it("prints the saved title page before page one", () => {
    const rows = textRows(renderScreenplayPdfBytes({ ...fixture(), metadata: { titlePage: TITLE_PAGE } }))
    for (const text of ["THE CROSSING", "Screenplay by", "Ada Brook", "Bo Lind", "Based on the novel by Cy Hale", "ada@example.test", "Second draft, 8 December 2026", "Registered"]) {
      expect(rows.has(text), text).toBe(true)
    }
    // Title above credit above authors; contact and draft at the foot.
    expect(rows.get("THE CROSSING")![0]).toBeGreaterThan(rows.get("Screenplay by")![0])
    expect(rows.get("Screenplay by")![0]).toBeGreaterThan(rows.get("Bo Lind")![0])
    expect(rows.get("ada@example.test")![0]).toBe(rows.get("Registered")![0])
  })

  it("leaves authors, credit, contact and notes off an anonymous copy", () => {
    const rows = textRows(renderScreenplayPdfBytes({ ...fixture(), metadata: { titlePage: TITLE_PAGE } }, { anonymous: true }))
    for (const text of ["Screenplay by", "Ada Brook", "Bo Lind", "ada@example.test", "Registered"]) {
      expect(rows.has(text), text).toBe(false)
    }
    expect(rows.has("THE CROSSING")).toBe(true)
    expect(rows.has("Second draft, 8 December 2026")).toBe(true)
  })

  it("round-trips the title page through FDX", () => {
    const fdx = buildScreenplayFdx({ ...fixture(), metadata: { titlePage: TITLE_PAGE } })
    expect(fdx).toContain('<Paragraph Alignment="Left" InkwellField="contact">')
    const parsed = parseFdx(fdx)
    expect(parsed.title).toBe("The Crossing")
    expect(parsed.titlePage).toEqual(TITLE_PAGE)
  })

  it("reads only the title from another tool's title page", () => {
    const fdx = `<?xml version="1.0"?><FinalDraft DocumentType="Script" Version="5"><Content>
      <Paragraph Type="Scene Heading"><Text>INT. ROOM - DAY</Text></Paragraph></Content>
      <TitlePage><Content><Paragraph Alignment="Center"><Text>Elsewhere</Text></Paragraph>
      <Paragraph Alignment="Center"><Text>Written by</Text></Paragraph></Content></TitlePage></FinalDraft>`
    const parsed = parseFdx(fdx)
    expect(parsed.title).toBe("Elsewhere")
    expect(parsed.titlePage).toEqual({})
  })

  /** Three scenes; the first two locked as 1 and 2, the third added later. */
  function numbered(show: boolean): FullProject {
    const project = fixture()
    const base = project.scenes![0]
    project.metadata = show ? { screenplay: { sceneNumbers: true } } : {}
    project.scenes = [
      { ...base, id: "a", scene_heading: "INT. STATION - NIGHT", order_index: 0, content: writeDocumentMetadata("", { sceneNumber: "1" }), elements: [] },
      { ...base, id: "b", scene_heading: "EXT. PLATFORM - NIGHT", order_index: 1, content: "", elements: [] },
      { ...base, id: "c", scene_heading: "INT. TRAIN - NIGHT", order_index: 2, content: writeDocumentMetadata("", { sceneNumber: "2" }), elements: [] },
    ]
    return project
  }

  it("prints scene numbers in both margins when they are on", () => {
    const rows = textRows(renderScreenplayPdfBytes(numbered(true)))
    expect(rows.get("1")).toHaveLength(2)
    expect(rows.get("1A")).toHaveLength(2)
    expect(rows.get("2")).toHaveLength(2)
    // Both copies sit level with their heading.
    expect(new Set(rows.get("1A"))).toEqual(new Set(rows.get("EXT. PLATFORM - NIGHT")))
  })

  it("prints no scene numbers when they are off", () => {
    const rows = textRows(renderScreenplayPdfBytes(numbered(false)))
    expect(rows.has("1A")).toBe(false)
  })

  it("writes Final Draft scene numbers and reads them back", () => {
    const fdx = buildScreenplayFdx(numbered(true))
    expect(fdx).toContain('<Paragraph Number="1A" Type="Scene Heading">')
    expect(parseFdx(fdx).scenes.map(scene => scene.number)).toEqual(["1", "1A", "2"])
    expect(buildScreenplayFdx(numbered(false))).not.toMatch(/<Paragraph Number=/)
  })
})

