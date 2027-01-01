package domain

import (
	"testing"
	"time"
)

func TestRetention(t *testing.T) {
	start := time.Date(2027, 1, 10, 9, 0, 0, 0, time.UTC)
	due := time.Date(2027, 7, 10, 9, 0, 0, 0, time.UTC)
	days := func(n int) *time.Time { t := due.AddDate(0, 0, n); return &t }

	for name, tc := range map[string]struct {
		r         Retention
		now       time.Time
		want      RetentionStep
		deletesAt *time.Time
	}{
		"just became unpaid":             {Retention{}, start, StepStartClock, nil},
		"31 days left":                   {Retention{UnpaidSince: &start}, *days(-31), StepNone, &due},
		"30 days left":                   {Retention{UnpaidSince: &start}, *days(-30), StepFirstWarning, &due},
		"warned, 8 days left":            {Retention{&start, days(-30), nil}, *days(-8), StepNone, &due},
		"warned, 7 days left":            {Retention{&start, days(-30), nil}, *days(-7), StepFinalWarning, &due},
		"warned twice, a day left":       {Retention{&start, days(-30), days(-7)}, *days(-1), StepNone, &due},
		"warned twice, due":              {Retention{&start, days(-30), days(-7)}, due, StepDelete, &due},
		"never warned, a year late":      {Retention{UnpaidSince: &start}, *days(365), StepFirstWarning, &due},
		"first warning late":             {Retention{&start, days(0), nil}, *days(1), StepNone, days(30)},
		"final warning late":             {Retention{&start, days(-30), days(5)}, *days(11), StepNone, days(12)},
		"final warning late, notice run": {Retention{&start, days(-30), days(5)}, *days(12), StepDelete, days(12)},
	} {
		if got := tc.r.Next(tc.now); got != tc.want {
			t.Errorf("%s: step = %v, want %v", name, got, tc.want)
		}
		got := tc.r.DeletesAt()
		if (got == nil) != (tc.deletesAt == nil) || (got != nil && !got.Equal(*tc.deletesAt)) {
			t.Errorf("%s: deletes at %v, want %v", name, got, tc.deletesAt)
		}
	}
}
