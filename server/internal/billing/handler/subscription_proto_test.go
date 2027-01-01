package handler

import (
	"testing"

	"inkwell/server/internal/billing/domain"
)

// Settings offers the other billing cycle based on these fields.
func TestSubscriptionToProtoCarriesRenewalDetails(t *testing.T) {
	got := subscriptionToProto(&domain.UserSubscription{BillingCycle: "yearly", CancelAtPeriodEnd: true, Quantity: 3})
	if got.GetBillingCycle() != "yearly" || !got.GetCancelAtPeriodEnd() || got.GetQuantity() != 3 {
		t.Errorf("got cycle %q, ending %v, seats %d", got.GetBillingCycle(), got.GetCancelAtPeriodEnd(), got.GetQuantity())
	}
}
