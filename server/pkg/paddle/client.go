// Package paddle is a thin client for the Paddle Billing API plus webhook
// signature verification and event parsing. It is the server-side counterpart to
// the BYO AI adapters in pkg/aiadapter: a focused integration that the billing
// service drives, holding no state of its own.
//
// Paddle is a Merchant of Record — it hosts checkout, collects payment, and
// remits tax — so this client stays deliberately small: create a transaction to
// obtain a hosted checkout link, preview and apply changes to an existing
// subscription, and verify + parse the subscription webhooks Paddle sends back. Everything else (subscription persistence, tier mapping)
// lives in the billing service.
package paddle

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

const (
	prodBaseURL    = "https://api.paddle.com"
	sandboxBaseURL = "https://sandbox-api.paddle.com"
)

// Client talks to the Paddle Billing REST API with an account API key.
type Client struct {
	apiKey     string
	baseURL    string
	httpClient *http.Client
}

// New returns a Client for the given API key and environment. Any environment
// other than "production" uses Paddle's sandbox host, so a misconfigured value
// fails safe (sandbox) rather than charging real cards.
func New(apiKey, environment string) *Client {
	base := sandboxBaseURL
	if environment == "production" {
		base = prodBaseURL
	}
	return &Client{
		apiKey:     apiKey,
		baseURL:    base,
		httpClient: &http.Client{Timeout: 15 * time.Second},
	}
}

// WithHTTPClient overrides the HTTP client (used by tests to point at a stub).
func (c *Client) WithHTTPClient(h *http.Client) *Client {
	c.httpClient = h
	return c
}

// WithBaseURL overrides the API host (used by tests).
func (c *Client) WithBaseURL(u string) *Client {
	c.baseURL = u
	return c
}

// CreateCheckout creates an automatically-collected transaction for a price and
// seat quantity and returns its hosted checkout URL. The customData map (user_id,
// tier_id) is stored on the transaction and copied onto the subscription Paddle
// creates, so the subscription webhooks carry it back to us. A quantity below 1
// is treated as a single seat.
func (c *Client) CreateCheckout(ctx context.Context, priceID string, quantity int, customData map[string]string) (string, error) {
	if quantity < 1 {
		quantity = 1
	}
	reqBody, err := json.Marshal(map[string]any{
		"items":       []map[string]any{{"price_id": priceID, "quantity": quantity}},
		"custom_data": customData,
	})
	if err != nil {
		return "", err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/transactions", bytes.NewReader(reqBody))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Paddle-Version", "1")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("paddle: create transaction: %w", err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("paddle: create transaction returned %d: %s", resp.StatusCode, string(body))
	}

	var parsed struct {
		Data struct {
			ID       string `json:"id"`
			Checkout struct {
				URL string `json:"url"`
			} `json:"checkout"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return "", fmt.Errorf("paddle: decode transaction response: %w", err)
	}
	if parsed.Data.Checkout.URL == "" {
		return "", fmt.Errorf("paddle: transaction %s has no checkout URL (is a default payment link configured?)", parsed.Data.ID)
	}
	return parsed.Data.Checkout.URL, nil
}

// SubscriptionChange describes the price and seat quantity an existing
// subscription should move to. CustomData, when set, is stored on the
// subscription so later webhooks attribute it to the new tier and cycle.
type SubscriptionChange struct {
	SubscriptionID string
	PriceID        string
	Quantity       int
	CustomData     map[string]string
}

// ChangePreview is what a SubscriptionChange would cost, as computed by Paddle.
// Amounts are in minor units and include tax.
type ChangePreview struct {
	DueNow    int64  // charged immediately; negative when the customer is credited
	Recurring int64  // charged on each later renewal
	Currency  string // ISO 4217 code
	// Ending reports that a cancellation is scheduled. Paddle applies the change
	// but keeps the cancellation, so Recurring is never charged.
	Ending bool
}

// APIError is a non-2xx Paddle response. Code is Paddle's stable error code.
type APIError struct {
	Status int
	Code   string
	Detail string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("paddle: %d %s: %s", e.Status, e.Code, e.Detail)
}

// UpdateSubscriptionQuantity changes the seat quantity on an existing Paddle
// subscription, charging or crediting the difference right away.
func (c *Client) UpdateSubscriptionQuantity(ctx context.Context, subscriptionID, priceID string, quantity int) error {
	_, err := c.ChangeSubscription(ctx, SubscriptionChange{
		SubscriptionID: subscriptionID, PriceID: priceID, Quantity: quantity,
	})
	return err
}

// ChangeSubscription moves an existing subscription to a new price and quantity
// and returns the subscription as Paddle now holds it. The difference for the
// rest of the current period is charged or credited immediately; if that payment
// fails Paddle leaves the subscription unchanged and this returns an *APIError.
func (c *Client) ChangeSubscription(ctx context.Context, change SubscriptionChange) (*Subscription, error) {
	data, err := c.patchSubscription(ctx, change, "")
	if err != nil {
		return nil, err
	}
	return parseSubscription(data)
}

// PreviewSubscriptionChange prices a change without applying it.
func (c *Client) PreviewSubscriptionChange(ctx context.Context, change SubscriptionChange) (*ChangePreview, error) {
	data, err := c.patchSubscription(ctx, change, "/preview")
	if err != nil {
		return nil, err
	}
	var d struct {
		CurrencyCode    string `json:"currency_code"`
		ScheduledChange *struct {
			Action string `json:"action"` // cancel | pause | resume
		} `json:"scheduled_change"`
		UpdateSummary *struct {
			Result struct {
				Action string `json:"action"` // "charge" or "credit"
				Amount int64  `json:"amount,string"`
			} `json:"result"`
		} `json:"update_summary"`
		Recurring struct {
			Totals struct {
				Total int64 `json:"total,string"`
			} `json:"totals"`
		} `json:"recurring_transaction_details"`
	}
	if err := json.Unmarshal(data, &d); err != nil {
		return nil, fmt.Errorf("paddle: decode subscription preview: %w", err)
	}
	if d.UpdateSummary == nil {
		return nil, errors.New("paddle: subscription preview has no update summary")
	}
	due := d.UpdateSummary.Result.Amount
	if d.UpdateSummary.Result.Action == "credit" && due > 0 {
		due = -due
	}
	return &ChangePreview{
		DueNow:    due,
		Recurring: d.Recurring.Totals.Total,
		Currency:  d.CurrencyCode,
		Ending:    d.ScheduledChange != nil && d.ScheduledChange.Action == "cancel",
	}, nil
}

// patchSubscription sends a change to the subscription (suffix "") or its
// preview (suffix "/preview") and returns the response's data object. Paddle
// needs the full item list and a proration mode on every item change.
func (c *Client) patchSubscription(ctx context.Context, change SubscriptionChange, suffix string) (json.RawMessage, error) {
	quantity := max(change.Quantity, 1)
	payload := map[string]any{
		"items":                  []map[string]any{{"price_id": change.PriceID, "quantity": quantity}},
		"proration_billing_mode": "prorated_immediately",
		"on_payment_failure":     "prevent_change",
	}
	if change.CustomData != nil {
		payload["custom_data"] = change.CustomData
	}
	return c.sendSubscription(ctx, http.MethodPatch, change.SubscriptionID+suffix, payload)
}

// EndSubscription cancels a subscription immediately. One that has already ended
// counts as done. Paddle doesn't refund the rest of the period.
func (c *Client) EndSubscription(ctx context.Context, subscriptionID string) error {
	_, err := c.sendSubscription(ctx, http.MethodPost, subscriptionID+"/cancel", map[string]any{"effective_from": "immediately"})
	var apiErr *APIError
	if errors.As(err, &apiErr) && apiErr.Code == "subscription_update_when_canceled" {
		return nil
	}
	return err
}

// CancelSubscription schedules a subscription to end with its current billing
// period and returns it as Paddle now holds it.
func (c *Client) CancelSubscription(ctx context.Context, subscriptionID string) (*Subscription, error) {
	data, err := c.sendSubscription(ctx, http.MethodPost, subscriptionID+"/cancel", map[string]any{"effective_from": "next_billing_period"})
	if err != nil {
		return nil, err
	}
	return parseSubscription(data)
}

// ResumeSubscription removes a scheduled cancellation, so the subscription renews
// again. Nothing is charged until the next renewal.
func (c *Client) ResumeSubscription(ctx context.Context, subscriptionID string) (*Subscription, error) {
	data, err := c.sendSubscription(ctx, http.MethodPatch, subscriptionID, map[string]any{"scheduled_change": nil})
	if err != nil {
		return nil, err
	}
	return parseSubscription(data)
}

// sendSubscription sends payload to a path under /subscriptions and returns the
// response's data object, or an *APIError when Paddle refuses.
func (c *Client) sendSubscription(ctx context.Context, method, path string, payload map[string]any) (json.RawMessage, error) {
	reqBody, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+"/subscriptions/"+path, bytes.NewReader(reqBody))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.apiKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Paddle-Version", "1")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("paddle: update subscription: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("paddle: read subscription response: %w", err)
	}
	var parsed struct {
		Data  json.RawMessage `json:"data"`
		Error struct {
			Code   string `json:"code"`
			Detail string `json:"detail"`
		} `json:"error"`
	}
	decodeErr := json.Unmarshal(body, &parsed)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, &APIError{Status: resp.StatusCode, Code: parsed.Error.Code, Detail: parsed.Error.Detail}
	}
	if decodeErr != nil {
		return nil, fmt.Errorf("paddle: decode subscription response: %w", decodeErr)
	}
	return parsed.Data, nil
}
