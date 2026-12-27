import { act, render, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ save: vi.fn(), update: vi.fn(), toast: vi.fn() }))
vi.mock("@/services/beat", () => ({ createBeat: vi.fn(), saveBeatPicture: h.save, updateBeat: h.update }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }) }))
vi.mock("@/lib/api", () => ({ getApiBaseUrl: () => "https://server", apiClient: vi.fn(), getAuthToken: () => null }))

import { BeatCard, type BeatCardActions } from "@/components/beat-board/BeatCard"
import { createDragPreview } from "@/components/beat-board/dragPreview"
import { useBeatImageUpload } from "@/components/beat-board/useBeatImageUpload"
import { fitPicture } from "@/lib/photo"
import { beatBoard } from "@/lib/storage/local/beat-board"
import { listBeats } from "@/lib/storage/local/tools/project-structure"
import type { Beat } from "@/services/beat"

const beat = { id: "b", title: "Beat", description: "", color: "#ffffff", position: { x: 0, y: 0 }, width: 250, height: 150 } as Beat

/** Runs the menu's Upload Image and picks a file in the window it opens. */
async function choosePicture(setBeats: (update: unknown) => void) {
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [new File(["x"], "a.png", { type: "image/png" })] })
    this.dispatchEvent(new Event("change"))
  })
  const { result } = renderHook(() =>
    useBeatImageUpload({ projectId: "p", beats: [beat], setBeats: setBeats as never, surfaceRef: { current: null }, snapToGrid: (v) => v }),
  )
  await act(async () => result.current.uploadImageForBeat("b"))
  click.mockRestore()
}

describe("beat pictures", () => {
  beforeEach(() => vi.clearAllMocks())

  it("are kept on this device by the desktop app, without a server", async () => {
    const fetch = vi.spyOn(globalThis, "fetch")
    expect(await beatBoard.savePicture(new Blob(["x"], { type: "image/jpeg" }))).toBe("data:image/jpeg;base64,eA==")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("are saved on the beat, then shown", async () => {
    h.save.mockResolvedValue("data:pic")
    const setBeats = vi.fn()
    await choosePicture(setBeats)
    await waitFor(() => expect(setBeats).toHaveBeenCalled())
    expect(h.update).toHaveBeenCalledWith("b", { imageUrl: "data:pic" })
    expect(setBeats.mock.calls[0][0]([beat])[0].imageUrl).toBe("data:pic")
  })

  it("tell the writer when they can't be added", async () => {
    h.save.mockRejectedValue(new Error("no"))
    const setBeats = vi.fn()
    await choosePicture(setBeats)
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })))
    expect(setBeats).not.toHaveBeenCalled()
  })

  it.each([
    ["data:image/jpeg;base64,eA==", "data:image/jpeg;base64,eA=="],
    ["/uploads/a.jpg", "https://server/uploads/a.jpg"],
    ["https://elsewhere/a.jpg", "https://elsewhere/a.jpg"],
  ])("show %s from the right place", (imageUrl, src) => {
    const { container } = render(
      <BeatCard beat={{ ...beat, imageUrl }} look="cards" editingField={null} colorPickerOpen={false} isDragged={false}
        isMoving={false} isResizing={false} dragPreview={createDragPreview()} actions={{} as BeatCardActions} />,
    )
    expect(container.querySelector("img")?.getAttribute("src")).toBe(src)
    // Nothing laid over the picture to darken it.
    expect(container.querySelector("img")?.nextElementSibling).toBeNull()
  })

  it("aren't sent to an agent that lists the beats", async () => {
    vi.spyOn(beatBoard, "getBoard").mockResolvedValue({ beats: [{ ...beat, imageUrl: "data:long" }, beat], connections: [], lanes: [], outlineItems: [], drawings: [] })
    const listed = JSON.parse((await listBeats.run({}, { projectId: "p" } as Parameters<typeof listBeats.run>[1])) as string)
    expect(listed[0]).toEqual({ ...beat, hasPicture: true })
    expect(listed[1]).toEqual(beat)
  })

  it("fit inside 1024px without being enlarged", () => {
    expect(fitPicture(4000, 3000)).toEqual({ width: 1024, height: 768 })
    expect(fitPicture(300, 200)).toEqual({ width: 300, height: 200 })
  })
})
