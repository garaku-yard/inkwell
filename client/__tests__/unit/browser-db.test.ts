import { readFileSync } from "node:fs"
import path from "node:path"

import initSqlJs from "sql.js/dist/sql-wasm.js"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import { openBrowserDatabase, type BrowserDatabase, type ByteStore } from "@/lib/storage/local/browser-db"

// The demo runs the desktop's real local domains on sql.js. These tests apply
// every registered migration and drive a real domain against the result, so a
// new migration or query that sql.js can't run fails here, not in the demo.

const h = vi.hoisted(() => ({ db: null as BrowserDatabase | null }))

// Take the demo branch of getDb(); only the sql.js/IndexedDB loader is swapped
// for the in-memory database each test opens.
vi.mock("@/lib/demo", () => ({ IS_DEMO: true, DESKTOP_DOWNLOAD_URL: "" }))
vi.mock("@/lib/storage/local/browser-db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage/local/browser-db")>()),
  openDemoDatabase: async (): Promise<BrowserDatabase> => ({
    select: (q, v) => h.db!.select(q, v),
    execute: (q, v) => h.db!.execute(q, v),
  }),
}))

import { projects } from "@/lib/storage/local/projects"
import { workspaces } from "@/lib/storage/local/workspaces"
import { LOCAL_USER_ID } from "@/lib/storage/local/shared"

/** Migrations in `sql_migrations()` order, the same way next.config.ts reads them. */
function registeredMigrations(): string[] {
  const src = path.join(process.cwd(), "src-tauri", "src")
  const libRs = readFileSync(path.join(src, "lib.rs"), "utf8")
  const files = [...libRs.matchAll(/include_str!\("(\.\.\/migrations\/[^"]+\.sql)"\)/g)].map((m) => m[1])
  return files.map((f) => readFileSync(path.join(src, f), "utf8"))
}

function memoryStore(): ByteStore & { bytes: Uint8Array | null; saves: number } {
  return {
    bytes: null,
    saves: 0,
    async load() {
      return this.bytes
    },
    async save(bytes) {
      this.bytes = bytes
      this.saves++
    },
  }
}

let SQL: Awaited<ReturnType<typeof initSqlJs>>
const migrations = registeredMigrations()

beforeAll(async () => {
  SQL = await initSqlJs()
})

describe("browser demo database", () => {
  let store: ReturnType<typeof memoryStore>
  let db: BrowserDatabase

  beforeEach(async () => {
    vi.useFakeTimers()
    store = memoryStore()
    db = await openBrowserDatabase(new SQL.Database(), migrations, store)
    h.db = db
  })

  it("applies every registered migration", async () => {
    expect(migrations.length).toBeGreaterThan(20)
    const [{ user_version }] = await db.select<{ user_version: number }[]>("PRAGMA user_version")
    expect(user_version).toBe(migrations.length)
    expect(store.saves).toBe(1)
  })

  it("runs the local domains end to end", async () => {
    await workspaces.createPersonal(LOCAL_USER_ID, ["screenplay"])
    const created = await projects.create({ title: "Night Shift", owner_id: LOCAL_USER_ID, category: "screenplay" })
    const { projects: owned } = await projects.listOwned(LOCAL_USER_ID)
    expect(owned.map((p) => p.id)).toContain(created.id)
    expect(owned.find((p) => p.id === created.id)?.title).toBe("Night Shift")
  })

  it("persists writes after a quiet period and reopens from the saved bytes", async () => {
    await projects.create({ title: "Kept", owner_id: LOCAL_USER_ID, category: "poetry" })
    const before = store.saves
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.saves).toBe(before + 1)

    const reopened = await openBrowserDatabase(new SQL.Database(store.bytes!), migrations, store)
    const rows = await reopened.select<{ title: string }[]>("SELECT title FROM projects")
    expect(rows.map((r) => r.title)).toContain("Kept")
  })

  it("binds booleans, nulls and objects the way tauri-plugin-sql does", async () => {
    await db.execute("CREATE TABLE t (a, b, c)")
    await db.execute("INSERT INTO t VALUES (?, ?, ?)", [true, undefined, { k: 1 }])
    expect(await db.select("SELECT * FROM t")).toEqual([{ a: 1, b: null, c: '{"k":1}' }])
  })
})
