package service

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	"inkwell/server/internal/billing/domain"
	"inkwell/server/internal/billing/repository"
	"inkwell/server/pkg/paddle"
)

// fakeRepo embeds the repository interface so unused methods panic if reached;
// the checkout/sync paths need GetTierByID and GetSubscriptionByUserID.
type fakeRepo struct {
	repository.BillingRepository
	tier      *domain.SubscriptionTier
	tierErr   error
	sub       *domain.UserSubscription
	subErr    error
	totals    map[uuid.UUID]map[string]int64
	totalsErr error
	monthly   map[uuid.UUID]map[string]int64
}

func (f *fakeRepo) GetTierByID(_ context.Context, _ uuid.UUID) (*domain.SubscriptionTier, error) {
	return f.tier, f.tierErr
}

func (f *fakeRepo) ListUsageTotalsBatch(_ context.Context, _ []uuid.UUID) (map[uuid.UUID]map[string]int64, error) {
	return f.totals, f.totalsErr
}

func (f *fakeRepo) GetMonthlyUsageBatch(_ context.Context, _ []uuid.UUID, _ []string) (map[uuid.UUID]map[string]int64, error) {
	return f.monthly, nil
}

func (f *fakeRepo) GetSubscriptionByUserID(_ context.Context, _ uuid.UUID) (*domain.UserSubscription, error) {
	if f.subErr != nil {
		return nil, f.subErr
	}
	return f.sub, nil
}

// fakeUpdater records the gateway seat-update call.
type fakeUpdater struct {
	gotSub   string
	gotPrice string
	gotQty   int
	err      error

	gotRenewal string // "cancel sub_x" or "resume sub_x"

	gotChange *paddle.SubscriptionChange
	preview   *paddle.ChangePreview
}

func (f *fakeUpdater) ChangeSubscription(_ context.Context, change paddle.SubscriptionChange) (*paddle.Subscription, error) {
	f.gotChange = &change
	return nil, f.err
}

func (f *fakeUpdater) PreviewSubscriptionChange(_ context.Context, change paddle.SubscriptionChange) (*paddle.ChangePreview, error) {
	f.gotChange = &change
	return f.preview, f.err
}

func (f *fakeUpdater) UpdateSubscriptionQuantity(_ context.Context, subID, priceID string, qty int) error {
	f.gotSub, f.gotPrice, f.gotQty = subID, priceID, qty
	return f.err
}

func (f *fakeUpdater) CancelSubscription(_ context.Context, subID string) (*paddle.Subscription, error) {
	f.gotRenewal = "cancel " + subID
	return nil, f.err
}

func (f *fakeUpdater) ResumeSubscription(_ context.Context, subID string) (*paddle.Subscription, error) {
	f.gotRenewal = "resume " + subID
	return nil, f.err
}

func (f *fakeUpdater) EndSubscription(_ context.Context, subID string) error {
	f.gotRenewal = "end " + subID
	return f.err
}

// fakeCheckout records what CreateCheckout was called with.
type fakeCheckout struct {
	gotPrice string
	gotQty   int
	gotData  map[string]string
	url      string
	err      error
}

func (f *fakeCheckout) CreateCheckout(_ context.Context, priceID string, quantity int, customData map[string]string) (string, error) {
	f.gotPrice, f.gotQty, f.gotData = priceID, quantity, customData
	return f.url, f.err
}

func newSvc(repo repository.BillingRepository, payment PaymentConfig) *billingService {
	return &billingService{repo: repo, payment: payment}
}

func TestCreateCheckout(t *testing.T) {
	userID, tierID := uuid.New(), uuid.New()
	proTier := &domain.SubscriptionTier{ID: tierID, Slug: "pro"}
	bizTier := &domain.SubscriptionTier{ID: tierID, Slug: "business", PerSeat: true}

	t.Run("not configured", func(t *testing.T) {
		s := newSvc(&fakeRepo{tier: proTier}, PaymentConfig{}) // Checkout nil
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 1, "monthly"); !errors.Is(err, domain.ErrGatewayNotConfigured) {
			t.Fatalf("err = %v, want ErrGatewayNotConfigured", err)
		}
	})

	t.Run("price not mapped", func(t *testing.T) {
		s := newSvc(&fakeRepo{tier: proTier}, PaymentConfig{
			Checkout: &fakeCheckout{},
			PriceMap: map[string]string{"business": "pri_biz"}, // no "pro"
		})
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 1, "monthly"); !errors.Is(err, domain.ErrPriceNotConfigured) {
			t.Fatalf("err = %v, want ErrPriceNotConfigured", err)
		}
	})

	t.Run("flat tier ignores seat quantity", func(t *testing.T) {
		fc := &fakeCheckout{url: "https://pay.paddle.com/abc"}
		s := newSvc(&fakeRepo{tier: proTier}, PaymentConfig{
			Checkout: fc,
			PriceMap: map[string]string{"pro": "pri_pro"},
		})
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 5, "monthly"); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if fc.gotPrice != "pri_pro" {
			t.Errorf("price = %q, want pri_pro", fc.gotPrice)
		}
		if fc.gotQty != 1 {
			t.Errorf("flat tier quantity = %d, want 1", fc.gotQty)
		}
		if fc.gotData["user_id"] != userID.String() || fc.gotData["tier_id"] != tierID.String() {
			t.Errorf("custom data not stamped: %+v", fc.gotData)
		}
		if fc.gotData["billing_cycle"] != "monthly" {
			t.Errorf("billing cycle not stamped: %+v", fc.gotData)
		}
	})

	t.Run("per-seat tier honours seat quantity", func(t *testing.T) {
		fc := &fakeCheckout{url: "https://pay.paddle.com/biz"}
		s := newSvc(&fakeRepo{tier: bizTier}, PaymentConfig{
			Checkout: fc,
			PriceMap: map[string]string{"business": "pri_biz"},
		})
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 5, "monthly"); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if fc.gotQty != 5 {
			t.Errorf("per-seat quantity = %d, want 5", fc.gotQty)
		}
	})

	t.Run("yearly cycle selects yearly price", func(t *testing.T) {
		fc := &fakeCheckout{url: "https://pay.paddle.com/annual"}
		s := newSvc(&fakeRepo{tier: proTier}, PaymentConfig{
			Checkout: fc,
			PriceMap: map[string]string{"pro:monthly": "pri_month", "pro:yearly": "pri_year"},
		})
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 1, "yearly"); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if fc.gotPrice != "pri_year" || fc.gotData["billing_cycle"] != "yearly" {
			t.Errorf("yearly checkout = price %q data %+v", fc.gotPrice, fc.gotData)
		}
	})

	t.Run("invalid cycle rejected", func(t *testing.T) {
		s := newSvc(&fakeRepo{tier: proTier}, PaymentConfig{Checkout: &fakeCheckout{}})
		if _, err := s.CreateCheckout(context.Background(), userID, tierID, 1, "weekly"); !errors.Is(err, domain.ErrInvalidBillingCycle) {
			t.Fatalf("err = %v, want ErrInvalidBillingCycle", err)
		}
	})
}

// A checkout always starts a new subscription, so it must never open for someone
// who is already being billed.
func TestCreateCheckoutExistingSubscription(t *testing.T) {
	for name, tc := range map[string]struct {
		sub  *domain.UserSubscription
		err  error
		want error
	}{
		"active":             {sub: &domain.UserSubscription{Status: "active", ExternalSubscriptionID: "sub_x"}, want: domain.ErrSubscriptionAlreadyExists},
		"trialing":           {sub: &domain.UserSubscription{Status: "trialing", ExternalSubscriptionID: "sub_x"}, want: domain.ErrSubscriptionAlreadyExists},
		"past due":           {sub: &domain.UserSubscription{Status: "past_due", ExternalSubscriptionID: "sub_x"}, want: domain.ErrSubscriptionPastDue},
		"canceled may rebuy": {sub: &domain.UserSubscription{Status: "canceled", ExternalSubscriptionID: "sub_x"}},
		"granted by hand":    {sub: &domain.UserSubscription{Status: "active"}},
		"none":               {err: domain.ErrSubscriptionNotFound},
	} {
		t.Run(name, func(t *testing.T) {
			fc := &fakeCheckout{url: "https://pay.paddle.com/x"}
			s := newSvc(&fakeRepo{tier: &domain.SubscriptionTier{Slug: "pro"}, sub: tc.sub, subErr: tc.err},
				PaymentConfig{Checkout: fc, PriceMap: map[string]string{"pro": "pri_pro"}})
			_, err := s.CreateCheckout(context.Background(), uuid.New(), uuid.New(), 1, "monthly")
			if !errors.Is(err, tc.want) {
				t.Fatalf("err = %v, want %v", err, tc.want)
			}
			if opened := fc.gotPrice != ""; opened != (tc.want == nil) {
				t.Errorf("checkout opened = %v", opened)
			}
		})
	}

	t.Run("lookup failure blocks checkout", func(t *testing.T) {
		fc := &fakeCheckout{}
		s := newSvc(&fakeRepo{tier: &domain.SubscriptionTier{Slug: "pro"}, subErr: errors.New("db down")},
			PaymentConfig{Checkout: fc, PriceMap: map[string]string{"pro": "pri_pro"}})
		if _, err := s.CreateCheckout(context.Background(), uuid.New(), uuid.New(), 1, "monthly"); err == nil || fc.gotPrice != "" {
			t.Fatalf("err = %v, price = %q; want an error and no checkout", err, fc.gotPrice)
		}
	})
}

func TestPlanChange(t *testing.T) {
	userID, proID, bizID := uuid.New(), uuid.New(), uuid.New()
	prices := map[string]string{
		"pro": "pri_pro_m", "pro:yearly": "pri_pro_y",
		"business:monthly": "pri_biz_m", "business:yearly": "pri_biz_y",
	}
	pro := &domain.SubscriptionTier{ID: proID, Slug: "pro"}
	biz := &domain.SubscriptionTier{ID: bizID, Slug: "business", PerSeat: true}
	proSub := domain.UserSubscription{Status: "active", ExternalSubscriptionID: "sub_x", TierID: proID, Quantity: 1, BillingCycle: "monthly"}
	bizSub := domain.UserSubscription{Status: "active", ExternalSubscriptionID: "sub_x", TierID: bizID, Quantity: 3, BillingCycle: "yearly"}
	with := func(s domain.UserSubscription, status, ext string) domain.UserSubscription {
		s.Status, s.ExternalSubscriptionID = status, ext
		return s
	}

	for name, tc := range map[string]struct {
		sub       domain.UserSubscription
		tier      *domain.SubscriptionTier
		change    domain.PlanChange
		wantPrice string
		wantQty   int
		wantErr   error
	}{
		"upgrade keeps the cycle":        {sub: proSub, tier: biz, change: domain.PlanChange{TierID: bizID, Quantity: 2}, wantPrice: "pri_biz_m", wantQty: 2},
		"upgrade with a new cycle":       {sub: proSub, tier: biz, change: domain.PlanChange{TierID: bizID, BillingCycle: "yearly"}, wantPrice: "pri_biz_y", wantQty: 1},
		"downgrade drops to one seat":    {sub: bizSub, tier: pro, change: domain.PlanChange{TierID: proID, Quantity: 3}, wantPrice: "pri_pro_y", wantQty: 1},
		"seats only":                     {sub: bizSub, tier: biz, change: domain.PlanChange{Quantity: 4}, wantPrice: "pri_biz_y", wantQty: 4},
		"cycle only keeps seats":         {sub: bizSub, tier: biz, change: domain.PlanChange{BillingCycle: "monthly"}, wantPrice: "pri_biz_m", wantQty: 3},
		"unchanged":                      {sub: bizSub, tier: biz, change: domain.PlanChange{TierID: bizID}, wantErr: domain.ErrPlanUnchanged},
		"invalid cycle":                  {sub: proSub, tier: biz, change: domain.PlanChange{BillingCycle: "weekly"}, wantErr: domain.ErrInvalidBillingCycle},
		"past due":                       {sub: with(proSub, "past_due", "sub_x"), tier: biz, change: domain.PlanChange{TierID: bizID}, wantErr: domain.ErrSubscriptionPastDue},
		"canceled has nothing to change": {sub: with(proSub, "canceled", "sub_x"), tier: biz, change: domain.PlanChange{TierID: bizID}, wantErr: domain.ErrSubscriptionNotFound},
		"granted by hand":                {sub: with(proSub, "active", ""), tier: biz, change: domain.PlanChange{TierID: bizID}, wantErr: domain.ErrSubscriptionNotFound},
	} {
		t.Run(name, func(t *testing.T) {
			up := &fakeUpdater{preview: &paddle.ChangePreview{DueNow: 10028, Recurring: 11800, Currency: "USD"}}
			s := newSvc(&fakeRepo{tier: tc.tier, sub: &tc.sub}, PaymentConfig{Updater: up, PriceMap: prices})
			got, err := s.PreviewPlanChange(context.Background(), userID, tc.change)
			if !errors.Is(err, tc.wantErr) {
				t.Fatalf("err = %v, want %v", err, tc.wantErr)
			}
			if tc.wantErr != nil {
				if up.gotChange != nil {
					t.Error("gateway called for a rejected change")
				}
				return
			}
			c := up.gotChange
			if c.SubscriptionID != "sub_x" || c.PriceID != tc.wantPrice || c.Quantity != tc.wantQty {
				t.Errorf("change = %+v, want price %s qty %d", c, tc.wantPrice, tc.wantQty)
			}
			// The webhook attributes the subscription from this, so it has to name
			// the new tier.
			if c.CustomData["user_id"] != userID.String() || c.CustomData["tier_id"] != tc.tier.ID.String() || c.CustomData["billing_cycle"] != got.BillingCycle {
				t.Errorf("custom data = %+v", c.CustomData)
			}
			if got.DueNowCents != 10028 || got.RecurringCents != 11800 || got.Currency != "USD" {
				t.Errorf("preview = %+v", got)
			}
		})
	}

	t.Run("preview says when the plan is already ending", func(t *testing.T) {
		sub := proSub
		up := &fakeUpdater{preview: &paddle.ChangePreview{Ending: true}}
		s := newSvc(&fakeRepo{tier: biz, sub: &sub}, PaymentConfig{Updater: up, PriceMap: prices})
		got, err := s.PreviewPlanChange(context.Background(), userID, domain.PlanChange{TierID: bizID})
		if err != nil || !got.Ending {
			t.Fatalf("preview = %+v, err = %v; want Ending", got, err)
		}
	})

	for code, want := range map[string]error{
		"subscription_locked_pending_changes": domain.ErrSubscriptionLocked,
		"subscription_update_when_past_due":   domain.ErrSubscriptionPastDue,
		"subscription_payment_declined":       domain.ErrPaymentDeclined,
	} {
		t.Run("gateway rejects with "+code, func(t *testing.T) {
			sub := proSub
			up := &fakeUpdater{err: &paddle.APIError{Status: 400, Code: code}}
			s := newSvc(&fakeRepo{tier: biz, sub: &sub}, PaymentConfig{Updater: up, PriceMap: prices})
			if err := s.ChangePlan(context.Background(), userID, domain.PlanChange{TierID: bizID}); !errors.Is(err, want) {
				t.Fatalf("err = %v, want %v", err, want)
			}
		})
	}
}

func TestCancelAndResume(t *testing.T) {
	refused := errors.New("refused")
	actions := map[string]func(*billingService) error{
		"cancel": func(s *billingService) error { return s.CancelSubscription(context.Background(), uuid.New()) },
		"resume": func(s *billingService) error { return s.ResumeSubscription(context.Background(), uuid.New()) },
	}
	for name, tc := range map[string]struct {
		sub     domain.UserSubscription
		asks    bool
		wantErr error
	}{
		"active": {sub: domain.UserSubscription{Status: "active", ExternalSubscriptionID: "sub_x"}, asks: true, wantErr: refused},
		// Our copy can be behind the gateway, so it never answers on its own.
		"already ending":   {sub: domain.UserSubscription{Status: "active", ExternalSubscriptionID: "sub_x", CancelAtPeriodEnd: true}, asks: true, wantErr: refused},
		"past due":         {sub: domain.UserSubscription{Status: "past_due", ExternalSubscriptionID: "sub_x"}, asks: true, wantErr: refused},
		"already canceled": {sub: domain.UserSubscription{Status: "canceled", ExternalSubscriptionID: "sub_x"}, wantErr: domain.ErrSubscriptionNotFound},
		"granted by hand":  {sub: domain.UserSubscription{Status: "active"}, wantErr: domain.ErrSubscriptionNotFound},
	} {
		for action, run := range actions {
			t.Run(action+" "+name, func(t *testing.T) {
				up := &fakeUpdater{err: refused}
				err := run(newSvc(&fakeRepo{sub: &tc.sub}, PaymentConfig{Updater: up}))
				if !errors.Is(err, tc.wantErr) {
					t.Fatalf("err = %v, want %v", err, tc.wantErr)
				}
				want := ""
				if tc.asks {
					want = action + " sub_x"
				}
				if up.gotRenewal != want {
					t.Errorf("gateway call = %q, want %q", up.gotRenewal, want)
				}
			})
		}
	}
	if err := actions["cancel"](newSvc(&fakeRepo{}, PaymentConfig{})); !errors.Is(err, domain.ErrGatewayNotConfigured) {
		t.Errorf("without a gateway err = %v", err)
	}
}

// Deleting an account must not go ahead while the plan might still be charged.
func TestEndSubscriptionsRefusesToGuess(t *testing.T) {
	refused, dbDown := errors.New("refused"), errors.New("db down")
	live := &domain.UserSubscription{Status: "past_due", ExternalSubscriptionID: "sub_x"}
	for name, tc := range map[string]struct {
		repo    *fakeRepo
		updater SubscriptionUpdater
		wantErr error
	}{
		"no plan":            {repo: &fakeRepo{subErr: domain.ErrSubscriptionNotFound}},
		"already over":       {repo: &fakeRepo{sub: &domain.UserSubscription{Status: "canceled", ExternalSubscriptionID: "sub_x"}}},
		"gateway refuses":    {repo: &fakeRepo{sub: live}, updater: &fakeUpdater{err: refused}, wantErr: refused},
		"no gateway to ask":  {repo: &fakeRepo{sub: live}, wantErr: domain.ErrGatewayNotConfigured},
		"plan can't be read": {repo: &fakeRepo{subErr: dbDown}, wantErr: dbDown},
	} {
		t.Run(name, func(t *testing.T) {
			s := newSvc(tc.repo, PaymentConfig{Updater: tc.updater})
			if err := s.EndSubscriptions(context.Background(), uuid.New()); !errors.Is(err, tc.wantErr) {
				t.Fatalf("err = %v, want %v", err, tc.wantErr)
			}
		})
	}
}

func TestProcessWebhookGuards(t *testing.T) {
	t.Run("not configured", func(t *testing.T) {
		s := newSvc(&fakeRepo{}, PaymentConfig{}) // empty WebhookSecret
		if err := s.ProcessWebhook(context.Background(), "ts=1;h1=x", []byte("{}")); !errors.Is(err, domain.ErrGatewayNotConfigured) {
			t.Fatalf("err = %v, want ErrGatewayNotConfigured", err)
		}
	})

	t.Run("bad signature rejected", func(t *testing.T) {
		s := newSvc(&fakeRepo{}, PaymentConfig{WebhookSecret: "secret"})
		err := s.ProcessWebhook(context.Background(), "garbage", []byte("{}"))
		if !errors.Is(err, paddle.ErrInvalidSignature) {
			t.Fatalf("err = %v, want ErrInvalidSignature", err)
		}
	})
}

func TestSyncSeats(t *testing.T) {
	userID := uuid.New()

	t.Run("no subscription is a no-op", func(t *testing.T) {
		s := newSvc(&fakeRepo{subErr: domain.ErrSubscriptionNotFound}, PaymentConfig{Updater: &fakeUpdater{}})
		if err := s.SyncSeats(context.Background(), userID, 5); err != nil {
			t.Fatalf("err = %v, want nil", err)
		}
	})

	t.Run("inactive subscription is a no-op", func(t *testing.T) {
		up := &fakeUpdater{}
		s := newSvc(&fakeRepo{sub: &domain.UserSubscription{Status: "canceled", Quantity: 2}}, PaymentConfig{Updater: up})
		if err := s.SyncSeats(context.Background(), userID, 5); err != nil {
			t.Fatalf("err = %v", err)
		}
		if up.gotSub != "" {
			t.Error("gateway should not be called for an inactive subscription")
		}
	})

	t.Run("unchanged quantity is a no-op", func(t *testing.T) {
		up := &fakeUpdater{}
		s := newSvc(&fakeRepo{sub: &domain.UserSubscription{Status: "active", Quantity: 5}}, PaymentConfig{Updater: up})
		if err := s.SyncSeats(context.Background(), userID, 5); err != nil {
			t.Fatalf("err = %v", err)
		}
		if up.gotSub != "" {
			t.Error("gateway should not be called when the seat count is unchanged")
		}
	})

	t.Run("change pushes new quantity to the gateway", func(t *testing.T) {
		up := &fakeUpdater{err: errors.New("gateway down")} // error stops before the DB write
		s := newSvc(&fakeRepo{
			sub:  &domain.UserSubscription{Status: "active", Quantity: 2, ExternalSubscriptionID: "sub_x", TierID: uuid.New()},
			tier: &domain.SubscriptionTier{Slug: "business"},
		}, PaymentConfig{Updater: up, PriceMap: map[string]string{"business": "pri_biz"}})

		err := s.SyncSeats(context.Background(), userID, 7)
		if err == nil {
			t.Fatal("expected the gateway error to surface")
		}
		if up.gotSub != "sub_x" || up.gotPrice != "pri_biz" || up.gotQty != 7 {
			t.Errorf("gateway called with (%q,%q,%d), want (sub_x,pri_biz,7)", up.gotSub, up.gotPrice, up.gotQty)
		}
	})
}

func TestGetBatchUsage(t *testing.T) {
	u1, u2 := uuid.New(), uuid.New()
	repo := &fakeRepo{
		totals: map[uuid.UUID]map[string]int64{
			u1: {"projects": 3, "collaborators": 2},
		},
		monthly: map[uuid.UUID]map[string]int64{
			u1: {"ai_tokens": 1500},
		},
	}
	// redis is nil on newSvc, so this exercises the DB-baseline path.
	s := newSvc(repo, PaymentConfig{})

	got, err := s.GetBatchUsage(context.Background(), []uuid.UUID{u1, u2}, []string{"ai_tokens", "projects"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// u1: totals and monthly assembled from the batch maps.
	if got[u1].Totals["projects"] != 3 || got[u1].Totals["collaborators"] != 2 {
		t.Errorf("u1 totals = %+v, want projects=3 collaborators=2", got[u1].Totals)
	}
	if got[u1].Monthly["ai_tokens"] != 1500 {
		t.Errorf("u1 ai_tokens = %d, want 1500", got[u1].Monthly["ai_tokens"])
	}
	// "projects" is not a monthly metric — it must be filtered out of the
	// monthly query and absent from the monthly map.
	if _, ok := got[u1].Monthly["projects"]; ok {
		t.Errorf("non-monthly metric leaked into Monthly: %+v", got[u1].Monthly)
	}

	// u2 has no rows in either map but must still appear with non-nil maps and
	// zero-filled monthly metrics, so the admin row renders instead of panicking.
	snap, ok := got[u2]
	if !ok {
		t.Fatal("u2 missing from result; every requested user must be present")
	}
	if snap.Totals == nil || snap.Monthly == nil {
		t.Errorf("u2 maps must be non-nil, got %+v", snap)
	}
	if snap.Monthly["ai_tokens"] != 0 {
		t.Errorf("u2 ai_tokens = %d, want 0", snap.Monthly["ai_tokens"])
	}
}

func TestGetBatchUsageEmptyInput(t *testing.T) {
	s := newSvc(&fakeRepo{}, PaymentConfig{})
	got, err := s.GetBatchUsage(context.Background(), nil, []string{"ai_tokens"})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(got) != 0 {
		t.Errorf("empty input should yield empty map, got %+v", got)
	}
}

func TestMapPaddleStatus(t *testing.T) {
	cases := map[string]string{
		"active":   "active",
		"trialing": "trialing",
		"past_due": "past_due",
		"canceled": "canceled",
		"paused":   "past_due", // no direct equivalent — suspend access, keep row
		"weird":    "past_due", // unknown fails safe
	}
	for in, want := range cases {
		if got := mapPaddleStatus(in); got != want {
			t.Errorf("mapPaddleStatus(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestMirrorSubscription(t *testing.T) {
	start := time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(2027, 2, 1, 0, 0, 0, 0, time.UTC)
	canceled := time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)
	tierID := uuid.New()

	// A cancellation scheduled for the period end leaves the plan active.
	got := &domain.UserSubscription{}
	mirrorSubscription(got, &paddle.Subscription{
		Status: "active", Quantity: 2, BillingCycle: "yearly",
		CurrentPeriodStart: start, CurrentPeriodEnd: end, CancelScheduled: true,
	}, tierID)
	if got.Status != "active" || !got.CancelAtPeriodEnd || got.CanceledAt != nil || !got.CurrentPeriodEnd.Equal(end) {
		t.Errorf("scheduled = %+v", got)
	}
	if got.TierID != tierID || got.Quantity != 2 || got.BillingCycle != "yearly" {
		t.Errorf("plan not mirrored: %+v", got)
	}

	// Withdrawing it clears the flag.
	mirrorSubscription(got, &paddle.Subscription{Status: "active", CurrentPeriodStart: start, CurrentPeriodEnd: end}, tierID)
	if got.CancelAtPeriodEnd {
		t.Error("flag kept after the cancellation was withdrawn")
	}

	// An ended subscription has no billing period in Paddle's payload.
	mirrorSubscription(got, &paddle.Subscription{Status: "canceled", CanceledAt: &canceled}, tierID)
	if got.Status != "canceled" || got.CancelAtPeriodEnd {
		t.Errorf("ended = %+v", got)
	}
	if !got.CurrentPeriodStart.Equal(start) || !got.CurrentPeriodEnd.Equal(canceled) {
		t.Errorf("period = %v to %v, want %v to %v", got.CurrentPeriodStart, got.CurrentPeriodEnd, start, canceled)
	}
}

func TestEntitled(t *testing.T) {
	now := time.Date(2027, 3, 20, 0, 0, 0, 0, time.UTC)
	days := func(n int) time.Time { return now.AddDate(0, 0, n) }
	for name, tc := range map[string]struct {
		status     string
		start, end time.Time
		want       bool
	}{
		"active":                               {"active", days(-10), days(20), true},
		"trialing":                             {"trialing", days(-10), days(20), true},
		"canceled gets no grace":               {"canceled", days(-10), days(-1), false},
		"renewal failed 13 days ago":           {"past_due", days(-13), days(17), true},
		"renewal failed 14 days ago":           {"past_due", days(-14), days(16), false},
		"period not advanced, due 13 days ago": {"past_due", days(-43), days(-13), true},
		"period not advanced, due 14 days ago": {"past_due", days(-44), days(-14), false},
		"yearly renewal, long unpaid":          {"past_due", days(-60), days(305), false},
		"no dates":                             {"past_due", time.Time{}, time.Time{}, false},
	} {
		sub := &domain.UserSubscription{Status: tc.status, CurrentPeriodStart: tc.start, CurrentPeriodEnd: tc.end}
		if got := entitled(sub, now); got != tc.want {
			t.Errorf("%s: entitled = %v, want %v", name, got, tc.want)
		}
	}
}

// A database error must not pass for "no subscription": that would archive a
// paying customer's organization.
func TestGetEffectiveTierReportsLookupFailure(t *testing.T) {
	boom := errors.New("connection reset")
	active := &domain.UserSubscription{Status: "active"}
	for name, repo := range map[string]*fakeRepo{
		"subscription": {subErr: boom},
		"tier":         {sub: active, tierErr: boom},
	} {
		if tier, err := newSvc(repo, PaymentConfig{}).GetEffectiveTier(context.Background(), uuid.New()); !errors.Is(err, boom) {
			t.Errorf("%s lookup failed: tier = %v, err = %v; want the error", name, tier, err)
		}
	}
}
