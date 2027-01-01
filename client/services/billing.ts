/** Current-user billing service — thin wrappers around the Storage abstraction.
 *  Reads the signed-in account's own tier and the public plan list. The
 *  operator-facing tier/subscription management lives in `admin-billing.ts`. */
import { getStorage } from "@/lib/storage"
import type { CheckoutSession, PlanChange, PlanChangePreview } from "@/lib/storage"
import type { MyBilling, SubscriptionTier } from "@/types/billing"

/** The signed-in user's effective tier and subscription status. Always resolves
 *  a tier (the default Free tier when there is no subscription). */
export const getMyBilling = (): Promise<MyBilling> => getStorage().billing.getMyBilling()

/** Active, public tiers for the Settings → Billing plan comparison. */
export const getPublicTiers = (): Promise<SubscriptionTier[]> =>
  getStorage().billing.getPublicTiers()

/** Starts a hosted checkout for a tier, returning the URL to redirect to. seats
 *  applies to per-seat tiers (Business); billingCycle defaults to monthly. Throws when no payment gateway is
 *  configured (checkout not available). */
export const createCheckout = (tierId: string, seats?: number, billingCycle?: "monthly" | "yearly"): Promise<CheckoutSession> =>
  getStorage().billing.createCheckout(tierId, seats, billingCycle)

/** Prices a change to the user's existing paid plan without applying it. */
export const previewPlanChange = (change: PlanChange): Promise<PlanChangePreview> =>
  getStorage().billing.previewPlanChange(change)

/** Changes the user's existing paid plan, charging or crediting the difference now. */
export const changePlan = (change: PlanChange): Promise<void> => getStorage().billing.changePlan(change)

/** Stops the user's plan renewing. They keep it until the current period ends. */
export const cancelPlan = (): Promise<void> => getStorage().billing.cancelPlan()

/** Withdraws a cancellation before it takes effect, so the plan renews again. */
export const resumePlan = (): Promise<void> => getStorage().billing.resumePlan()
