package paddle

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"
)

// sign produces a valid Paddle-Signature header for body at ts under secret.
func sign(secret string, ts int64, body []byte) string {
	tsStr := strconv.FormatInt(ts, 10)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(tsStr))
	mac.Write([]byte(":"))
	mac.Write(body)
	return "ts=" + tsStr + ";h1=" + hex.EncodeToString(mac.Sum(nil))
}

func TestVerifySignature(t *testing.T) {
	const secret = "pdl_ntfset_testsecret"
	now := time.Unix(1_700_000_000, 0)
	body := []byte(`{"event_id":"evt_1","event_type":"subscription.updated"}`)
	good := sign(secret, now.Unix(), body)

	tests := []struct {
		name    string
		header  string
		body    []byte
		now     time.Time
		wantErr bool
	}{
		{"valid", good, body, now, false},
		{"wrong secret produces mismatch", sign("other", now.Unix(), body), body, now, true},
		{"tampered body", good, []byte(`{"event_id":"evt_evil"}`), now, true},
		{"stale timestamp", sign(secret, now.Unix()-3600, body), body, now, true},
		{"future timestamp", sign(secret, now.Unix()+3600, body), body, now, true},
		{"missing h1", "ts=1700000000", body, now, true},
		{"garbage header", "nonsense", body, now, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			err := VerifySignature(secret, tc.header, tc.body, tc.now, DefaultTolerance)
			if tc.wantErr && err == nil {
				t.Fatal("expected error, got nil")
			}
			if !tc.wantErr && err != nil {
				t.Fatalf("expected ok, got %v", err)
			}
		})
	}
}

func TestParseEventSubscription(t *testing.T) {
	body := []byte(`{
		"event_id": "evt_123",
		"event_type": "subscription.created",
		"data": {
			"id": "sub_abc",
			"status": "active",
			"customer_id": "ctm_xyz",
			"items": [{"price": {"id": "pri_pro"}}],
			"current_billing_period": {"starts_at": "2026-01-01T00:00:00Z", "ends_at": "2026-02-01T00:00:00Z"},
			"custom_data": {"user_id": "user-1", "tier_id": "tier-pro", "billing_cycle": "yearly"}
		}
	}`)
	evt, err := ParseEvent(body)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if evt.EventType != "subscription.created" || evt.Subscription == nil {
		t.Fatalf("unexpected event: %+v", evt)
	}
	s := evt.Subscription
	if s.ID != "sub_abc" || s.Status != "active" || s.CustomerID != "ctm_xyz" {
		t.Errorf("core fields wrong: %+v", s)
	}
	if s.PriceID != "pri_pro" {
		t.Errorf("price id = %q, want pri_pro", s.PriceID)
	}
	if s.UserID != "user-1" || s.TierID != "tier-pro" {
		t.Errorf("custom_data not mapped: user=%q tier=%q", s.UserID, s.TierID)
	}
	if s.BillingCycle != "yearly" {
		t.Errorf("billing cycle = %q, want yearly", s.BillingCycle)
	}
	if s.CurrentPeriodEnd.IsZero() {
		t.Error("period end not parsed")
	}
}

func TestParseEventNonSubscriptionIgnored(t *testing.T) {
	body := []byte(`{"event_id":"evt_1","event_type":"transaction.completed","data":{"id":"txn_1"}}`)
	evt, err := ParseEvent(body)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if evt.Subscription != nil {
		t.Errorf("transaction event should not parse a subscription, got %+v", evt.Subscription)
	}
}

func TestCreateCheckout(t *testing.T) {
	var gotAuth, gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"id":"txn_1","checkout":{"url":"https://pay.paddle.com/abc?_ptxn=txn_1"}}}`))
	}))
	defer srv.Close()

	c := New("pdl_test_key", "sandbox").WithBaseURL(srv.URL)
	url, err := c.CreateCheckout(context.Background(), "pri_pro", 3, map[string]string{"user_id": "u1", "tier_id": "t1"})
	if err != nil {
		t.Fatalf("checkout: %v", err)
	}
	if url != "https://pay.paddle.com/abc?_ptxn=txn_1" {
		t.Errorf("url = %q", url)
	}
	if gotAuth != "Bearer pdl_test_key" {
		t.Errorf("auth header = %q", gotAuth)
	}
	if !contains(gotBody, "pri_pro") || !contains(gotBody, "user_id") {
		t.Errorf("request body missing price/custom data: %s", gotBody)
	}
	if !contains(gotBody, `"quantity":3`) {
		t.Errorf("request body missing seat quantity: %s", gotBody)
	}
}

func TestUpdateSubscriptionQuantity(t *testing.T) {
	var gotMethod, gotPath, gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotMethod, gotPath = r.Method, r.URL.Path
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		_, _ = w.Write([]byte(`{"data":{"id":"sub_1"}}`))
	}))
	defer srv.Close()

	c := New("k", "sandbox").WithBaseURL(srv.URL)
	if err := c.UpdateSubscriptionQuantity(context.Background(), "sub_1", "pri_biz", 7); err != nil {
		t.Fatalf("update: %v", err)
	}
	if gotMethod != http.MethodPatch {
		t.Errorf("method = %s, want PATCH", gotMethod)
	}
	if gotPath != "/subscriptions/sub_1" {
		t.Errorf("path = %s", gotPath)
	}
	if !contains(gotBody, `"quantity":7`) || !contains(gotBody, "pri_biz") || !contains(gotBody, "proration_billing_mode") {
		t.Errorf("body missing quantity/price/proration: %s", gotBody)
	}
}

func TestUpdateSubscriptionQuantityError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":{"detail":"bad"}}`))
	}))
	defer srv.Close()
	c := New("k", "sandbox").WithBaseURL(srv.URL)
	if err := c.UpdateSubscriptionQuantity(context.Background(), "sub_1", "pri_x", 2); err == nil {
		t.Fatal("expected error on non-2xx")
	}
}

func TestChangeSubscription(t *testing.T) {
	var gotPath, gotBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotPath, gotBody = r.URL.Path, string(b)
		_, _ = w.Write([]byte(`{"data":{"id":"sub_1","status":"active","items":[{"quantity":2,"price":{"id":"pri_biz"}}],
			"custom_data":{"user_id":"u","tier_id":"t2","billing_cycle":"monthly"}}}`))
	}))
	defer srv.Close()

	sub, err := New("k", "sandbox").WithBaseURL(srv.URL).ChangeSubscription(context.Background(), SubscriptionChange{
		SubscriptionID: "sub_1", PriceID: "pri_biz", Quantity: 2, CustomData: map[string]string{"tier_id": "t2"},
	})
	if err != nil {
		t.Fatalf("change: %v", err)
	}
	if gotPath != "/subscriptions/sub_1" || !contains(gotBody, `"tier_id":"t2"`) || !contains(gotBody, "prevent_change") {
		t.Errorf("request = %s %s", gotPath, gotBody)
	}
	if sub.ID != "sub_1" || sub.TierID != "t2" || sub.Quantity != 2 {
		t.Errorf("subscription = %+v", sub)
	}
}

func TestCancelAndResumeSubscription(t *testing.T) {
	var got, scheduled string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got = r.Method + " " + r.URL.Path + " " + string(b)
		_, _ = w.Write([]byte(`{"data":{"id":"sub_1","status":"active","scheduled_change":` + scheduled + `}}`))
	}))
	defer srv.Close()
	c := New("k", "sandbox").WithBaseURL(srv.URL)

	scheduled = `{"action":"cancel"}`
	sub, err := c.CancelSubscription(context.Background(), "sub_1")
	if err != nil || !sub.CancelScheduled {
		t.Fatalf("cancel = %+v, %v", sub, err)
	}
	// Anything but the next billing period would end a plan already paid for.
	if want := `POST /subscriptions/sub_1/cancel {"effective_from":"next_billing_period"}`; got != want {
		t.Errorf("cancel sent %s, want %s", got, want)
	}

	scheduled = "null"
	sub, err = c.ResumeSubscription(context.Background(), "sub_1")
	if err != nil || sub.CancelScheduled {
		t.Fatalf("resume = %+v, %v", sub, err)
	}
	if want := `PATCH /subscriptions/sub_1 {"scheduled_change":null}`; got != want {
		t.Errorf("resume sent %s, want %s", got, want)
	}
}

func TestEndSubscription(t *testing.T) {
	for name, tc := range map[string]struct {
		status  int
		body    string
		wantErr bool
	}{
		"ends now":      {200, `{"data":{"id":"sub_1","status":"canceled"}}`, false},
		"already ended": {400, `{"error":{"code":"subscription_update_when_canceled","detail":"is canceled"}}`, false},
		"refused":       {400, `{"error":{"code":"subscription_locked_pending_changes","detail":"locked"}}`, true},
		"paddle down":   {503, ``, true},
	} {
		t.Run(name, func(t *testing.T) {
			var got string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				b, _ := io.ReadAll(r.Body)
				got = r.Method + " " + r.URL.Path + " " + string(b)
				w.WriteHeader(tc.status)
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()
			err := New("k", "sandbox").WithBaseURL(srv.URL).EndSubscription(context.Background(), "sub_1")
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if want := `POST /subscriptions/sub_1/cancel {"effective_from":"immediately"}`; got != want {
				t.Errorf("sent %s, want %s", got, want)
			}
		})
	}
}

func TestPreviewSubscriptionChange(t *testing.T) {
	for name, tc := range map[string]struct {
		action, amount, scheduled string
		wantDue                   int64
		wantEnding                bool
	}{
		"charge":              {action: "charge", amount: "10028", scheduled: "null", wantDue: 10028},
		"credit":              {action: "credit", amount: "500", scheduled: "null", wantDue: -500},
		"credit as negative":  {action: "credit", amount: "-500", scheduled: "null", wantDue: -500},
		"cancel is scheduled": {action: "charge", amount: "1", scheduled: `{"action":"cancel"}`, wantDue: 1, wantEnding: true},
	} {
		t.Run(name, func(t *testing.T) {
			var gotPath string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				gotPath = r.URL.Path
				_, _ = w.Write([]byte(`{"data":{"currency_code":"USD","scheduled_change":` + tc.scheduled + `,
					"update_summary":{"result":{"action":"` + tc.action + `","amount":"` + tc.amount + `"}},
					"recurring_transaction_details":{"totals":{"total":"11800"}}}}`))
			}))
			defer srv.Close()
			got, err := New("k", "sandbox").WithBaseURL(srv.URL).PreviewSubscriptionChange(context.Background(), SubscriptionChange{SubscriptionID: "sub_1", PriceID: "p", Quantity: 1})
			if err != nil {
				t.Fatal(err)
			}
			if gotPath != "/subscriptions/sub_1/preview" {
				t.Errorf("path = %s", gotPath)
			}
			if want := (ChangePreview{DueNow: tc.wantDue, Recurring: 11800, Currency: "USD", Ending: tc.wantEnding}); *got != want {
				t.Errorf("preview = %+v, want %+v", *got, want)
			}
		})
	}
}

func TestChangeSubscriptionAPIError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":{"code":"subscription_locked_pending_changes","detail":"locked"}}`))
	}))
	defer srv.Close()
	_, err := New("k", "sandbox").WithBaseURL(srv.URL).ChangeSubscription(context.Background(), SubscriptionChange{SubscriptionID: "sub_1"})
	var apiErr *APIError
	if !errors.As(err, &apiErr) || apiErr.Code != "subscription_locked_pending_changes" {
		t.Fatalf("err = %v, want the Paddle error code", err)
	}
}

func TestCreateCheckoutNoURL(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{"data":{"id":"txn_1","checkout":{"url":""}}}`))
	}))
	defer srv.Close()
	c := New("k", "sandbox").WithBaseURL(srv.URL)
	if _, err := c.CreateCheckout(context.Background(), "pri_x", 1, nil); err == nil {
		t.Fatal("expected error when checkout URL is empty")
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func TestParseScheduledChange(t *testing.T) {
	for scheduled, want := range map[string]bool{
		`null`: false, `{"action":"cancel"}`: true, `{"action":"pause"}`: false,
	} {
		evt, err := ParseEvent([]byte(`{"event_type":"subscription.updated","data":{"id":"sub_1","status":"active","scheduled_change":` + scheduled + `}}`))
		if err != nil {
			t.Fatal(err)
		}
		if evt.Subscription.CancelScheduled != want {
			t.Errorf("scheduled_change %s: CancelScheduled = %v, want %v", scheduled, evt.Subscription.CancelScheduled, want)
		}
	}
}
