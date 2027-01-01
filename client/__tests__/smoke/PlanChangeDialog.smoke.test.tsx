import { describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { PlanChangeDialog } from "@/components/shared/PlanChangeDialog"
import type { PlanChangePreview } from "@/lib/storage"

const quote: PlanChangePreview = {
  billed: true, dueNowCents: 29500, recurringCents: 88500, currency: "USD", billingCycle: "yearly", ending: false,
}

function setup(preview: () => Promise<PlanChangePreview>, apply = vi.fn(async () => {})) {
  const onClose = vi.fn()
  render(<PlanChangeDialog title="Add a seat?" confirmLabel="Add seat" preview={preview} apply={apply} onClose={onClose} />)
  return { apply, onClose, confirm: screen.getByRole("button", { name: "Add seat" }) }
}

describe("PlanChangeDialog", () => {
  it("can't be confirmed until the cost is known", async () => {
    let resolve!: (p: PlanChangePreview) => void
    const { apply, onClose, confirm } = setup(() => new Promise((r) => (resolve = r)))
    expect(confirm).toBeDisabled()

    resolve(quote)
    expect(await screen.findByText(/charged \$295\.00 now.*\$885\.00 per year/)).toBeInTheDocument()
    expect(apply).not.toHaveBeenCalled()

    await userEvent.click(confirm)
    expect(apply).toHaveBeenCalledOnce()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it("describes a credit when seats are removed", async () => {
    setup(async () => ({ ...quote, dueNowCents: -2950 }))
    expect(await screen.findByText(/\$29\.50 in credit/)).toBeInTheDocument()
  })

  it("says so when no payment is involved", async () => {
    const { confirm } = setup(async () => ({ ...quote, billed: false, currency: "" }))
    expect(await screen.findByText("This won't change your bill.")).toBeInTheDocument()
    expect(confirm).toBeEnabled()
  })

  it("stays open with the reason when the change is refused", async () => {
    const { onClose, confirm } = setup(async () => quote, vi.fn(async () => {
      throw new Error("Your payment was declined, so your plan hasn't changed.")
    }))
    await screen.findByText(/charged/)
    await userEvent.click(confirm)
    expect(await screen.findByRole("alert")).toHaveTextContent("declined")
    expect(onClose).not.toHaveBeenCalled()
  })
})
