import { useState } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

function RemoveDialog({ onRemove, busy }: { onRemove: () => void; busy?: boolean }) {
  const [open, setOpen] = useState(true)
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent>
        <AlertDialogTitle>Remove member?</AlertDialogTitle>
        <AlertDialogDescription>They can be re-invited later.</AlertDialogDescription>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={onRemove}>Remove</AlertDialogAction>
      </AlertDialogContent>
    </AlertDialog>
  )
}

describe("AlertDialogCancel", () => {
  it("closes the dialog without running the action", async () => {
    const onRemove = vi.fn()
    render(<RemoveDialog onRemove={onRemove} />)
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByText("Remove member?")).not.toBeInTheDocument())
    expect(onRemove).not.toHaveBeenCalled()
  })

  it("does nothing while disabled", () => {
    render(<RemoveDialog onRemove={vi.fn()} busy />)
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(screen.getByText("Remove member?")).toBeInTheDocument()
  })
})
