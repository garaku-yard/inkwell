// Package reaper erases accounts once their deletion grace period is over. Soft
// delete (DeleteAccount) makes an account immediately unusable; this reaper is the
// second half, which removes what every service holds about it and then the
// account itself.
package reaper

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"inkwell/server/pkg/erasure"
)

// Store lists and removes soft-deleted accounts.
type Store interface {
	DeletedBefore(ctx context.Context, cutoff time.Time) ([]erasure.User, error)
	HardDelete(ctx context.Context, user erasure.User) error
}

const (
	// retryAfter is how soon to sweep again when an account couldn't be erased,
	// such as a service still starting up alongside this one.
	retryAfter = time.Hour
	// eraseTimeout bounds one service's work on one account.
	eraseTimeout = 2 * time.Minute
)

// Reaper sweeps on an interval. Lifecycle mirrors the outbox Poller: Run(ctx)
// loops until ctx is cancelled, Wait() joins the goroutine on shutdown.
type Reaper struct {
	store     Store
	erasers   map[string]erasure.Func
	interval  time.Duration
	retention time.Duration
	log       *slog.Logger
	done      chan struct{}
}

// New builds a Reaper that erases accounts past retention every interval. erasers
// are the services to ask, by name.
func New(store Store, erasers map[string]erasure.Func, interval, retention time.Duration) *Reaper {
	return &Reaper{
		store:     store,
		erasers:   erasers,
		interval:  interval,
		retention: retention,
		log:       slog.Default().With("component", "account_reaper"),
		done:      make(chan struct{}),
	}
}

// Run sweeps once on start, then every interval until ctx is cancelled. A sweep
// that left an account behind is repeated sooner.
func (r *Reaper) Run(ctx context.Context) {
	defer close(r.done)
	r.log.Info("account deletion reaper started", "interval", r.interval, "retention", r.retention)
	for {
		wait := r.interval
		if err := r.Sweep(ctx); err != nil && ctx.Err() == nil {
			wait = min(r.interval, retryAfter)
			r.log.Error("sweep incomplete", "error", err, "retry_in", wait)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

// Sweep erases every account past retention. One that fails doesn't stop the
// rest, but is reported so the sweep is retried.
func (r *Reaper) Sweep(ctx context.Context) error {
	users, err := r.store.DeletedBefore(ctx, time.Now().Add(-r.retention))
	if err != nil {
		return err
	}
	kept := 0
	for _, user := range users {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := r.erase(ctx, user); err != nil {
			r.log.Error("account not erased", "user_id", user.ID, "error", err)
			kept++
		}
	}
	if n := len(users) - kept; n > 0 {
		r.log.Info("erased accounts", "count", n)
	}
	if kept > 0 {
		return fmt.Errorf("%d of %d accounts not erased", kept, len(users))
	}
	return nil
}

// erase removes the account only after every service has confirmed. The account is
// what the next sweep finds, so dropping it early would strand the rest.
func (r *Reaper) erase(ctx context.Context, user erasure.User) error {
	for name, erase := range r.erasers {
		callCtx, cancel := context.WithTimeout(ctx, eraseTimeout)
		err := erase(callCtx, user)
		cancel()
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
	}
	return r.store.HardDelete(ctx, user)
}

// Wait blocks until Run has returned (call after cancelling its context).
func (r *Reaper) Wait() { <-r.done }
