import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { deserializeVec, serializeVec } from "@/lib/ai/embeddings"

describe("vector (de)serialisation", () => {
  it("round-trips a Float32Array through base64 without loss", () => {
    const original = Float32Array.from([0, 1, -1, 0.5, -0.25, 3.14159])
    const restored = deserializeVec(serializeVec(original))
    expect(restored.length).toBe(original.length)
    original.forEach((value, i) => expect(restored[i]).toBeCloseTo(value, 6))
  })

  it("produces a compact base64 string (4 bytes per dim)", () => {
    const vec = new Float32Array(384)
    const encoded = serializeVec(vec)
    // 384 * 4 = 1536 bytes -> base64 length is ceil(1536/3)*4 = 2048.
    expect(encoded.length).toBe(2048)
  })
})

describe("embedding worker", () => {
  class FakeWorker {
    static all: FakeWorker[] = []
    onmessage: (event: { data: unknown }) => void = () => {}
    onerror: (event: { message: string }) => void = () => {}
    sent: Array<{ id: number; texts: string[] }> = []
    terminate = vi.fn()
    constructor() { FakeWorker.all.push(this) }
    postMessage(message: { id: number; texts: string[] }) { this.sent.push(message) }
  }

  beforeEach(() => {
    vi.resetModules()
    FakeWorker.all = []
    vi.stubGlobal("Worker", FakeWorker)
    vi.spyOn(console, "error").mockImplementation(() => {})
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("matches replies to requests, whatever order they arrive in", async () => {
    const { embed } = await import("@/lib/ai/embeddings")
    const one = embed(["one"])
    const two = embed(["two"])
    const [worker] = FakeWorker.all
    worker.onmessage({ data: { id: worker.sent[1].id, vectors: [[2]] } })
    worker.onmessage({ data: { id: worker.sent[0].id, vectors: [[1]] } })
    expect([(await one)[0][0], (await two)[0][0]]).toEqual([1, 2])
    expect(FakeWorker.all).toHaveLength(1)
  })

  it("tells the writer when the model can't load", async () => {
    const { embed } = await import("@/lib/ai/embeddings")
    const result = embed(["one"])
    const [worker] = FakeWorker.all
    worker.onmessage({ data: { id: worker.sent[0].id, error: "fetch failed", stage: "load" } })
    await expect(result).rejects.toThrow("check your connection")
  })

  it("starts again after the worker crashes", async () => {
    const { embed } = await import("@/lib/ai/embeddings")
    const lost = embed(["one"])
    FakeWorker.all[0].onerror({ message: "crashed" })
    await expect(lost).rejects.toThrow()
    const next = embed(["two"])
    const worker = FakeWorker.all[1]
    worker.onmessage({ data: { id: worker.sent[0].id, vectors: [[2]] } })
    expect((await next)[0][0]).toBe(2)
  })
})
