// @vitest-environment node
/** The Knowledge index must report a model that won't load, and never lose
 *  what it already has because an update failed. */
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ getDb: vi.fn(), embed: vi.fn(), notes: {} as Record<string, string | null> }))
vi.mock("@/lib/storage/local/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage/local/shared")>()),
  getDb: h.getDb,
}))
vi.mock("@/lib/ai/embeddings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/embeddings")>()),
  embed: h.embed,
}))
vi.mock("@/lib/storage/local/vault", () => ({
  vault: {
    listNotes: async () => Object.keys(h.notes).map((filename) => ({ filename })),
    readNote: async (_: string, filename: string) => {
      const body = h.notes[filename]
      if (body === null) throw new Error("unreadable")
      return body
    },
  },
}))

import { indexNoteOnSave, knowledge, removeNoteFromIndex } from "@/lib/storage/local/knowledge"

type BindValue = string | number | null
let sqlite: DatabaseSync
const passage = (name: string) => `${name} `.repeat(300 / (name.length + 1)).trim()
const rows = () => sqlite.prepare("SELECT filename, chunk_idx, text FROM note_embeddings ORDER BY filename, chunk_idx").all()
  .map((row) => [row.filename, row.chunk_idx, String(row.text).slice(-3)])

describe("knowledge index", () => {
  beforeEach(() => {
    sqlite = new DatabaseSync(":memory:")
    for (const file of readdirSync("src-tauri/migrations").sort()) sqlite.exec(readFileSync(`src-tauri/migrations/${file}`, "utf8"))
    sqlite.exec("INSERT INTO project_knowledge (project_id, vault_project_id, scope_type, updated_at) VALUES ('p', 'v', 'vault', '')")
    h.getDb.mockResolvedValue({
      select: async (sql: string, params: BindValue[] = []) => sqlite.prepare(sql).all(...params),
      execute: async (sql: string, params: BindValue[] = []) => sqlite.prepare(sql).run(...params),
    })
    h.embed.mockReset().mockImplementation(async (texts: string[]) => texts.map(() => new Float32Array(384)))
    h.notes = {}
  })

  it("reports a model that won't load instead of finishing with nothing", async () => {
    h.notes = { "a.md": "hello" }
    h.embed.mockRejectedValue(new Error("no model"))
    await expect(knowledge.buildIndex("v")).rejects.toThrow("no model")
  })

  it("skips a note it can't read and indexes the rest", async () => {
    h.notes = { "a.md": null, "b.md": "hello" }
    expect(await knowledge.buildIndex("v")).toEqual({ notes: 1, chunks: 1 })
  })

  it("keeps a note's passages when an update fails", async () => {
    await indexNoteOnSave("v", "a.md", "old")
    h.embed.mockRejectedValueOnce(new Error("crashed"))
    await expect(indexNoteOnSave("v", "a.md", "new")).rejects.toThrow("crashed")
    expect(rows()).toEqual([["a.md", 0, "old"]])
    await indexNoteOnSave("v", "a.md", "new")
    expect(rows()).toEqual([["a.md", 0, "new"]])
  })

  it("embeds only the passages that changed", async () => {
    const [a, b, c] = ["aaa", "bbb", "ccc"].map(passage)
    await indexNoteOnSave("v", "a.md", [a, b].join("\n\n"))
    h.embed.mockClear()
    await indexNoteOnSave("v", "a.md", [a, b, c].join("\n\n"))
    expect(h.embed.mock.calls[0][0]).toHaveLength(1)
    expect(rows().map((row) => row[2])).toEqual(["aaa", "bbb", "ccc"])
    // Shortening drops the leftover passages without the model.
    h.embed.mockClear()
    await indexNoteOnSave("v", "a.md", a)
    expect(h.embed.mock.calls.flatMap(([texts]) => texts)).toEqual([])
    expect(rows()).toEqual([["a.md", 0, "aaa"]])
  })

  it("collapses saves that pile up into the last one", async () => {
    let release = () => {}
    h.embed.mockImplementationOnce((texts: string[]) => new Promise((resolve) => {
      release = () => resolve(texts.map(() => new Float32Array(384)))
    }))
    const first = indexNoteOnSave("v", "a.md", "one")
    await vi.waitFor(() => expect(h.embed).toHaveBeenCalledTimes(1))
    const rest = ["two", "six", "ten"].map((body) => indexNoteOnSave("v", "a.md", body))
    await new Promise((resolve) => setTimeout(resolve, 5))
    release()
    await Promise.all([first, ...rest])
    expect(h.embed.mock.calls.map(([texts]) => texts)).toEqual([["one"], ["ten"]])
    expect(rows()).toEqual([["a.md", 0, "ten"]])
  })

  it("leaves nothing behind when a note is deleted while it is being indexed", async () => {
    const saving = indexNoteOnSave("v", "a.md", "bye")
    await vi.waitFor(() => expect(h.embed).toHaveBeenCalled())
    await Promise.all([saving, removeNoteFromIndex("v", "a.md")])
    expect(rows()).toEqual([])
  })
})
