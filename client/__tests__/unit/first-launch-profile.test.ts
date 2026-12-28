// @vitest-environment node
import { readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: h.load } }))

import { ensureUserProfile, LOCAL_USER_ID } from "@/lib/storage/local/shared"

it("gives every caller the local profile when several ask at once on first launch", async () => {
  const sqlite = new DatabaseSync(":memory:")
  sqlite.exec(readFileSync("src-tauri/migrations/0001_initial.sql", "utf8"))
  h.load.mockResolvedValue({
    select: async (sql: string) => sqlite.prepare(sql).all(),
    execute: async (sql: string, params: string[]) => sqlite.prepare(sql).run(...params),
  })

  const profiles = await Promise.all([ensureUserProfile(), ensureUserProfile(), ensureUserProfile()])

  expect(profiles.map((profile) => profile.id)).toEqual([LOCAL_USER_ID, LOCAL_USER_ID, LOCAL_USER_ID])
  expect(sqlite.prepare("SELECT COUNT(*) AS n FROM user_profile").get()).toEqual({ n: 1 })
})
