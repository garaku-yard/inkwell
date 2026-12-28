import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Drop = { payload: { paths: string[]; position: { x: number; y: number } } }
const h = vi.hoisted(() => ({
  create: vi.fn(), save: vi.fn(), toast: vi.fn(), readFile: vi.fn(), listen: vi.fn(), unlisten: vi.fn(), tauri: true,
}))
vi.mock("@/services/beat", () => ({ createBeat: h.create, saveBeatPicture: h.save, updateBeat: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => h.tauri }))
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ listen: h.listen }) }))
vi.mock("@tauri-apps/plugin-fs", () => ({ readFile: h.readFile }))

import { pictureInDrop } from "@/components/beat-board/droppedPicture"
import { useBeatImageUpload } from "@/components/beat-board/useBeatImageUpload"
import type { Beat } from "@/services/beat"

/** A board shown at 300,200, scrolled down by 100. */
function board() {
  const scroller = document.createElement("div")
  const surface = scroller.appendChild(document.createElement("div"))
  scroller.getBoundingClientRect = () => new DOMRect(300, 200, 900, 600)
  surface.getBoundingClientRect = () => new DOMRect(300, 100, 2000, 2000)
  return { current: surface }
}

async function openBoard() {
  const setBeats = vi.fn()
  const surfaceRef = board()
  const hook = renderHook(({ beats }) =>
    useBeatImageUpload({ projectId: "p", beats, setBeats, surfaceRef, snapToGrid: (v) => v }), { initialProps: { beats: [] as Beat[] } })
  if (h.tauri) await waitFor(() => expect(h.listen).toHaveBeenCalled())
  const drop = (paths: string[], x: number, y: number) =>
    act(async () => (h.listen.mock.calls[0][1] as (event: Drop) => void)({ payload: { paths, position: { x, y } } }))
  return { ...hook, setBeats, drop }
}

describe("a picture dropped on the board in the desktop app", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.tauri = true
    h.listen.mockResolvedValue(h.unlisten)
    h.readFile.mockResolvedValue(new Uint8Array([1]))
    h.save.mockResolvedValue("data:pic")
    h.create.mockResolvedValue({ id: "new" })
  })
  afterEach(() => vi.unstubAllGlobals())

  it("becomes a beat where it was dropped", async () => {
    const { drop, setBeats } = await openBoard()
    await drop(["/home/w/notes.txt", "/home/w/Ship.PNG"], 400, 300)
    await waitFor(() => expect(setBeats).toHaveBeenCalled())
    expect(h.readFile).toHaveBeenCalledWith("/home/w/Ship.PNG")
    expect(h.save.mock.calls[0][0]).toMatchObject({ name: "Ship.PNG", type: "image/png" })
    expect(h.create).toHaveBeenCalledWith("p", expect.objectContaining({ imageUrl: "data:pic", position: { x: 100, y: 200 } }))
  })

  it("is ignored outside the board, and so are other files", async () => {
    const { drop } = await openBoard()
    await drop(["/a.png"], 100, 300)
    await drop(["/a.txt"], 400, 300)
    expect(h.readFile).not.toHaveBeenCalled()
    expect(h.toast).not.toHaveBeenCalled()
  })

  it("tells the writer when it can't be read", async () => {
    h.readFile.mockRejectedValue(new Error("no"))
    const { drop } = await openBoard()
    await drop(["/a.png"], 400, 300)
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })))
    expect(h.create).not.toHaveBeenCalled()
  })

  it("is listened for once, until the board closes", async () => {
    const { rerender, unmount } = await openBoard()
    rerender({ beats: [{ id: "b" } as Beat] })
    expect(h.listen).toHaveBeenCalledTimes(1)
    await act(async () => {})
    unmount()
    expect(h.unlisten).toHaveBeenCalledTimes(1)
  })

  it("isn't listened for on the web", async () => {
    h.tauri = false
    await openBoard()
    await act(async () => {})
    expect(h.listen).not.toHaveBeenCalled()
  })

  it.each([
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "C:\\Pictures\\a.jpg", 200],
    ["Mozilla/5.0 (X11; Linux x86_64)", "/home/w/a.jpg", 400],
  ])("lands under the pointer on a scaled screen: %s", (userAgent, path, clientX) => {
    vi.stubGlobal("navigator", { userAgent })
    vi.stubGlobal("devicePixelRatio", 2)
    expect(pictureInDrop({ paths: [path], position: { x: 400, y: 400 } })).toMatchObject({ clientX, clientY: clientX })
  })
})
