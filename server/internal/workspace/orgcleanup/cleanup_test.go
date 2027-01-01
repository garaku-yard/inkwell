package orgcleanup

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
)

// world is an in-memory server: orgs, their plans, and what was done to them.
type world struct {
	orgs        map[uuid.UUID]*Org
	paid        map[uuid.UUID]bool
	billingErr  error
	projectsErr error
	unsent      bool
	now         time.Time
	log         []string // "2027-06-10 first warning"
}

func (w *world) note(s string) { w.log = append(w.log, w.now.Format(time.DateOnly)+" "+s) }

func (w *world) List(context.Context) ([]Org, error) {
	var out []Org
	for _, o := range w.orgs {
		out = append(out, *o)
	}
	return out, nil
}
func (w *world) StartClock(_ context.Context, id uuid.UUID, now time.Time) error {
	w.orgs[id].UnpaidSince = &now
	return nil
}
func (w *world) ClearClock(_ context.Context, id uuid.UUID) error {
	o := w.orgs[id]
	o.UnpaidSince, o.FirstWarningAt, o.FinalWarningAt = nil, nil, nil
	return nil
}
func (w *world) Warn(_ context.Context, org Org, final bool, now time.Time) error {
	if final {
		w.orgs[org.ID].FinalWarningAt = &now
		w.note("final warning")
	} else {
		w.orgs[org.ID].FirstWarningAt = &now
		w.note("first warning")
	}
	return nil
}
func (w *world) WarningsSent(context.Context, Org) (bool, error) { return !w.unsent, nil }
func (w *world) Delete(_ context.Context, id uuid.UUID) error {
	delete(w.orgs, id)
	w.note("org deleted")
	return nil
}
func (w *world) PaysForOrgs(_ context.Context, id uuid.UUID) (bool, error) {
	return w.paid[id], w.billingErr
}
func (w *world) DeleteOrgProjects(context.Context, uuid.UUID) (int, error) {
	if w.projectsErr != nil {
		return 0, w.projectsErr
	}
	w.note("projects deleted")
	return 1, nil
}

func newWorld() (*world, uuid.UUID, func(until string)) {
	owner, id := uuid.New(), uuid.New()
	w := &world{
		orgs: map[uuid.UUID]*Org{id: {ID: id, OwnerID: owner}},
		paid: map[uuid.UUID]bool{},
		now:  time.Date(2027, 1, 10, 3, 0, 0, 0, time.UTC),
	}
	c := New(w, w, w)
	c.now = func() time.Time { return w.now }
	// run sweeps daily up to and including the given date.
	return w, owner, func(until string) {
		end, _ := time.Parse(time.DateOnly, until)
		for ; w.now.Before(end.AddDate(0, 0, 1)); w.now = w.now.AddDate(0, 0, 1) {
			_ = c.Sweep(context.Background())
		}
	}
}

func expect(t *testing.T, w *world, want ...string) {
	t.Helper()
	if !slices.Equal(w.log, want) {
		t.Errorf("log = %q, want %q", w.log, want)
	}
}

func TestUnpaidOrgIsWarnedTwiceThenDeleted(t *testing.T) {
	w, _, run := newWorld()
	run("2027-12-31")
	expect(t, w, "2027-06-10 first warning", "2027-07-03 final warning", "2027-07-10 projects deleted", "2027-07-10 org deleted")
}

func TestPaidOrgIsNeverTouched(t *testing.T) {
	w, owner, run := newWorld()
	w.paid[owner] = true
	run("2028-12-31")
	expect(t, w)
}

func TestRenewingAfterTheFinalWarningStartsOver(t *testing.T) {
	w, owner, run := newWorld()
	run("2027-07-08")
	w.paid[owner] = true
	run("2027-08-01")
	w.paid[owner] = false
	w.log = nil
	run("2028-01-31")
	expect(t, w, "2028-01-03 first warning", "2028-01-26 final warning")
}

func TestNothingHappensWhileBillingIsDown(t *testing.T) {
	w, _, run := newWorld()
	run("2027-07-09")
	w.log, w.billingErr = nil, errors.New("down")
	run("2027-12-31")
	expect(t, w)
}

func TestNotDeletedUntilWarningsAreSent(t *testing.T) {
	w, _, run := newWorld()
	w.unsent = true
	run("2027-12-31")
	expect(t, w, "2027-06-10 first warning", "2027-07-03 final warning")
}

func TestOrgSurvivesUntilItsProjectsAreGone(t *testing.T) {
	w, _, run := newWorld()
	w.projectsErr = errors.New("down")
	run("2027-07-12")
	if len(w.orgs) != 1 {
		t.Fatal("org deleted although its projects were not")
	}
	w.projectsErr = nil
	run("2027-07-13")
	if len(w.orgs) != 0 {
		t.Error("deletion not retried")
	}
}

// Billing often starts after this service. Waiting a whole day to try again
// would mean a server restarted daily never checks anything.
func TestRunRetriesSoonAfterAnIncompleteSweep(t *testing.T) {
	w, _, _ := newWorld()
	started := make(chan struct{})
	attempts := 0
	c := New(w, billingFunc(func() (bool, error) {
		if attempts++; attempts == 1 {
			return false, errors.New("starting up")
		}
		close(started)
		return true, nil
	}), w)
	c.retryAfter = time.Millisecond
	ctx, cancel := context.WithCancel(context.Background())
	go c.Run(ctx, 24*time.Hour)
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Error("not retried")
	}
	cancel()
	c.Wait()
}

type billingFunc func() (bool, error)

func (f billingFunc) PaysForOrgs(context.Context, uuid.UUID) (bool, error) { return f() }
