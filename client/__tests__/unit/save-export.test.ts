import { beforeEach, describe, expect, it, vi } from "vitest"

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
vi.mock("@/hooks/use-toast", () => ({ toast: h.toast }))

import { saveExport } from "@/lib/export/save-file"

beforeEach(() => {
  h.tauri = false
  for (const fn of [h.save, h.writeFile, h.writeTextFile, h.reveal, h.toast]) fn.mockReset()
})

describe("saveExport on the web", () => {
  it("downloads through the browser and shows no toast", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {})
    URL.createObjectURL = vi.fn(() => "blob:x")
    URL.revokeObjectURL = vi.fn()
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toBeNull()
    expect(click).toHaveBeenCalledOnce()
    expect(h.save).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
    click.mockRestore()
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

  it("writes text and binary content to the chosen path and says where", async () => {
    h.save.mockResolvedValue("/home/writer/out/draft.txt")
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toBe("/home/writer/out/draft.txt")
    expect(h.writeTextFile).toHaveBeenCalledWith("/home/writer/out/draft.txt", "hello")

    const bytes = new Uint8Array([37, 80, 68, 70])
    h.save.mockResolvedValue("/home/writer/out/draft.pdf")
    await saveExport("draft.pdf", bytes, "application/pdf")
    expect(h.writeFile).toHaveBeenCalledWith("/home/writer/out/draft.pdf", bytes)

    expect(h.toast).toHaveBeenLastCalledWith(expect.objectContaining({
      title: "Saved draft.pdf",
      description: "/home/writer/out/draft.pdf",
    }))
  })

  it("the toast's action shows the file in its folder", async () => {
    h.save.mockResolvedValue("/home/writer/out/draft.pdf")
    await saveExport("draft.pdf", new Uint8Array([1]), "application/pdf")
    const action = h.toast.mock.calls[0][0].action
    expect(action.props.children).toBe("Show in folder")
    action.props.onClick()
    await vi.waitFor(() => expect(h.reveal).toHaveBeenCalledWith("/home/writer/out/draft.pdf"))
  })

  it("writes nothing and stays quiet when the writer cancels", async () => {
    h.save.mockResolvedValue(null)
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toBeNull()
    expect(h.writeTextFile).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it("reports a failed write instead of rejecting", async () => {
    h.save.mockResolvedValue("/read-only/draft.txt")
    h.writeTextFile.mockRejectedValue(new Error("permission denied"))
    await expect(saveExport("draft.txt", "hello", "text/plain")).resolves.toBeNull()
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({
      title: "Couldn't save draft.txt",
      variant: "destructive",
    }))
  })
})
