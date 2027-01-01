package reaper

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"inkwell/server/pkg/erasure"
)

type fakeStore struct {
	users   []erasure.User
	cutoff  time.Time
	removed []uuid.UUID
}

func (f *fakeStore) DeletedBefore(_ context.Context, cutoff time.Time) ([]erasure.User, error) {
	f.cutoff = cutoff
	return f.users, nil
}

func (f *fakeStore) HardDelete(_ context.Context, user erasure.User) error {
	f.removed = append(f.removed, user.ID)
	return nil
}

// The account is the only record that something is left to erase, so it must
// outlast a service that is down.
func TestAccountIsKeptUntilEveryServiceHasErasedIt(t *testing.T) {
	stuck, fine := erasure.User{ID: uuid.New()}, erasure.User{ID: uuid.New()}
	store := &fakeStore{users: []erasure.User{stuck, fine}}
	down := true
	ok := func(context.Context, erasure.User) error { return nil }
	r := New(store, map[string]erasure.Func{
		"scripts": ok,
		"billing": func(_ context.Context, u erasure.User) error {
			if down && u.ID == stuck.ID {
				return errors.New("down")
			}
			return nil
		},
	}, time.Hour, 30*24*time.Hour)

	if err := r.Sweep(context.Background()); err == nil {
		t.Error("an incomplete sweep reported success, so it wouldn't be retried")
	}
	if !slices.Equal(store.removed, []uuid.UUID{fine.ID}) {
		t.Fatalf("removed %v, want only the account every service erased", store.removed)
	}
	if age := time.Since(store.cutoff); age < 30*24*time.Hour || age > 30*24*time.Hour+time.Minute {
		t.Errorf("cutoff is %v ago, want 30 days", age)
	}

	down = false
	store.users = store.users[:1]
	if err := r.Sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(store.removed, stuck.ID) {
		t.Error("the account wasn't removed on retry")
	}
}
