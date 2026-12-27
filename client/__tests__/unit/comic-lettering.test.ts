import { strFromU8, unzipSync } from "fflate"
import { describe, expect, it, vi } from "vitest"

import { createComicKeymap } from "@/components/editor/comic/keymap"
import {
  continuedLettering,
  letteringPrefix,
  letteringTypeOf,
  nextLetteringType,
  pageLettering,
  withLetteringType,
} from "@/lib/comic/lettering"
import { renderComicScriptDocxBytes } from "@/lib/export/comic-script"
import { projectToComicText } from "@/lib/export/text-export"
import type { FullProject, ProjectElement } from "@/services/project"

let line = 0
function element(element_type: string, content: string, lettering?: string): ProjectElement {
  const id = `el-${line}`
  return {
    id, element_type, content, project_id: "p", scene_id: "s", line_number: line++,
    formatting: lettering ? { lettering } : {}, created_at: "", updated_at: "",
  }
}

const page = (elements: ProjectElement[], order: number) => ({
  id: `page-${order}`, project_id: "p", scene_heading: "", content: "", order_index: order,
  elements, created_at: "", updated_at: "",
})

describe("pageLettering", () => {
  it("numbers balloons, captions and SFX in order and skips everything else", () => {
    const els = [element("caption", "Mars"), element("panel", "A ship."), element("character", "Mara"), element("balloon", "Hi."), element("balloon", " "), element("sfx", "Boom"), element("transition", "Cut to")]
    expect([...pageLettering(els).numbers]).toEqual([[els[0].id, 1], [els[3].id, 2], [els[5].id, 3]])
  })

  it("counts balloon and caption words per panel, not SFX or description", () => {
    const els = [element("panel", "A long description here"), element("balloon", "one two"), element("caption", "three"), element("sfx", "Boom"), element("panel", "Next"), element("balloon", "four")]
    const { words, panelWords } = pageLettering(els)
    expect(words.get(els[1].id)).toBe(2)
    expect(words.has(els[3].id)).toBe(false)
    expect([...panelWords]).toEqual([[els[0].id, 3], [els[4].id, 1]])
  })
})

describe("lettering types", () => {
  it("stores nothing for the ordinary type and keeps other attributes", () => {
    expect(withLetteringType({ note: "x" }, "whisper")).toEqual({ note: "x", lettering: "whisper" })
    expect(withLetteringType({ note: "x", lettering: "whisper" }, "")).toEqual({ note: "x" })
  })

  it("cycles and wraps, and leaves other elements alone", () => {
    expect(nextLetteringType(element("balloon", ""))?.id).toBe("whisper")
    expect(nextLetteringType(element("balloon", "", "electronic"))?.id).toBe("")
    expect(nextLetteringType(element("panel", ""))).toBeUndefined()
  })

  it("keeps a type it doesn't know, in the editor and the script", () => {
    const el = element("balloon", "x", "telepathy")
    expect(letteringTypeOf(el)?.label).toBe("telepathy")
    expect(letteringPrefix(el)).toBe("(TELEPATHY) ")
  })

  it("carries a caption's voice to the next caption, but not a locator", () => {
    expect(continuedLettering(element("caption", "", "monologue"), "caption")).toEqual({ lettering: "monologue" })
    expect(continuedLettering(element("caption", "", "locator"), "caption")).toBeUndefined()
    expect(continuedLettering(element("balloon", "", "whisper"), "character")).toBeUndefined()
  })

  it("changes type from the keyboard", () => {
    const cycleLetteringType = vi.fn()
    const keymap = createComicKeymap({ pages: [], insertElementAfter: vi.fn(), deleteEmptyElement: vi.fn(), cycleLetteringType })
    const preventDefault = vi.fn()
    keymap["shift+mod+l"]({ preventDefault } as never, { pageId: "s", elementId: "b", elementType: "balloon", elementIndex: 0 })
    expect(cycleLetteringType).toHaveBeenCalledWith("b")
    expect(preventDefault).toHaveBeenCalled()
  })
})

describe("lettering in exports", () => {
  const project = {
    id: "p", title: "Red Sky", category: "comic_script",
    scenes: [
      page([element("panel", "A ship."), element("character", "Mara"), element("balloon", "We're here.", "whisper"), element("caption", "Mars", "locator"), element("sfx", "Boom")], 0),
      page([element("caption", "Later.")], 1),
    ],
  } as unknown as FullProject

  it("labels and numbers the plain text, restarting on each page", () => {
    const text = projectToComicText(project)
    for (const expected of ["PAGE 1", "PANEL 1\nA ship.", "MARA\n1. (WHISPER) We're here.", "2. CAPTION (LOCATOR): Mars", "3. SFX: Boom", "PAGE 2", "1. CAPTION: Later."]) {
      expect(text).toContain(expected)
    }
  })

  it("labels and numbers the Word script", () => {
    const xml = strFromU8(unzipSync(renderComicScriptDocxBytes(project))["word/document.xml"])
    expect(xml).toMatch(/<w:t>1<\/w:t><\/w:r><w:r><w:tab\/><\/w:r><w:r><w:t[^>]*>\(WHISPER\) We&apos;re here\./)
    expect(xml).toMatch(/<w:t>2<\/w:t>.*CAPTION \(LOCATOR\): Mars/)
  })
})
