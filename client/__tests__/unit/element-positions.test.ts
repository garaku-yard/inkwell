// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ getDb: vi.fn() }))
vi.mock("@/lib/storage/local/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage/local/shared")>()),
  getDb: h.getDb,
}))

import { elements } from "@/lib/storage/local/elements"
import { insertPosition, placeInserted } from "@/lib/editor/element-positions"
import type { ProjectElement } from "@/services/project"

type BindValue = string | number | null
const projectId = "p"
const sceneId = "s"
const migrations = "src-tauri/migrations"

function database(upTo: number) {
  const sqlite = new DatabaseSync(":memory:")
  for (const file of readdirSync(migrations).sort()) {
    if (Number(file.slice(0, 4)) > upTo) break
    sqlite.exec(readFileSync(`${migrations}/${file}`, "utf8"))
  }
  const ts = "2026-12-19T00:00:00.000Z"
  sqlite.prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, 'local', 'Midnight', ?, ?)").run(projectId, ts, ts)
  sqlite.prepare("INSERT INTO scenes (id, project_id, scene_heading, order_index, created_at, updated_at) VALUES (?, ?, 'INT. ROOM', 0, ?, ?)").run(sceneId, projectId, ts, ts)
  sqlite.prepare("INSERT INTO sync_state (project_id, enabled, updated_at) VALUES (?, 1, ?)").run(projectId, ts)
  return {
    sqlite,
    db: {
      select: async <T,>(sql: string, params: BindValue[] = []) => sqlite.prepare(sql).all(...params) as T,
      execute: async (sql: string, params: BindValue[] = []) => sqlite.prepare(sql).run(...params),
    },
  }
}

let current: ReturnType<typeof database>
const contents = (list: ProjectElement[]) => list.map((el) => el.content)

/** Inserts the way the screenplay editor does: position from the neighbours,
 *  then the editor's own copy renumbered to match storage. */
async function insertAt(list: ProjectElement[], index: number, content: string) {
  const created = await elements.create({
    projectId, sceneId, elementType: "ACTION", content, elementOrder: insertPosition(list, index),
  })
  return placeInserted(list, index, created)
}

describe("element positions", () => {
  beforeEach(() => {
    current = database(23)
    h.getDb.mockReset().mockImplementation(async () => current.db)
  })

  it("keeps every insert in place, and the editor's copy matches what reloads", async () => {
    let list: ProjectElement[] = []
    list = await insertAt(list, 0, "B")
    list = await insertAt(list, 0, "A") // at the top of the scene
    list = await insertAt(list, 2, "D") // at the end
    list = await insertAt(list, 2, "C") // in the middle
    list = await insertAt(list, 3, "C2") // after an insert, from the editor's copy
    expect(contents(list)).toEqual(["A", "B", "C", "C2", "D"])

    const stored = await elements.listForScene(sceneId, "local")
    expect(contents(stored)).toEqual(contents(list))
    expect(stored.map((el) => el.line_number)).toEqual(list.map((el) => el.line_number))
    expect(new Set(stored.map((el) => el.line_number)).size).toBe(stored.length)
  })

  it("inserts into a gap left by a delete without moving anything", async () => {
    let list: ProjectElement[] = []
    for (const [index, content] of ["A", "B", "C"].entries()) list = await insertAt(list, index, content)
    await elements.delete(list[1].id)
    list = list.filter((el) => el.content !== "B")
    list = await insertAt(list, 1, "B2")
    expect(contents(await elements.listForScene(sceneId, "local"))).toEqual(["A", "B2", "C"])
  })

  it("queues every moved row for sync", async () => {
    let list: ProjectElement[] = []
    list = await insertAt(list, 0, "B")
    current.sqlite.exec("DELETE FROM sync_outbox")
    list = await insertAt(list, 0, "A")
    const queued = current.sqlite.prepare("SELECT row_id FROM sync_outbox").all().map((row) => row.row_id)
    expect(queued.sort()).toEqual(list.map((el) => el.id).sort())
  })
})

describe("element formatting", () => {
  beforeEach(() => {
    current = database(23)
    h.getDb.mockReset().mockImplementation(async () => current.db)
  })

  it("is stored on create, replaced on update, and left alone by other updates", async () => {
    const created = await elements.create({
      projectId, sceneId, elementType: "ACTION", content: "A", elementOrder: 0, formatting: { revision: "blue" },
    })
    expect(created.formatting).toEqual({ revision: "blue" })
    await elements.update(created.id, { content: "A2" })
    expect((await elements.listForScene(sceneId, "local"))[0].formatting).toEqual({ revision: "blue" })
    const updated = await elements.update(created.id, { formatting: { revision: "pink" } })
    expect(updated).toMatchObject({ content: "A2", formatting: { revision: "pink" } })
  })
})

describe("migration 0024", () => {
  it("renumbers tied scenes in the order they reloaded in, and queues them for sync", () => {
    const { sqlite } = database(23)
    const insert = sqlite.prepare(
      "INSERT INTO script_elements (id, project_id, scene_id, element_type, content, line_number, created_at, updated_at) VALUES (?, ?, ?, 'ACTION', ?, ?, ?, ?)",
    )
    insert.run("e1", projectId, sceneId, "first", 1, "2026-12-01T00:00:00.000Z", "x")
    insert.run("e2", projectId, sceneId, "second", 1, "2026-12-02T00:00:00.000Z", "x")
    insert.run("e3", projectId, sceneId, "third", 2, "2026-12-03T00:00:00.000Z", "x")

    sqlite.exec(readFileSync(`${migrations}/0024_unique_element_positions.sql`, "utf8"))

    const rows = sqlite.prepare("SELECT content, line_number FROM script_elements ORDER BY line_number").all()
    expect(rows).toEqual([
      { content: "first", line_number: 1 },
      { content: "second", line_number: 2 },
      { content: "third", line_number: 3 },
    ])
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM sync_outbox").get()).toEqual({ n: 3 })
  })
})
