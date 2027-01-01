import type { MyBilling, SubscriptionTier } from "@/types/billing"

// ─── Billing (current user) ────────────────────────────────────────────────

/**
 * Current-user billing reads — the signed-in account's own tier and the public
 * plan list shown in Settings → Billing. Distinct from {@link AdminBillingStorage},
 * which is the operator-facing tier/subscription management surface.
 *
 * Remote-only in practice: the desktop build has no hosted account, so its
 * implementation reports the default Free tier and an empty plan list.
 */
export interface BillingStorage {
  /** The signed-in user's effective tier and subscription status. */
  getMyBilling(): Promise<MyBilling>
  /** Active, public tiers for the plan comparison, lowest display order first. */
  getPublicTiers(): Promise<SubscriptionTier[]>
  /**
   * Starts a hosted checkout for a tier and resolves the URL to redirect the
   * user to. seats applies to per-seat tiers (Business) and is ignored by flat
   * tiers; billingCycle defaults to monthly. Throws `ApiError` with code `FAILED_PRECONDITION` when no payment
   * gateway is configured yet (checkout not available), and `ALREADY_EXISTS` when
   * the user already has a paid plan: use {@link changePlan}. Not supported on desktop.
   */
  createCheckout(tierId: string, seats?: number, billingCycle?: "monthly" | "yearly"): Promise<CheckoutSession>
  /** Prices a change to the user's existing paid plan without applying it. */
  previewPlanChange(change: PlanChange): Promise<PlanChangePreview>
  /** Changes the user's existing paid plan, charging or crediting the difference now. */
  changePlan(change: PlanChange): Promise<void>
  /** Stops the plan renewing. It stays active until the current period ends. */
  cancelPlan(): Promise<void>
  /** Withdraws a cancellation before it takes effect, so the plan renews again. */
  resumePlan(): Promise<void>
}

/** A change to an existing subscription. Omitted fields keep their current value. */
export interface PlanChange {
  tierId?: string
  seats?: number
  billingCycle?: "monthly" | "yearly"
}

/** What a {@link PlanChange} costs, in minor units including tax. */
export interface PlanChangePreview {
  /** Charged immediately; negative when the customer is credited. */
  dueNowCents: number
  /** Charged on each later renewal. */
  recurringCents: number
  currency: string
  billingCycle: "monthly" | "yearly"
  /** The plan is already set to end this period, so recurringCents never applies. */
  ending: boolean
  /** False when the change involves no payment, as on a server without billing. */
  billed?: boolean
}

/** The result of starting a checkout — the hosted payment URL to navigate to. */
export interface CheckoutSession {
  checkoutUrl: string
}
