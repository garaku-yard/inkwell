import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({ squarePhoto: vi.fn(), toast: vi.fn() }))
vi.mock("@/lib/photo", async (original) => ({ ...(await original<object>()), squarePhoto: h.squarePhoto }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: h.toast }) }))

import { PhotoField } from "@/components/workspace/settings/PhotoField"
import { squareCrop } from "@/lib/photo"

const file = new File(["x"], "logo.png", { type: "image/png" })

describe("photo field", () => {
  beforeEach(() => vi.clearAllMocks())

  it("saves the shrunk picture, not the original", async () => {
    h.squarePhoto.mockResolvedValue("data:small")
    const onSave = vi.fn(async () => {})
    render(<PhotoField photo={undefined} name="Garaku Yard" onSave={onSave} />)
    expect(screen.getByText("GY")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull()
    await userEvent.upload(screen.getByLabelText("Photo"), file)
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("data:small"))
  })

  it("removes the photo by saving an empty one", async () => {
    const onSave = vi.fn(async () => {})
    render(<PhotoField photo="data:old" name="Garaku Yard" onSave={onSave} />)
    await userEvent.click(screen.getByRole("button", { name: "Remove" }))
    expect(onSave).toHaveBeenCalledWith("")
  })

  it("says so, and saves nothing, when the file isn't a picture it can read", async () => {
    h.squarePhoto.mockRejectedValue(new Error("bad"))
    const onSave = vi.fn(async () => {})
    render(<PhotoField photo={undefined} name="Garaku Yard" onSave={onSave} />)
    await userEvent.upload(screen.getByLabelText("Photo"), file)
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })))
    expect(onSave).not.toHaveBeenCalled()
  })

  it("only shows the photo to members who can't change it", () => {
    render(<PhotoField photo="data:old" name="Garaku Yard" onSave={vi.fn()} readOnly />)
    expect(screen.getByRole("img", { name: "Garaku Yard" })).toBeInTheDocument()
    expect(screen.queryByRole("button")).toBeNull()
  })
})

describe("squareCrop", () => {
  it("cuts the middle out and never enlarges", () => {
    expect(squareCrop(4000, 3000)).toEqual({ x: 500, y: 0, side: 3000, size: 256 })
    expect(squareCrop(100, 180)).toEqual({ x: 0, y: 40, side: 100, size: 100 })
  })
})
