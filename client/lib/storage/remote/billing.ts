import { apiClient } from "@/lib/api"

import type { BillingStorage, CheckoutSession, MyBilling, PlanChangePreview, SubscriptionTier } from "@/lib/storage"

// ─── Billing (current user) ────────────────────────────────────────────────

export const billing: BillingStorage = {
  getMyBilling: () => apiClient<MyBilling>("billing/me"),
  getPublicTiers: () => apiClient<SubscriptionTier[]>("billing/tiers"),
  createCheckout: (tierId, seats, billingCycle) =>
    apiClient<CheckoutSession>("billing/checkout", { method: "POST", body: { tierId, seats, billingCycle } }),
  previewPlanChange: (change) =>
    apiClient<PlanChangePreview>("billing/plan/preview", { method: "POST", body: change }),
  changePlan: (change) => apiClient<void>("billing/plan", { method: "POST", body: change }),
  cancelPlan: () => apiClient<void>("billing/plan/cancel", { method: "POST" }),
  resumePlan: () => apiClient<void>("billing/plan/resume", { method: "POST" }),
}
