import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { BillingSection } from "@/components/settings/sections/billing-section"
import type { BillingStorage } from "@/lib/storage"
import type { MyBilling, SubscriptionTier } from "@/types/billing"
import { installFakeStorage } from "../helpers/fake-storage"

const tier = (id: string, name: string, monthlyPriceCents: number, perSeat = false): SubscriptionTier => ({
  id, name, slug: id, description: "", monthlyPriceCents, yearlyPriceCents: monthlyPriceCents * 10,
  displayOrder: 1, isActive: true, isPublic: true, isDefault: false, perSeat,
  limits: { maxProjects: -1, maxCollaboratorsPerProject: -1, maxAiTokensPerMonth: -1, businessWorkspaces: perSeat },
  featureBullets: [],
})

const mine = (over: Partial<MyBilling>): MyBilling => ({
  tierId: "free", tierName: "Free", priceCents: 0, status: "none", cancelAtPeriodEnd: false, billed: false, seats: 0, aiTokensPerMonth: 0,
  aiTokensUsed: 0, maxProjects: 3, maxCollaboratorsPerProject: 2, prioritySupport: false, ...over,
})

const onPro = mine({ tierId: "pro", tierName: "Pro", priceCents: 1500, status: "active", billed: true, seats: 1 })

function setup(billing: MyBilling, over: Partial<BillingStorage> = {}) {
  const fake: BillingStorage = {
    getMyBilling: vi.fn(async () => billing),
    getPublicTiers: vi.fn(async () => [tier("pro", "Pro", 1500), tier("business", "Business", 2500, true)]),
    createCheckout: vi.fn(async () => ({ checkoutUrl: "https://pay.example/x" })),
    previewPlanChange: vi.fn(async () => ({
      dueNowCents: 3528, recurringCents: 5900, currency: "USD", billingCycle: "monthly" as const, ending: false,
    })),
    changePlan: vi.fn(async () => {}),
    cancelPlan: vi.fn(async () => {}),
    resumePlan: vi.fn(async () => {}),
    ...over,
  }
  installFakeStorage({ billing: fake })
  render(<BillingSection />)
  return fake
}

describe("BillingSection", () => {
  it.each([
    ["an active plan", {}, "Renews February 1, 2027."],
    ["a plan set to end", { cancelAtPeriodEnd: true }, "Won't renew. Access ends February 1, 2027."],
    ["a failed payment", { status: "past_due" as const }, "Your last payment didn't go through. Paid features stop 14 days after it was due."],
    ["an ended plan", { tierName: "Free", priceCents: 0, status: "canceled" as const }, "Your paid plan ended February 1, 2027."],
  ])("states what happens next for %s", async (_name, over, text) => {
    setup({ ...onPro, currentPeriodEnd: "2027-02-01T12:00:00Z", ...over })
    expect(await screen.findByText(text)).toBeInTheDocument()
  })

  const assign = vi.fn()
  beforeEach(() => {
    assign.mockReset()
    vi.stubGlobal("location", { ...window.location, assign })
  })

  it("sends a free user to checkout", async () => {
    const fake = setup(mine({}))
    await userEvent.click(await screen.findByRole("button", { name: "Upgrade to Pro" }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://pay.example/x"))
    expect(fake.changePlan).not.toHaveBeenCalled()
  })

  it("changes the existing plan for a paying user instead of selling a second one", async () => {
    const fake = setup(onPro)
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Business" }))

    expect(await screen.findByText(/charged \$35\.28 now.*\$59\.00 per month/)).toBeInTheDocument()
    expect(fake.changePlan).not.toHaveBeenCalled()

    const buttons = screen.getAllByRole("button", { name: "Switch to Business", hidden: true })
    await userEvent.click(buttons[buttons.length - 1])
    await waitFor(() =>
      expect(fake.changePlan).toHaveBeenCalledWith({ tierId: "business", seats: 1, billingCycle: "monthly" }),
    )
    expect(fake.createCheckout).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByText("Switch to Business?")).not.toBeInTheDocument())
  })

  it("switches the billing cycle and nothing else", async () => {
    const fake = setup(mine({
      tierId: "business", tierName: "Business", priceCents: 2500, status: "active", seats: 3,
      billingCycle: "monthly", currentPeriodEnd: "2027-02-01T12:00:00Z",
    }))
    expect(await screen.findByText("Billed monthly. Renews February 1, 2027.")).toBeInTheDocument()
    await userEvent.click(screen.getByRole("button", { name: "Switch to yearly billing" }))
    await screen.findByText(/charged \$35\.28 now/)
    await userEvent.click(screen.getByRole("button", { name: "Switch to yearly" }))
    // No tier or seats: the server keeps the three they have.
    await waitFor(() => expect(fake.changePlan).toHaveBeenCalledWith({ billingCycle: "yearly" }))
  })

  it("compares plans at the cycle already paid for", async () => {
    const fake = setup({ ...onPro, billingCycle: "yearly" })
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Business" }))
    await waitFor(() =>
      expect(fake.previewPlanChange).toHaveBeenCalledWith({ tierId: "business", seats: 1, billingCycle: "yearly" }),
    )
  })

  it.each([
    ["the plan is ending", { cancelAtPeriodEnd: true }],
    ["a payment failed", { status: "past_due" as const }],
  ])("doesn't offer another billing cycle while %s", async (_name, over) => {
    setup({ ...onPro, billingCycle: "monthly", ...over })
    await screen.findByRole("button", { name: "Switch to Business" })
    expect(screen.queryByRole("button", { name: /billing$/ })).not.toBeInTheDocument()
  })

  it("cancels the plan only once confirmed, and can take it back", async () => {
    const plan = { ...onPro, currentPeriodEnd: "2027-02-01T12:00:00Z" }
    const fake = setup(plan)
    await userEvent.click(await screen.findByRole("button", { name: "Cancel plan" }))
    expect(screen.getByText(/You keep Pro until it ends on February 1, 2027/)).toBeInTheDocument()
    expect(fake.cancelPlan).not.toHaveBeenCalled()

    vi.mocked(fake.getMyBilling).mockResolvedValue({ ...plan, cancelAtPeriodEnd: true })
    await userEvent.click(screen.getByRole("button", { name: "Cancel plan" }))
    expect(await screen.findByText("Won't renew. Access ends February 1, 2027.")).toBeInTheDocument()
    expect(fake.cancelPlan).toHaveBeenCalledOnce()

    vi.mocked(fake.getMyBilling).mockResolvedValue(plan)
    await userEvent.click(await screen.findByRole("button", { name: "Keep plan" }))
    expect(await screen.findByText("Renews February 1, 2027.")).toBeInTheDocument()
    expect(fake.resumePlan).toHaveBeenCalledOnce()
  })

  it("keeps the dialog open and says why when cancelling fails", async () => {
    setup(onPro, { cancelPlan: vi.fn(async () => { throw new Error("Your plan has another change pending.") }) })
    await userEvent.click(await screen.findByRole("button", { name: "Cancel plan" }))
    await userEvent.click(screen.getByRole("button", { name: "Cancel plan" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("another change pending")
    expect(screen.getByRole("button", { name: "Cancel plan" })).toBeEnabled()
  })

  it.each([
    ["a failed payment", { status: "past_due" as const }, true],
    ["a lapsed plan that is still owed", { status: "past_due" as const, tierName: "Free", priceCents: 0 }, true],
    ["a plan granted by hand", { billed: false }, false],
    ["an ended plan", { status: "canceled" as const }, false],
  ])("offers cancelling for %s: %s", async (_name, over, offered) => {
    setup({ ...onPro, ...over })
    await screen.findByText("Current Plan")
    expect(screen.queryAllByRole("button", { name: "Cancel plan" })).toHaveLength(offered ? 1 : 0)
  })

  it("doesn't quote a renewal price for a plan that is ending", async () => {
    setup(onPro, {
      previewPlanChange: vi.fn(async () => ({
        dueNowCents: 3528, recurringCents: 5900, currency: "USD", billingCycle: "monthly" as const, ending: true,
      })),
    })
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Business" }))
    expect(await screen.findByText(/charged \$35\.28 now\. Your plan is still set to end/)).toBeInTheDocument()
    expect(screen.queryByText(/\$59\.00/)).not.toBeInTheDocument()
  })

  it("leaves the plan alone when the confirmation is cancelled", async () => {
    const fake = setup(onPro)
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Business" }))
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByText("Switch to Business?")).not.toBeInTheDocument())
    expect(fake.changePlan).not.toHaveBeenCalled()
  })

  it("explains why a change can't go ahead and keeps confirm disabled", async () => {
    setup(onPro, {
      previewPlanChange: vi.fn(async () => {
        throw new Error("Your last payment didn't go through.")
      }),
    })
    await userEvent.click(await screen.findByRole("button", { name: "Switch to Business" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("didn't go through")
    const buttons = screen.getAllByRole("button", { name: "Switch to Business", hidden: true })
    expect(buttons[buttons.length - 1]).toBeDisabled()
  })
})
