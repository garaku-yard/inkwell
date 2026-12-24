/** The sidebar highlight must keep one observer while the writer types. */
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useScrollSpy } from "@/components/editor/shared/useScrollSpy"

class FakeObserver {
  static all: FakeObserver[] = []
  observe = vi.fn()
  unobserve = vi.fn()
  disconnect = vi.fn()
  constructor(readonly report: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {
    FakeObserver.all.push(this)
  }
}

const elements = (...ids: string[]) => new Map(ids.map((id) => [id, document.createElement("div")]))

function setup(ids: string[]) {
  const map: Map<string, HTMLElement | null> = elements(...ids)
  const refs = { current: map }
  const hook = renderHook(({ orderedIds }) => useScrollSpy({ refs, orderedIds }), { initialProps: { orderedIds: ids } })
  const observer = FakeObserver.all[0]
  const show = (id: string, isIntersecting = true) =>
    act(() => observer.report([{ target: map.get(id)!, isIntersecting }]))
  return { map, hook, observer, show }
}

describe("useScrollSpy", () => {
  beforeEach(() => {
    FakeObserver.all = []
    vi.stubGlobal("IntersectionObserver", FakeObserver)
  })
  afterEach(() => vi.unstubAllGlobals())

  it("does not observe again when the editor redraws", () => {
    const { hook, observer } = setup(["a", "b"])
    for (let i = 0; i < 5; i++) hook.rerender({ orderedIds: ["a", "b"] })
    expect(FakeObserver.all).toHaveLength(1)
    expect(observer.observe).toHaveBeenCalledTimes(2)
    expect(observer.unobserve).not.toHaveBeenCalled()
  })

  it("highlights the first visible chapter", () => {
    const { hook, show } = setup(["a", "b", "c"])
    show("c")
    expect(hook.result.current).toBe("c")
    show("b")
    expect(hook.result.current).toBe("b")
  })

  it("follows chapters that are added, removed or replaced", () => {
    const { map, hook, observer, show } = setup(["a", "b"])
    const removed = map.get("a")!
    map.delete("a")
    map.set("c", document.createElement("div"))
    const replaced = map.get("b")!
    map.set("b", document.createElement("div"))
    hook.rerender({ orderedIds: ["b", "c"] })
    expect(observer.unobserve.mock.calls.flat()).toEqual([removed, replaced])
    expect(observer.observe.mock.calls.flat().slice(2)).toEqual([map.get("b"), map.get("c")])
    show("c")
    expect(hook.result.current).toBe("c")
  })

  it("updates when visible chapters change places", () => {
    const { hook, show } = setup(["a", "b"])
    show("a")
    show("b")
    hook.rerender({ orderedIds: ["b", "a"] })
    expect(hook.result.current).toBe("b")
  })

  it("stops observing when the editor closes", () => {
    const { hook, observer } = setup(["a"])
    hook.unmount()
    expect(observer.disconnect).toHaveBeenCalled()
  })
})
