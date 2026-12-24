// @vitest-environment node
/** Vault sync must not open files it has no use for: none while the server is
 *  unreachable, and only one batch's worth at a time otherwise. */
import { createHash } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  apiClient: vi.fn(), readFile: vi.fn(), disk: new Map<string, Uint8Array>(), manifest: new Map<string, { hash: string; mtime: string; size: number }>(),
}))
const name = (abs: string) => abs.replace("/vault/", "")

vi.mock("@/lib/api", () => ({ apiClient: h.apiClient }))
vi.mock("@/lib/tauri-scope", () => ({ allowFsDir: vi.fn() }))
vi.mock("@tauri-apps/plugin-fs", () => ({
  readDir: async () => [...h.disk.keys()].map((file) => ({ name: file, isFile: true, isDirectory: false })),
  stat: async (abs: string) => ({ size: h.disk.get(name(abs))!.length, mtime: new Date(1000) }),
  exists: async (abs: string) => h.disk.has(name(abs)),
  readFile: h.readFile,
  writeFile: async (abs: string, bytes: Uint8Array) => { h.disk.set(name(abs), bytes) },
  mkdir: vi.fn(), remove: vi.fn(), rename: vi.fn(), readTextFile: vi.fn(), writeTextFile: vi.fn(),
}))
vi.mock("@/lib/storage/local/shared", () => ({
  now: () => new Date(0).toISOString(),
  getDb: async () => ({
    select: async (sql: string) =>
      sql.includes("vault_manifest") ? [...h.manifest].map(([path, m]) => ({ path, synced_hash: m.hash, mtime: m.mtime, size: m.size }))
        : [{ id: "p", title: "Notes", category: "vault", vault_path: "/vault", created_at: new Date(0).toISOString() }],
    execute: async (sql: string, args: unknown[]) => {
      if (sql.startsWith("DELETE")) h.manifest.delete(args[1] as string)
      else h.manifest.set(args[1] as string, { hash: args[2] as string, mtime: args[3] as string, size: args[4] as number })
    },
  }),
}))

import { runVaultSync } from "@/lib/storage/local/vault-sync"

const MB = 1024 * 1024
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const pushes = () => h.apiClient.mock.calls.filter(([path]) => String(path).startsWith("sync/")).map(([, o]) => o.body.files)

describe("vault sync file reads", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.disk.clear()
    h.manifest.clear()
    h.apiClient.mockImplementation(async () => ({}))
    h.readFile.mockImplementation(async (abs: string) => h.disk.get(name(abs)))
  })

  it("opens no file while the server is unreachable", async () => {
    h.disk.set("a.md", new Uint8Array(10))
    h.apiClient.mockRejectedValue(new Error("unreachable"))
    await expect(runVaultSync("p", "")).rejects.toThrow("unreachable")
    expect(h.readFile).not.toHaveBeenCalled()
  })

  it("reads the next batch only after the previous one was sent", async () => {
    for (const [i, file] of ["a", "b", "c"].entries()) h.disk.set(`${file}.bin`, new Uint8Array(7 * MB).fill(i))
    const readsAtPush: number[] = []
    h.apiClient.mockImplementation(async (path: string) => {
      if (path.startsWith("sync/")) readsAtPush.push(h.readFile.mock.calls.length)
      return {}
    })
    await runVaultSync("p", "")
    expect(readsAtPush).toEqual([1, 2, 3])
    expect(pushes().flat().map((f: { path: string }) => f.path)).toEqual(["a.bin", "b.bin", "c.bin"])
    expect([...h.manifest.keys()]).toEqual(["a.bin", "b.bin", "c.bin"])
  })

  it("does not read files again that an interrupted sync already sent", async () => {
    for (const [i, file] of ["a", "b"].entries()) h.disk.set(`${file}.bin`, new Uint8Array(7 * MB).fill(i))
    let sent = 0
    h.apiClient.mockImplementation(async (path: string) => {
      if (path.startsWith("sync/") && ++sent === 2) throw new Error("dropped")
      return {}
    })
    await expect(runVaultSync("p", "")).rejects.toThrow("dropped")
    h.readFile.mockClear()
    await runVaultSync("p", "")
    expect(h.readFile.mock.calls.map(([abs]) => abs)).toEqual(["/vault/b.bin"])
  })

  it("skips the check and the reads when nothing changed, but still pulls", async () => {
    h.disk.set("a.md", new Uint8Array(3))
    h.manifest.set("a.md", { hash: "x", mtime: "1000", size: 3 })
    await runVaultSync("p", "")
    expect(h.readFile).not.toHaveBeenCalled()
    expect(h.apiClient).toHaveBeenCalledTimes(1)
    expect(pushes()).toEqual([[]])
  })

  it("only refreshes the stats of a touched file with the same content", async () => {
    const bytes = new Uint8Array([1, 2, 3])
    h.disk.set("a.md", bytes)
    h.manifest.set("a.md", { hash: sha(bytes), mtime: "5", size: 3 })
    await runVaultSync("p", "")
    expect(pushes()).toEqual([[]])
    expect(h.manifest.get("a.md")).toEqual({ hash: sha(bytes), mtime: "1000", size: 3 })
  })

  it("sends a deletion", async () => {
    h.manifest.set("gone.md", { hash: "x", mtime: "5", size: 3 })
    await runVaultSync("p", "")
    expect(pushes()[0][0]).toMatchObject({ path: "gone.md", deleted_at: expect.anything() })
    expect(h.manifest.size).toBe(0)
  })

  it("reports a file that exists but cannot be read", async () => {
    h.disk.set("a.md", new Uint8Array(3))
    h.readFile.mockRejectedValue(new Error("denied"))
    await expect(runVaultSync("p", "")).rejects.toThrow('"a.md" could not be read')
  })
})
