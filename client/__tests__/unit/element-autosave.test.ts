import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { useElementAutosave } from "@/components/editor/shared/useElementAutosave"

const h = vi.hoisted(() => ({ element: vi.fn(), heading: vi.fn() }))
vi.mock("@/services/project", () => ({ updateElementContent: h.element, updateSceneHeading: h.heading }))

const setup = () => renderHook(() => useElementAutosave({ userId: "u", debounceMs: 1000 }))
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

describe("element autosave", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    h.element.mockReset().mockResolvedValue(undefined)
    h.heading.mockReset().mockResolvedValue(undefined)
  })
  afterEach(() => { vi.useRealTimers() })

  it("saves both lines when a second is typed in before the first is saved", async () => {
    const { result } = setup()
    act(() => result.current.scheduleSave("a", "first", false))
    await wait(500)
    act(() => result.current.scheduleSave("b", "second", true))
    await wait(500)
    expect(h.element).toHaveBeenCalledWith("a", "u", "first")
    expect(result.current.saveStatus).toBe("unsaved")
    await wait(500)
    expect(h.heading).toHaveBeenCalledWith("b", "u", "second")
    expect(result.current.saveStatus).toBe("saved")
  })

  it("saves one line once, with its latest text", async () => {
    const { result } = setup()
    act(() => result.current.scheduleSave("a", "dra", false))
    await wait(500)
    act(() => result.current.scheduleSave("a", "draft", false))
    await wait(3000)
    expect(h.element.mock.calls).toEqual([["a", "u", "draft"]])
  })

  it("saves what is waiting when the editor closes", async () => {
    const { result, unmount } = setup()
    act(() => {
      result.current.scheduleSave("a", "first", false)
      result.current.scheduleSave("b", "second", false)
    })
    unmount()
    expect(h.element.mock.calls).toEqual([["a", "u", "first"], ["b", "u", "second"]])
    await vi.advanceTimersByTimeAsync(3000)
    expect(h.element).toHaveBeenCalledTimes(2)
  })

  it("stays unsaved while one line's save has failed", async () => {
    h.element.mockRejectedValueOnce(new Error("offline"))
    const { result } = setup()
    act(() => result.current.scheduleSave("a", "first", false))
    await wait(500)
    act(() => result.current.scheduleSave("b", "second", false))
    await wait(1500)
    expect(result.current.saveStatus).toBe("unsaved")
    act(() => result.current.scheduleSave("a", "again", false))
    await wait(1000)
    expect(result.current.saveStatus).toBe("saved")
  })
})
