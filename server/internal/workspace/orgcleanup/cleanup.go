// Package orgcleanup deletes organizations that have gone unpaid for too long,
// after warning their owner twice (ADR 0034).
//
// Only the server's copies go. A project on someone's computer stays there.
package orgcleanup

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"inkwell/server/internal/workspace/domain"
)

// Org is the part of an organization the cleanup needs.
type Org struct {
	ID      uuid.UUID
	Name    string
	OwnerID uuid.UUID
	domain.Retention
}

// Store persists each org's progress.
type Store interface {
	List(ctx context.Context) ([]Org, error)
	StartClock(ctx context.Context, id uuid.UUID, now time.Time) error
	ClearClock(ctx context.Context, id uuid.UUID) error
	// Warn records the warning and queues its event in one transaction.
	Warn(ctx context.Context, org Org, final bool, now time.Time) error
	// WarningsSent reports whether every queued warning has left the outbox.
	WarningsSent(ctx context.Context, org Org) (bool, error)
	Delete(ctx context.Context, id uuid.UUID) error
}

// Billing answers whether a user's plan includes organizations. An error means
// unknown, and the org is left exactly as it is.
type Billing interface {
	PaysForOrgs(ctx context.Context, userID uuid.UUID) (bool, error)
}

// Projects deletes the server's copies of an org's projects.
type Projects interface {
	DeleteOrgProjects(ctx context.Context, orgID uuid.UUID) (int, error)
}

// Cleaner moves every unpaid org one step at a time.
type Cleaner struct {
	store    Store
	billing  Billing
	projects Projects
	now      func() time.Time
	log      *slog.Logger
	done     chan struct{}
}

// New builds a Cleaner.
func New(store Store, billing Billing, projects Projects) *Cleaner {
	return &Cleaner{
		store: store, billing: billing, projects: projects,
		now:  time.Now,
		log:  slog.Default().With("component", "org_cleanup"),
		done: make(chan struct{}),
	}
}

// Run sweeps on start and then every interval until ctx is cancelled.
func (c *Cleaner) Run(ctx context.Context, interval time.Duration) {
	defer close(c.done)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		if err := c.Sweep(ctx); err != nil && ctx.Err() == nil {
			c.log.Error("sweep failed", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Wait blocks until Run has returned.
func (c *Cleaner) Wait() { <-c.done }

// Sweep takes each org at most one step. One org's failure doesn't stop the
// rest; it is retried on the next sweep.
func (c *Cleaner) Sweep(ctx context.Context) error {
	orgs, err := c.store.List(ctx)
	if err != nil {
		return fmt.Errorf("list organizations: %w", err)
	}
	for _, org := range orgs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err := c.step(ctx, org); err != nil {
			c.log.Error("organization skipped", "org_id", org.ID, "error", err)
		}
	}
	return nil
}

func (c *Cleaner) step(ctx context.Context, org Org) error {
	paid, err := c.billing.PaysForOrgs(ctx, org.OwnerID)
	if err != nil {
		return fmt.Errorf("check plan: %w", err)
	}
	if paid {
		if org.UnpaidSince == nil {
			return nil
		}
		return c.store.ClearClock(ctx, org.ID)
	}

	now := c.now()
	switch org.Next(now) {
	case domain.StepStartClock:
		return c.store.StartClock(ctx, org.ID, now)
	case domain.StepFirstWarning:
		return c.store.Warn(ctx, org, false, now)
	case domain.StepFinalWarning:
		return c.store.Warn(ctx, org, true, now)
	case domain.StepDelete:
		return c.delete(ctx, org)
	default:
		return nil
	}
}

func (c *Cleaner) delete(ctx context.Context, org Org) error {
	sent, err := c.store.WarningsSent(ctx, org)
	if err != nil {
		return fmt.Errorf("check warnings: %w", err)
	}
	if !sent {
		return fmt.Errorf("not deleted: a warning to the owner was never sent")
	}
	// Projects first: if this stops halfway the org is still listed, so the next
	// sweep finishes the job.
	n, err := c.projects.DeleteOrgProjects(ctx, org.ID)
	if err != nil {
		return fmt.Errorf("delete projects: %w", err)
	}
	if err := c.store.Delete(ctx, org.ID); err != nil {
		return fmt.Errorf("delete organization: %w", err)
	}
	c.log.Info("deleted unpaid organization", "org_id", org.ID, "projects", n, "unpaid_since", org.UnpaidSince)
	return nil
}
