import { describe, expect, it } from "vitest"
import { lockedSceneNumber, readScreenplaySettings, sceneNumbers, withScreenplaySettings } from "@/lib/screenplay/scene-numbers"
import { writeDocumentMetadata } from "@/lib/editor/document-metadata"

/** Scenes in order, each with an optional locked number. */
const number = (locked: Array<string | undefined>) =>
  [...sceneNumbers(locked.map((value, index) => ({ id: `s${index}`, value })), scene => scene.value).values()]

describe("sceneNumbers", () => {
  it("numbers unlocked scenes in order", () => {
    expect(number([undefined, undefined, undefined])).toEqual(["1", "2", "3"])
  })

  it("keeps locked numbers and letters scenes added between them", () => {
    expect(number(["1", undefined, undefined, "2", "3"])).toEqual(["1", "1A", "1B", "2", "3"])
  })

  it("continues from a lettered locked scene and skips numbers already taken", () => {
    expect(number(["12", "12A", undefined, "13"])).toEqual(["12", "12A", "12B", "13"])
    expect(number(["12", undefined, "12A"])).toEqual(["12", "12B", "12A"])
  })

  it("prefixes scenes added before the first locked scene in script order", () => {
    expect(number([undefined, undefined, "1", "2"])).toEqual(["A1", "B1", "1", "2"])
  })

  it("keeps a deleted scene's number retired", () => {
    // Scene 2 was deleted after locking; its number is not reused.
    expect(number(["1", "3", undefined])).toEqual(["1", "3", "3A"])
  })
})

describe("scene number storage", () => {
  it("reads a locked number from scene metadata", () => {
    expect(lockedSceneNumber(writeDocumentMetadata("", { sceneNumber: " 12a " }))).toBe("12A")
    expect(lockedSceneNumber("")).toBeUndefined()
    expect(lockedSceneNumber(writeDocumentMetadata("", { sceneNumber: undefined }))).toBeUndefined()
  })

  it("stores the on/off setting beside other project metadata", () => {
    const metadata = withScreenplaySettings({ titlePage: { authors: "Ada" } }, { sceneNumbers: true })
    expect(metadata).toEqual({ titlePage: { authors: "Ada" }, screenplay: { sceneNumbers: true } })
    expect(readScreenplaySettings(metadata)).toEqual({ sceneNumbers: true })
    expect(readScreenplaySettings({ screenplay: "nonsense" })).toEqual({})
  })
})
