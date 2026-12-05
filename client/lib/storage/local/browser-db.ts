/**
 * SQLite in the browser, shaped like `tauri-plugin-sql`'s `Database`.
 *
 * The demo build reuses every `local/*` storage domain unchanged; only the
 * connection differs. Where the desktop opens `inkwell.db` through Tauri IPC,
 * this opens an in-memory sql.js database, applies the same migrations the
 * Rust side registers, and writes the bytes to IndexedDB after each change, so
 * a visitor's drafts survive a reload. Nothing leaves the browser.
 *
 * Only `select` and `execute` are implemented: they are the whole surface the
 * local domains use.
 */

import type { Database as SqlJsDatabase, SqlValue } from "sql.js"

/** The slice of `@tauri-apps/plugin-sql`'s `Database` the local domains use. */
export interface BrowserDatabase {
  select<T>(query: string, bindValues?: unknown[]): Promise<T>
  execute(query: string, bindValues?: unknown[]): Promise<{ rowsAffected: number; lastInsertId?: number }>
}

/** Where the database bytes live between visits. */
export interface ByteStore {
  load(): Promise<Uint8Array | null>
  save(bytes: Uint8Array): Promise<void>
}

/** Delay (ms) between the last write and persisting the database. */
const SAVE_DEBOUNCE_MS = 400

/** Mirrors how `tauri-plugin-sql` binds JSON values into SQLite. */
function toSqlValue(value: unknown): SqlValue {
  if (value === undefined || value === null) return null
  if (typeof value === "boolean") return value ? 1 : 0
  if (typeof value === "number" || typeof value === "string") return value
  if (value instanceof Uint8Array) return value
  return JSON.stringify(value)
}

/**
 * Opens a sql.js database from `store`, brings it up to date with
 * `migrations` (applied in order, tracked in `PRAGMA user_version` like the
 * desktop's numbered migrations), and returns the plugin-shaped wrapper.
 * Writes persist to `store` after {@link SAVE_DEBOUNCE_MS} of quiet and when
 * the page is hidden.
 */
export async function openBrowserDatabase(
  db: SqlJsDatabase,
  migrations: readonly string[],
  store: ByteStore,
): Promise<BrowserDatabase> {
  // sqlx (behind tauri-plugin-sql) enables foreign keys on every connection.
  db.run("PRAGMA foreign_keys = ON")

  const applied = Number(db.exec("PRAGMA user_version")[0]?.values[0]?.[0] ?? 0)
  for (let i = applied; i < migrations.length; i++) {
    db.exec("BEGIN")
    try {
      db.exec(migrations[i])
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec("COMMIT")
    } catch (err) {
      db.exec("ROLLBACK")
      throw new Error(`Demo database migration ${i + 1} failed: ${(err as Error).message}`)
    }
  }

  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let dirty = applied < migrations.length

  const flush = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
    if (!dirty) return
    dirty = false
    void store.save(db.export()).catch((err) => {
      dirty = true
      console.warn("Could not save the demo database.", err)
    })
  }
  const scheduleSave = () => {
    dirty = true
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(flush, SAVE_DEBOUNCE_MS)
  }

  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush()
    })
  }
  if (dirty) flush()

  return {
    async select<T>(query: string, bindValues: unknown[] = []): Promise<T> {
      const stmt = db.prepare(query)
      try {
        stmt.bind(bindValues.map(toSqlValue))
        const rows: Record<string, SqlValue>[] = []
        while (stmt.step()) rows.push(stmt.getAsObject())
        return rows as T
      } finally {
        stmt.free()
      }
    },

    async execute(query: string, bindValues: unknown[] = []) {
      db.run(query, bindValues.map(toSqlValue))
      const rowsAffected = db.getRowsModified()
      const lastInsertId = Number(db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0] ?? 0)
      scheduleSave()
      return { rowsAffected, lastInsertId }
    },
  }
}

// ─── IndexedDB byte store ─────────────────────────────────────────────────

const IDB_NAME = "inkwell-demo"
const IDB_STORE = "sqlite"
const IDB_KEY = "inkwell.db"

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Persists the demo database in this browser's IndexedDB. */
export const indexedDbStore: ByteStore = {
  async load() {
    const idb = await openIdb()
    return new Promise((resolve, reject) => {
      const req = idb.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => resolve(req.result instanceof Uint8Array ? req.result : null)
      req.onerror = () => reject(req.error)
    })
  },
  async save(bytes) {
    const idb = await openIdb()
    return new Promise((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, "readwrite")
      tx.objectStore(IDB_STORE).put(bytes, IDB_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },
}

/** Migration SQL inlined by `next.config.ts` for the demo build, in the order
 *  `src-tauri/src/lib.rs` registers it. Empty in every other build. */
function demoMigrations(): string[] {
  return JSON.parse(process.env.NEXT_PUBLIC_DEMO_MIGRATIONS || "[]") as string[]
}

/** Loads sql.js (the browser build; webpack emits its `.wasm` as a hashed
 *  static asset) and opens the visitor's demo database. */
export async function openDemoDatabase(): Promise<BrowserDatabase> {
  const { default: initSqlJs } = await import("sql.js")
  const wasmUrl = new URL("sql.js/dist/sql-wasm-browser.wasm", import.meta.url).href
  const SQL = await initSqlJs({ locateFile: () => wasmUrl })
  const bytes = await indexedDbStore.load()
  return openBrowserDatabase(new SQL.Database(bytes ?? undefined), demoMigrations(), indexedDbStore)
}
