import { describe, expect, it } from "vitest"
import { continuedCueIds, cueTypeAt, groupSpeeches, hasContinued, parseCue } from "@/lib/screenplay/speech"

const el = (id: string, element_type: string, content = "") => ({ id, element_type, content })

describe("parseCue", () => {
  it("separates the speaker from every extension", () => {
    expect(parseCue("  mara  (v.o.) (cont'd) ")).toEqual({ name: "MARA", extensions: ["V.O.", "CONT'D"] })
    expect(parseCue("DR. JONES")).toEqual({ name: "DR. JONES", extensions: [] })
  })

  it("recognises a typed continued however it is spelled", () => {
    for (const text of ["A (CONT'D)", "A (cont’d)", "A (CONTD)", "A (CONTINUED)"]) {
      expect(hasContinued(parseCue(text))).toBe(true)
    }
    expect(hasContinued(parseCue("A (V.O.)"))).toBe(false)
  })
})

describe("groupSpeeches", () => {
  it("pairs a speech with the second-speaker cue right after it", () => {
    const elements = [
      el("a", "ACTION"),
      el("c1", "CHARACTER"), el("p1", "PARENTHETICAL"), el("d1", "DIALOG"),
      el("c2", "DUAL_DIALOG"), el("d2", "DIALOG"), el("l2", "LYRICS"),
      el("b", "ACTION"),
    ]
    const runs = groupSpeeches(elements)
    expect(runs.map(run => run.kind)).toEqual(["element", "dual", "element"])
    const dual = runs[1]
    if (dual.kind !== "dual") throw new Error("expected a dual run")
    expect(dual.left.map(e => e.id)).toEqual(["c1", "p1", "d1"])
    expect(dual.right.map(e => e.id)).toEqual(["c2", "d2", "l2"])
  })

  it("lays out a second-speaker cue with nothing before it as an ordinary element", () => {
    const runs = groupSpeeches([el("a", "ACTION"), el("c2", "DUAL_DIALOG"), el("d2", "DIALOG")])
    expect(runs.every(run => run.kind === "element")).toBe(true)
    expect(runs).toHaveLength(3)
  })
})

describe("continuedCueIds", () => {
  const text = (e: { content: string }) => e.content

  it("continues the same speaker after action in one scene", () => {
    const ids = continuedCueIds([
      el("c1", "CHARACTER", "MARA"), el("d1", "DIALOG", "Wait."),
      el("a", "ACTION", "She turns."),
      el("c2", "CHARACTER", "Mara (V.O.)"), el("d2", "DIALOG", "Go."),
      el("c3", "CHARACTER", "JON"), el("d3", "DIALOG", "No."),
      el("c4", "CHARACTER", "MARA (CONT'D)"), el("d4", "DIALOG", "Fine."),
    ], text)
    // c2 continues MARA; c4 is MARA after JON, and already typed (CONT'D) anyway.
    expect([...ids]).toEqual(["c2"])
  })

  it("does not continue across a dual pair or an act break", () => {
    const ids = continuedCueIds([
      el("c1", "CHARACTER", "MARA"), el("d1", "DIALOG", "One."),
      el("c2", "DUAL_DIALOG", "JON"), el("d2", "DIALOG", "Two."),
      el("c3", "CHARACTER", "MARA"), el("d3", "DIALOG", "Three."),
      el("act", "END_ACT", "END OF ACT ONE"),
      el("c4", "CHARACTER", "MARA"), el("d4", "DIALOG", "Four."),
    ], text)
    expect(ids.size).toBe(0)
  })
})

describe("cueTypeAt", () => {
  it("keeps a Dual cue that follows a character speech", () => {
    const scene = [el("c1", "CHARACTER"), el("p1", "PARENTHETICAL"), el("d1", "DIALOG")]
    expect(cueTypeAt(scene, 3, "DUAL_DIALOG")).toBe("DUAL_DIALOG")
    expect(cueTypeAt(scene, 1, "DUAL_DIALOG")).toBe("DUAL_DIALOG")
  })

  it("stores a Dual cue with no first speaker as a character cue", () => {
    expect(cueTypeAt([], 0, "DUAL_DIALOG")).toBe("CHARACTER")
    expect(cueTypeAt([el("a", "ACTION")], 1, "DUAL_DIALOG")).toBe("CHARACTER")
    const afterDual = [el("c1", "CHARACTER"), el("d1", "DIALOG"), el("c2", "DUAL_DIALOG"), el("d2", "DIALOG")]
    expect(cueTypeAt(afterDual, 4, "DUAL_DIALOG")).toBe("CHARACTER")
  })

  it("leaves every other type alone", () => {
    expect(cueTypeAt([], 0, "ACTION")).toBe("ACTION")
    expect(cueTypeAt([], 0, "CHARACTER")).toBe("CHARACTER")
  })
})
