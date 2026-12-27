// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ getDb: vi.fn() }))
vi.mock("@/lib/storage/local/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage/local/shared")>()),
  getDb: h.getDb,
}))

import { changedPositions, nextSceneOrder, placeCreatedScene, sceneOrderAfter, withPositions } from "@/lib/editor/scene-order"
import { sceneNumbers } from "@/lib/screenplay/scene-numbers"
import { scenes } from "@/lib/storage/local/scenes"
import type { Scene } from "@/services/project"

type BindValue = string | number | null
const projectId = "p"
const migrations = "src-tauri/migrations"

function database() {
  const sqlite = new DatabaseSync(":memory:")
  for (const file of readdirSync(migrations).sort()) {
    if (Number(file.slice(0, 4)) > 24) break
    sqlite.exec(readFileSync(`${migrations}/${file}`, "utf8"))
  }
  const ts = "2026-12-24T00:00:00.000Z"
  sqlite.prepare("INSERT INTO projects (id, owner_id, title, created_at, updated_at) VALUES (?, 'local', 'Midnight', ?, ?)").run(projectId, ts, ts)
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
const headings = (list: Scene[]) => list.map((scene) => scene.scene_heading)
const order = (list: Scene[]) => list.map((scene) => [scene.scene_heading, scene.order_index])

/** Adds a scene the way the screenplay editor does. */
async function add(list: Scene[], heading: string, afterId?: string) {
  const created = await scenes.create(projectId, "local", { scene_heading: heading, order_index: sceneOrderAfter(list, afterId) })
  return placeCreatedScene(list, created)
}

async function script(...names: string[]) {
  let list: Scene[] = []
  for (const name of names) list = await add(list, name)
  return list
}

beforeEach(() => {
  current = database()
  h.getDb.mockReset().mockImplementation(async () => current.db)
})

describe("scene positions", () => {
  it("puts a new scene after the current one, in the editor and on reload", async () => {
    let list = await script("A", "B", "C")
    list = await add(list, "A2", list[0].id)
    list = await add(list, "A3", list[1].id) // from the editor's own copy
    list = await add(list, "D") // nothing focused
    expect(headings(list)).toEqual(["A", "A2", "A3", "B", "C", "D"])
    expect(order(await scenes.listForProject(projectId, "local"))).toEqual(order(list))
  })

  it("adds at the end after a delete, without taking the last scene's position", async () => {
    let list = await script("A", "B", "C")
    await scenes.delete(list[1].id)
    list = list.filter((scene) => scene.scene_heading !== "B")
    expect(nextSceneOrder(list)).toBe(3)
    list = await add(list, "D")
    expect(headings(await scenes.listForProject(projectId, "local"))).toEqual(["A", "C", "D"])
  })

  it("queues every moved scene for sync", async () => {
    let list = await script("A", "B", "C")
    current.sqlite.exec("DELETE FROM sync_outbox")
    list = await add(list, "A2", list[0].id)
    const queued = current.sqlite.prepare("SELECT row_id FROM sync_outbox").all().map((row) => row.row_id)
    expect(queued.sort()).toEqual(list.slice(1).map((scene) => scene.id).sort())
  })

  it("gives a scene inserted between locked numbers a letter and leaves the rest", async () => {
    let list = await script("A", "B", "C")
    const locked = new Map(list.map((scene, index) => [scene.id, String(index + 1)]))
    list = await add(list, "A2", list[0].id)
    const numbers = sceneNumbers(list, (scene) => locked.get(scene.id))
    expect(list.map((scene) => numbers.get(scene.id))).toEqual(["1", "1A", "2", "3"])
  })
})

describe("moving scenes", () => {
  it("stores the new order and queues only the scenes that moved", async () => {
    const list = await script("A", "B", "C", "D")
    current.sqlite.exec("DELETE FROM sync_outbox")
    const [a, b, c, d] = list.map((scene) => scene.id)
    const positions = changedPositions(list, [a, c, b, d])
    await scenes.setPositions(projectId, positions)
    const stored = await scenes.listForProject(projectId, "local")
    expect(order(stored)).toEqual([["A", 0], ["C", 1], ["B", 2], ["D", 3]])
    expect(order(withPositions(list, positions))).toEqual(order(stored))
    const queued = current.sqlite.prepare("SELECT row_id FROM sync_outbox").all().map((row) => row.row_id)
    expect(queued.sort()).toEqual([b, c].sort())
  })

  it("closes the gap a deleted scene left", async () => {
    let list = await script("A", "B", "C", "D")
    await scenes.delete(list[1].id)
    list = list.filter((scene) => scene.scene_heading !== "B")
    await scenes.setPositions(projectId, changedPositions(list, [list[2].id, list[0].id, list[1].id]))
    expect(order(await scenes.listForProject(projectId, "local"))).toEqual([["D", 0], ["A", 1], ["C", 2]])
  })
})

describe("migration 0025", () => {
  it("renumbers tied scenes in read order, and queues them for sync", () => {
    const { sqlite } = current
    const insert = sqlite.prepare("INSERT INTO scenes (id, project_id, scene_heading, order_index, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'x')")
    insert.run("s1", projectId, "first", 0, "2026-12-01")
    insert.run("s2", projectId, "second", 1, "2026-12-02")
    insert.run("s3", projectId, "third", 1, "2026-12-03")
    insert.run("s4", projectId, "fourth", 2, "2026-12-01")
    sqlite.exec(readFileSync(`${migrations}/0025_unique_scene_positions.sql`, "utf8"))
    expect(sqlite.prepare("SELECT scene_heading AS h, order_index AS o FROM scenes ORDER BY order_index").all()).toEqual([
      { h: "first", o: 0 }, { h: "second", o: 1 }, { h: "third", o: 2 }, { h: "fourth", o: 3 },
    ])
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM sync_outbox WHERE entity_type = 'scene'").get()).toEqual({ n: 4 })
  })
})
