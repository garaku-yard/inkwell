import { describe, expect, it } from "vitest"
import { parseProjectMetadata, readTitlePage, withTitlePage } from "@/lib/project-metadata"

describe("project metadata", () => {
  it("reads malformed or non-object metadata as empty", () => {
    for (const json of [undefined, "", "not json", "[]", "null", '"text"']) {
      expect(parseProjectMetadata(json)).toEqual({})
    }
  })

  it("trims title page fields and drops empty and unknown ones", () => {
    const stored = '{"titlePage":{"credit":"  Screenplay by ","authors":"Ada\\nBo","notes":"   ","colour":"red"}}'
    expect(readTitlePage(parseProjectMetadata(stored)))
      .toEqual({ credit: "Screenplay by", authors: "Ada\nBo" })
    expect(readTitlePage(undefined)).toEqual({})
  })

  it("replaces the title page and keeps every other key", () => {
    const next = withTitlePage({ titlePage: { authors: "Old" }, comicCast: ["A"] }, { authors: "New", source: "" })
    expect(next).toEqual({ titlePage: { authors: "New" }, comicCast: ["A"] })
  })
})
