// @vitest-environment node
/** Turning a heading into a line must keep the scene's lines and their ids. */
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ getDb: vi.fn(), api: vi.fn() }))
vi.mock("@/lib/storage/local/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage/local/shared")>()),
  getDb: h.getDb,
}))
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  apiClient: h.api,
}))

import { elements } from "@/lib/storage/local/elements"
import { scenes } from "@/lib/storage/local/scenes"
import { elements as remoteElements } from "@/lib/storage/remote/elements"
import { scenes as remoteScenes } from "@/lib/storage/remote/scenes"
import type { ProjectElement } from "@/services/project"

type BindValue = string | number | null
let sqlite: DatabaseSync

describe("dissolving a scene", () => {
  beforeEach(() => {
    sqlite = new DatabaseSync(":memory:")
    for (const file of readdirSync("src-tauri/migrations").sort()) {
      sqlite.exec(readFileSync(`src-tauri/migrations/${file}`, "utf8"))
    }
    sqlite.exec(`
      INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES ('p', 'local', 'Midnight', '', '');
      INSERT INTO sync_state (project_id, enabled, updated_at) VALUES ('p', 1, '');
      INSERT INTO scenes (id, project_id, scene_heading, order_index, created_at, updated_at)
        VALUES ('one', 'p', 'ONE', 0, '', ''), ('two', 'p', 'TWO', 1, '', '');
      INSERT INTO script_elements (id, project_id, scene_id, element_type, content, line_number, created_at, updated_at, deleted_at)
        VALUES ('a', 'p', 'one', 'ACTION', 'a', 4, '', '', NULL), ('b', 'p', 'two', 'CHARACTER', 'b', 1, '', '', NULL),
               ('c', 'p', 'two', 'DIALOG', 'c', 5, '', '', NULL), ('gone', 'p', 'two', 'ACTION', 'gone', 3, '', '', 'x');
    `)
    h.getDb.mockResolvedValue({
      select: async (sql: string, params: BindValue[] = []) => sqlite.prepare(sql).all(...params),
      execute: async (sql: string, params: BindValue[] = []) => sqlite.prepare(sql).run(...params),
    })
    h.api.mockReset()
  })

  it("moves the lines under the old heading and deletes only the scene", async () => {
    const added = await scenes.dissolve("p", "two", "one", { element_type: "ACTION", content: "TWO", formatting: { revision: "blue" } })
    const stored = await elements.listForScene("one", "")
    expect(stored.map((el) => [el.content, el.line_number])).toEqual([["a", 4], ["TWO", 5], ["b", 6], ["c", 7]])
    expect(stored.slice(1).map((el) => el.id)).toEqual(added.map((el) => el.id))
    expect(added.slice(1).map((el) => el.id)).toEqual(["b", "c"])
    expect(added[0].formatting).toEqual({ revision: "blue" })
    expect((await scenes.listForProject("p", "")).map((scene) => scene.id)).toEqual(["one"])
  })

  it("queues the moved lines as changes for sync, never as deletions", async () => {
    await scenes.dissolve("p", "two", "one", { element_type: "ACTION", content: "TWO" })
    const queued = sqlite.prepare("SELECT row_id, op FROM sync_outbox WHERE row_id IN ('b', 'c', 'two') ORDER BY row_id").all()
      .map((row) => [row.row_id, row.op])
    expect(queued).toEqual([["b", "upsert"], ["c", "upsert"], ["two", "delete"]])
  })

  it("over the API, removes its copies and keeps the scene when one fails", async () => {
    const line = (id: string, line_number: number) => ({ id, element_type: "ACTION", content: id, line_number, formatting: {} }) as ProjectElement
    vi.spyOn(remoteElements, "listForScene").mockImplementation(async (id) => (id === "two" ? [line("b", 1), line("c", 2)] : [line("a", 3)]))
    const create = vi.spyOn(remoteElements, "create")
      .mockResolvedValueOnce(line("x1", 4)).mockResolvedValueOnce(line("x2", 5)).mockRejectedValueOnce(new Error("offline"))
    const remove = vi.spyOn(remoteElements, "delete").mockResolvedValue(undefined)
    await expect(remoteScenes.dissolve("p", "two", "one", { element_type: "ACTION", content: "TWO" })).rejects.toThrow("offline")
    expect(create.mock.calls.map(([input]) => [input.content, input.elementOrder])).toEqual([["TWO", 4], ["b", 5], ["c", 6]])
    expect(remove.mock.calls.map(([id]) => id)).toEqual(["x1", "x2"])
    expect(h.api).not.toHaveBeenCalled()
  })

  it("over the API, keeps its copies when the delete's outcome is unknown", async () => {
    const line = { id: "x1", element_type: "ACTION", content: "TWO", line_number: 1, formatting: {} } as ProjectElement
    vi.spyOn(remoteElements, "listForScene").mockResolvedValue([])
    vi.spyOn(remoteElements, "create").mockResolvedValue(line)
    const remove = vi.spyOn(remoteElements, "delete").mockReset()
    h.api.mockRejectedValue(new Error("timeout"))
    await expect(remoteScenes.dissolve("p", "two", "one", { element_type: "ACTION", content: "TWO" })).rejects.toThrow("timeout")
    expect(remove).not.toHaveBeenCalled()
  })
})
