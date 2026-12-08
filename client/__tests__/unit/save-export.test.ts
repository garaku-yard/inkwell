import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

const h = vi.hoisted(() => ({
  tauri: false,
  save: vi.fn(),
  writeFile: vi.fn(),
  writeTextFile: vi.fn(),
  reveal: vi.fn(),
  toast: vi.fn(),
}))

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => h.tauri }))
vi.mock("@tauri-apps/api/path", () => ({
  downloadDir: async () => "/home/writer/Downloads",
  join: async (...parts: string[]) => parts.join("/"),
}))
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: h.save }))
vi.mock("@tauri-apps/plugin-fs", () => ({ writeFile: h.writeFile, writeTextFile: h.writeTextFile }))
vi.mock("@tauri-apps/plugin-opener", () => ({ revealItemInDir: h.reveal }))
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast, useToast: () => ({ toast: h.toast }) }))

import { saveExport } from "@/lib/export/save-file"
import { useExportToast } from "@/lib/export/use-export-toast"

beforeEach(() => {
  h.tauri = false
  for (const fn of [h.save, h.writeFile, h.writeTextFile, h.reveal, h.toast]) fn.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function stubBrowserDownload() {
  vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() })
  return vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
}

describe("saveExport on the web", () => {
  it("hands the file to the browser", async () => {
    const click = stubBrowserDownload()
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toEqual({ kind: "downloaded", filename: "draft.txt" })
    expect(click).toHaveBeenCalledOnce()
    expect(h.save).not.toHaveBeenCalled()
  })
})

describe("saveExport on desktop", () => {
  beforeEach(() => { h.tauri = true })

  it("asks where to save, starting in Downloads with the format's filter", async () => {
    h.save.mockResolvedValue("/home/writer/scripts/draft.fdx")
    await saveExport("draft.fdx", "<FinalDraft/>", "application/xml")
    expect(h.save).toHaveBeenCalledWith(expect.objectContaining({
      defaultPath: "/home/writer/Downloads/draft.fdx",
      filters: [{ name: "FDX", extensions: ["fdx"] }],
    }))
  })

  it("writes text and binary content to the chosen path", async () => {
    h.save.mockResolvedValue("/home/writer/out/draft.txt")
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toEqual({ kind: "saved", path: "/home/writer/out/draft.txt" })
    expect(h.writeTextFile).toHaveBeenCalledWith("/home/writer/out/draft.txt", "hello")

    const bytes = new Uint8Array([37, 80, 68, 70])
    h.save.mockResolvedValue("/home/writer/out/draft.pdf")
    await saveExport("draft.pdf", bytes, "application/pdf")
    expect(h.writeFile).toHaveBeenCalledWith("/home/writer/out/draft.pdf", bytes)
  })

  it("adds the extension when the writer types a bare name", async () => {
    h.save.mockResolvedValue("/home/writer/out/final")
    await expect(saveExport("draft.pdf", new Uint8Array([1]), "application/pdf")).resolves.toEqual({ kind: "saved", path: "/home/writer/out/final.pdf" })
    expect(h.writeFile).toHaveBeenCalledWith("/home/writer/out/final.pdf", expect.any(Uint8Array))
  })

  it("writes nothing when the writer cancels", async () => {
    h.save.mockResolvedValue(null)
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toEqual({ kind: "cancelled" })
    expect(h.writeTextFile).not.toHaveBeenCalled()
  })

  it("rejects when the write fails", async () => {
    h.save.mockResolvedValue("/read-only/draft.txt")
    h.writeTextFile.mockRejectedValue(new Error("permission denied"))
    await expect(saveExport("draft.txt", "hello", "text/plain")).rejects.toThrow("permission denied")
  })
})

describe("useExportToast", () => {
  const runExport = () => renderHook(() => useExportToast()).result.current

  it("names the saved file with a Show in folder action", async () => {
    await runExport()({ extension: "pdf", projectTitle: "Draft", run: async () => ({ kind: "saved", path: "/home/writer/out/final.pdf" }) })
    expect(h.toast).toHaveBeenCalledOnce()
    const shown = h.toast.mock.calls[0][0]
    expect(shown).toMatchObject({ title: "Saved final.pdf", description: "/home/writer/out/final.pdf" })
    expect(shown.action.props.children).toBe("Show in folder")
    shown.action.props.onClick()
    await vi.waitFor(() => expect(h.reveal).toHaveBeenCalledWith("/home/writer/out/final.pdf"))
  })

  it("says nothing when the writer cancels", async () => {
    await runExport()({ extension: "pdf", projectTitle: "Draft", run: async () => ({ kind: "cancelled" }) })
    expect(h.toast).not.toHaveBeenCalled()
  })

  it("names a web download as it was offered", async () => {
    await runExport()({ extension: "epub", projectTitle: "My Book", run: async () => ({ kind: "downloaded", filename: "my-book.epub" }) })
    expect(h.toast).toHaveBeenCalledWith({ title: "Exported", description: "Saved as my-book.epub" })
  })

  it("reports a failed save as one error, not a success", async () => {
    await runExport()({ extension: "txt", projectTitle: "Draft", run: async () => { throw new Error("permission denied") } })
    expect(h.toast).toHaveBeenCalledOnce()
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Export failed", description: "permission denied", variant: "destructive" }))
  })
})
