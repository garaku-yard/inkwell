// @vitest-environment node
/** A deleted vault must stop reading its folder. It used to keep hashing every
 *  file in it on each sync tick, which made typing stutter. */
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  getDb: vi.fn(), apiClient: vi.fn(), readDir: vi.fn(), readFile: vi.fn(), allowFsDir: vi.fn(),
}))
vi.mock("@/lib/storage/local/shared", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/storage/local/shared")>(), getDb: h.getDb,
}))
vi.mock("@/lib/api", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/api")>(), apiClient: h.apiClient, getAuthToken: () => "token",
}))
vi.mock("@/lib/tauri-scope", () => ({ allowFsDir: h.allowFsDir }))
vi.mock("@tauri-apps/plugin-fs", () => ({
  readDir: h.readDir, readFile: h.readFile, stat: vi.fn(), exists: vi.fn(), mkdir: vi.fn(),
  remove: vi.fn(), writeFile: vi.fn(), readTextFile: vi.fn(), writeTextFile: vi.fn(), rename: vi.fn(), watch: vi.fn(),
}))

import { sync } from "@/lib/storage/local/sync"

const projectId = "11111111-1111-4111-8111-111111111111"
const at = "2026-08-04T15:24:17.247Z"

function vaultProject(deletedAt: string | null) {
  const sqlite = new DatabaseSync(":memory:")
  for (const file of readdirSync("src-tauri/migrations").sort()) {
    sqlite.exec(readFileSync(`src-tauri/migrations/${file}`, "utf8"))
  }
  sqlite.prepare(
    `INSERT INTO projects (id, title, description, owner_id, category, status, is_starred, created_at, updated_at, deleted_at, vault_path)
     VALUES (?, 'Personal', '', 'local', 'vault', 'draft', 0, ?, ?, ?, '/vault')`,
  ).run(projectId, at, at, deletedAt)
  sqlite.prepare("INSERT INTO sync_state (project_id, enabled, updated_at) VALUES (?, 1, ?)").run(projectId, at)
  h.getDb.mockResolvedValue({
    select: async (sql: string, params: Array<string | number | null> = []) => sqlite.prepare(sql).all(...params),
    execute: async (sql: string, params: Array<string | number | null> = []) => sqlite.prepare(sql).run(...params),
  })
}

describe("syncing a vault project", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.readDir.mockResolvedValue([])
    h.apiClient.mockResolvedValue({})
  })

  it("sends the deletion once and never opens the folder", async () => {
    vaultProject(at)
    await sync.syncAll()
    await sync.syncAll()
    expect(h.apiClient).toHaveBeenCalledTimes(1)
    const { body } = h.apiClient.mock.calls[0][1]
    expect(body.files).toEqual([])
    expect(body.project.deleted_at).toBeTruthy()
    expect(h.allowFsDir).not.toHaveBeenCalled()
    expect(h.readDir).not.toHaveBeenCalled()
  })

  it("tries again after a failure, still without opening the folder", async () => {
    vaultProject(at)
    h.apiClient.mockRejectedValueOnce(new Error("offline"))
    expect((await sync.syncProject(projectId)).status).toBe("error")
    expect((await sync.syncProject(projectId)).enabled).toBe(false)
    expect(h.apiClient).toHaveBeenCalledTimes(2)
    expect(h.readDir).not.toHaveBeenCalled()
  })

  it("still reads the folder of a vault that exists", async () => {
    vaultProject(null)
    expect((await sync.syncProject(projectId)).enabled).toBe(true)
    expect(h.readDir).toHaveBeenCalledWith("/vault")
  })
})
