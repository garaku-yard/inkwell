package domain

import "time"

// An unpaid organization is kept for RetentionMonths. Its owner is warned
// FirstWarning and again FinalWarning before it is deleted.
const (
	RetentionMonths = 6
	FirstWarning    = 30 * 24 * time.Hour
	FinalWarning    = 7 * 24 * time.Hour
)

// Retention is how far an unpaid organization has got towards deletion. The
// zero value is an org that is paid for.
type Retention struct {
	UnpaidSince    *time.Time
	FirstWarningAt *time.Time
	FinalWarningAt *time.Time
}

// RetentionStep is the next thing to do for an unpaid organization.
type RetentionStep int

const (
	StepNone RetentionStep = iota
	StepStartClock
	StepFirstWarning
	StepFinalWarning
	StepDelete
)

// DeletesAt is when the org is due to be deleted, or nil if it isn't. A warning
// that went out late moves the date back, so the owner always gets the full
// notice they were promised.
func (r Retention) DeletesAt() *time.Time {
	if r.UnpaidSince == nil {
		return nil
	}
	at := r.UnpaidSince.AddDate(0, RetentionMonths, 0)
	if r.FirstWarningAt != nil {
		at = later(at, r.FirstWarningAt.Add(FirstWarning))
	}
	if r.FinalWarningAt != nil {
		at = later(at, r.FinalWarningAt.Add(FinalWarning))
	}
	return &at
}

// Next returns the step due at now for an org that is unpaid.
func (r Retention) Next(now time.Time) RetentionStep {
	due := r.DeletesAt()
	switch {
	case due == nil:
		return StepStartClock
	case r.FirstWarningAt == nil:
		if !now.Before(due.Add(-FirstWarning)) {
			return StepFirstWarning
		}
	case r.FinalWarningAt == nil:
		if !now.Before(due.Add(-FinalWarning)) {
			return StepFinalWarning
		}
	case !now.Before(*due):
		return StepDelete
	}
	return StepNone
}

func later(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}
