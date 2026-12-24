import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { onWindowReturn } from "@/lib/window-return"

describe("onWindowReturn", () => {
  let hidden = false
  let time = 0
  const focus = () => window.dispatchEvent(new Event("focus"))
  const visibility = (next: boolean) => {
    hidden = next
    document.dispatchEvent(new Event("visibilitychange"))
  }

  beforeEach(() => {
    hidden = false
    time = 0
    vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden)
    vi.spyOn(performance, "now").mockImplementation(() => time)
  })
  afterEach(() => vi.restoreAllMocks())

  it("runs once per return, and never on leaving", () => {
    const handler = vi.fn()
    const stop = onWindowReturn(handler)
    visibility(true)
    expect(handler).not.toHaveBeenCalled()
    visibility(false)
    focus()
    expect(handler).toHaveBeenCalledTimes(1)
    time = 5000
    focus()
    expect(handler).toHaveBeenCalledTimes(2)
    stop()
    time = 10000
    focus()
    expect(handler).toHaveBeenCalledTimes(2)
  })
})
