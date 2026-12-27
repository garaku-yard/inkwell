import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { RenameProjectDialog } from "@/components/rename-project-dialog"

const description = "What is true in the world, what the game shows, and what is still yours to decide."

function open() {
  const onConfirm = vi.fn()
  render(<RenameProjectDialog open onOpenChange={() => {}} onConfirm={onConfirm} projectName="Lore" projectDescription={description} />)
  return onConfirm
}

describe("rename project dialog", () => {
  it("keeps the description when only the name changes", async () => {
    const user = userEvent.setup()
    const onConfirm = open()
    const name = screen.getByRole("textbox", { name: "Project Name" })
    await user.clear(name)
    await user.type(name, "World")
    await user.click(screen.getByRole("button", { name: "Save Changes" }))
    expect(onConfirm).toHaveBeenCalledWith("World", description)
  })

  it("offers the description as text, not a list of film types", async () => {
    const user = userEvent.setup()
    const onConfirm = open()
    expect(screen.queryByRole("combobox")).toBeNull()
    const field = screen.getByRole("textbox", { name: "Description" })
    expect(field).toHaveValue(description)
    await user.clear(field)
    await user.click(screen.getByRole("button", { name: "Save Changes" }))
    expect(onConfirm).toHaveBeenCalledWith("Lore", "")
  })
})
