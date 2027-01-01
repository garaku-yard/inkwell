//go:build dbintegration

package orgcleanup_test

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"

	aisettingsrepo "inkwell/server/internal/aisettings/repository"
	billingrepo "inkwell/server/internal/billing/repository"
	billingservice "inkwell/server/internal/billing/service"
	collabrepo "inkwell/server/internal/collab/repository"
	identityrepo "inkwell/server/internal/identity/repository"
	notificationsrepo "inkwell/server/internal/notifications/repository"
	scriptsrepo "inkwell/server/internal/scripts/repository"
	scriptsservice "inkwell/server/internal/scripts/service"
	workspacerepo "inkwell/server/internal/workspace/repository"
	"inkwell/server/pkg/erasure"
	"inkwell/server/pkg/events"
	"inkwell/server/pkg/outbox"
	"inkwell/server/pkg/paddle"
)

var (
	gone  = erasure.User{ID: uuid.New(), Email: "Gone@example.com"}
	other = erasure.User{ID: uuid.New(), Email: "other@example.com"}
)

func count(t *testing.T, db *sql.DB, query string, args ...any) int {
	t.Helper()
	var n int
	must(t, db.QueryRow(query, args...).Scan(&n))
	return n
}

// check runs erase twice, as a retry would, then compares counts.
func check(t *testing.T, db *sql.DB, erase erasure.Func, want map[string]int) {
	t.Helper()
	must(t, erase(context.Background(), gone))
	must(t, erase(context.Background(), gone))
	for query, n := range want {
		if got := count(t, db, query); got != n {
			t.Errorf("%s = %d, want %d", query, got, n)
		}
	}
}

func TestEraseScripts(t *testing.T) {
	db := open(t, "scripts")
	box := outbox.NewPostgresStore(db, "scripts_outbox")
	svc := scriptsservice.NewScriptsService(db, scriptsrepo.NewRepository(db), box, nil, &events.NoopPublisher{}, nil)
	mine, org, theirs := uuid.New(), uuid.New(), uuid.New()
	exec(t, db, `INSERT INTO projects (project_id, title, owner_id, deleted_at) VALUES ($1, 'Mine', $2, NULL), ($3, 'Binned', $2, NOW())`, mine, gone.ID, uuid.New())
	exec(t, db, `INSERT INTO projects (project_id, title, owner_id, org_id) VALUES ($1, 'Org', $2, $3)`, org, gone.ID, uuid.New())
	exec(t, db, `INSERT INTO projects (project_id, title, owner_id) VALUES ($1, 'Theirs', $2)`, theirs, other.ID)
	exec(t, db, `INSERT INTO vault_files (project_id, path) VALUES ($1, 'a.md')`, mine)
	exec(t, db, `INSERT INTO scripts_outbox (event_type, payload, published_at) VALUES ('project.created', json_build_object('owner_id', $1::text), NOW())`, gone.ID)
	check(t, db, svc.EraseUser, map[string]int{
		`SELECT COUNT(*) FROM projects`:    2, // the org's and the other person's
		`SELECT COUNT(*) FROM vault_files`: 0,
		// One project.deleted for each project, still to be sent; the old event is gone.
		`SELECT COUNT(*) FROM scripts_outbox`:                             2,
		`SELECT COUNT(*) FROM scripts_outbox WHERE published_at IS NULL`:  2,
		`SELECT COUNT(*) FROM projects WHERE title IN ('Mine', 'Binned')`: 0,
	})
}

func TestEraseCollab(t *testing.T) {
	db := open(t, "collab")
	project := uuid.New()
	comment := func(user uuid.UUID, text string, parent *uuid.UUID) uuid.UUID {
		id := uuid.New()
		exec(t, db, `INSERT INTO comments (comment_id, project_id, user_id, content, parent_id) VALUES ($1, $2, $3, $4, $5)`, id, project, user, text, parent)
		return id
	}
	// gone > gone > other: both of theirs hold up someone else's reply.
	root := comment(gone.ID, "secret root", nil)
	mid := comment(gone.ID, "secret middle", &root)
	comment(other.ID, "reply", &mid)
	// gone > gone: nobody else is in this thread.
	alone := comment(gone.ID, "secret alone", nil)
	comment(gone.ID, "secret alone reply", &alone)
	exec(t, db, `INSERT INTO collaborators (project_id, user_id, role, invited_by) VALUES ($1, $2, 'editor', $3), ($1, $3, 'editor', $3)`, project, gone.ID, other.ID)
	exec(t, db, `INSERT INTO invitations (project_id, inviter_id, email, role, token, expires_at) VALUES ($1, $2, 'gone@EXAMPLE.com', 'editor', 'a', NOW()), ($1, $2, 'else@example.com', 'editor', 'b', NOW())`, project, other.ID)
	exec(t, db, `INSERT INTO edit_sessions (project_id, user_id) VALUES ($1, $2)`, project, gone.ID)
	check(t, db, collabrepo.EraseUser(db), map[string]int{
		`SELECT COUNT(*) FROM comments`:                                            3,
		`SELECT COUNT(*) FROM comments WHERE content = '[deleted]'`:                2,
		`SELECT COUNT(*) FROM comments WHERE content = 'reply'`:                    1,
		`SELECT COUNT(*) FROM comments WHERE content LIKE 'secret%'`:               0,
		`SELECT COUNT(*) FROM collaborators`:                                       1,
		`SELECT COUNT(*) FROM invitations`:                                         1,
		`SELECT COUNT(*) FROM edit_sessions`:                                       0,
		`SELECT COUNT(*) FROM comments WHERE user_id = '` + gone.ID.String() + `'`: 0,
	})
}

func TestEraseWorkspace(t *testing.T) {
	db := open(t, "workspace")
	org := uuid.New()
	exec(t, db, `INSERT INTO organizations (id, name, slug, owner_id) VALUES ($1, 'Org', 'org', $2)`, org, gone.ID)
	erase := workspacerepo.EraseUser(db)
	if err := erase(context.Background(), gone); !errors.Is(err, erasure.ErrStillOwnsOrg) {
		t.Fatalf("erasing an org's owner: err = %v, want ErrStillOwnsOrg", err)
	}
	exec(t, db, `UPDATE organizations SET owner_id = $1`, other.ID)
	exec(t, db, `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, org, other.ID)
	exec(t, db, `INSERT INTO org_invites (org_id, email, role, token, invited_by, expires_at) VALUES ($1, 'gone@example.com', 'editor', 'a', $2, NOW())`, org, other.ID)
	exec(t, db, `INSERT INTO workspaces (name, slug, type, owner_id) VALUES ('Mine', 'mine', 'personal', $1), ('Theirs', 'theirs', 'personal', $2)`, gone.ID, other.ID)
	check(t, db, erase, map[string]int{
		`SELECT COUNT(*) FROM organizations`: 1,
		`SELECT COUNT(*) FROM org_members`:   1,
		`SELECT COUNT(*) FROM org_invites`:   0,
		`SELECT COUNT(*) FROM workspaces`:    1,
	})
}

func TestEraseAISettingsAndNotifications(t *testing.T) {
	ai := open(t, "aisettings")
	must(t, aisettingsrepo.EraseUser(ai)(context.Background(), gone))

	db := open(t, "notifications")
	for _, u := range []erasure.User{gone, other} {
		exec(t, db, `INSERT INTO notifications (user_id, type, title, body) VALUES ($1, 'x', 't', 'b')`, u.ID)
		exec(t, db, `INSERT INTO notification_preferences (user_id) VALUES ($1)`, u.ID)
		exec(t, db, `INSERT INTO delivery_log (dedup_key) VALUES ('email:event:1:' || $1), ('email:event:2:' || $2)`, u.ID.String(), u.Email)
	}
	check(t, db, notificationsrepo.EraseUser(db), map[string]int{
		`SELECT COUNT(*) FROM notifications`:            1,
		`SELECT COUNT(*) FROM notification_preferences`: 1,
		`SELECT COUNT(*) FROM delivery_log`:             2,
	})
}

// endings records which subscriptions were ended at the gateway.
type endings struct {
	billingservice.SubscriptionUpdater
	ids []string
}

func (e *endings) EndSubscription(_ context.Context, id string) error {
	e.ids = append(e.ids, id)
	return nil
}

func (e *endings) CancelSubscription(context.Context, string) (*paddle.Subscription, error) {
	panic("must end now, not at the next renewal")
}

func TestEndThenEraseBilling(t *testing.T) {
	db := open(t, "billing")
	ctx := context.Background()
	var tier, gateway uuid.UUID
	must(t, db.QueryRow(`SELECT id FROM subscription_tiers LIMIT 1`).Scan(&tier))
	must(t, db.QueryRow(`SELECT id FROM payment_gateways LIMIT 1`).Scan(&gateway))
	// Bought twice: both have to stop.
	for id, user := range map[string]uuid.UUID{"sub_a": gone.ID, "sub_b": gone.ID, "sub_c": other.ID} {
		exec(t, db, `INSERT INTO user_subscriptions (user_id, tier_id, gateway_id, external_subscription_id, external_customer_id, status, billing_cycle, current_period_start, current_period_end)
			VALUES ($1, $2, $3, $4, 'ctm', 'active', 'monthly', NOW(), NOW() + INTERVAL '30 days')`, user, tier, gateway, id)
	}
	up := &endings{}
	repo := billingrepo.NewPostgresRepository(db)
	svc := billingservice.NewBillingService(db, repo, outbox.NewPostgresStore(db, "billing_outbox"), &events.NoopPublisher{}, billingservice.PaymentConfig{Updater: up}, nil)
	must(t, repo.TrackUsage(ctx, gone.ID, "projects", 1))
	must(t, svc.EndSubscriptions(ctx, gone.ID))
	must(t, svc.EndSubscriptions(ctx, gone.ID))
	if len(up.ids) != 2 {
		t.Fatalf("ended %v, want sub_a and sub_b once each", up.ids)
	}
	exec(t, db, `UPDATE billing_outbox SET published_at = NOW()`)
	check(t, db, billingrepo.EraseUser(db), map[string]int{
		`SELECT COUNT(*) FROM user_subscriptions`:                         1,
		`SELECT COUNT(*) FROM user_subscriptions WHERE status = 'active'`: 1,
		`SELECT COUNT(*) FROM user_usage_totals`:                          0,
		`SELECT COUNT(*) FROM usage_events`:                               0,
		`SELECT COUNT(*) FROM billing_outbox`:                             0,
	})
}

func TestOnlyExpiredAccountsAreRemoved(t *testing.T) {
	db := open(t, "identity")
	ctx := context.Background()
	repo := identityrepo.NewUserRepository(db)
	now := time.Now()
	recent := erasure.User{ID: uuid.New(), Email: "recent@example.com"}
	for i, u := range []struct {
		erasure.User
		deleted any
	}{{gone, now.AddDate(0, 0, -31)}, {recent, now.AddDate(0, 0, -29)}, {other, nil}} {
		exec(t, db, `INSERT INTO users (user_id, email, username, user_tag, password_hash, first_name, last_name, deleted_at) VALUES ($1, $2, $3, '0001', 'x', 'A', 'B', $4)`, u.ID, u.Email, "user"+string(rune('a'+i)), u.deleted)
		exec(t, db, `INSERT INTO identity_outbox (event_type, payload, published_at) VALUES ('user.created', json_build_object('email', $1::text), NOW())`, u.Email)
	}
	due, err := repo.DeletedBefore(ctx, now.AddDate(0, 0, -30))
	must(t, err)
	if len(due) != 1 || due[0] != gone {
		t.Fatalf("due = %v, want only the account deleted 31 days ago", due)
	}
	must(t, repo.HardDelete(ctx, gone))
	must(t, repo.HardDelete(ctx, other)) // never deleted by its owner, so it stays
	if n := count(t, db, `SELECT COUNT(*) FROM users`); n != 2 {
		t.Errorf("%d users left, want 2", n)
	}
	if n := count(t, db, `SELECT COUNT(*) FROM identity_outbox WHERE payload::text LIKE '%Gone@%'`); n != 0 {
		t.Error("the sign-up event still names them")
	}
}
