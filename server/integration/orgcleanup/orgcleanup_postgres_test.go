//go:build dbintegration

// Package orgcleanup_test checks the SQL behind deleting unpaid organizations.
package orgcleanup_test

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	_ "github.com/lib/pq"

	scriptsrepo "inkwell/server/internal/scripts/repository"
	workspacerepo "inkwell/server/internal/workspace/repository"

	"inkwell/server/internal/workspace/domain"
	"inkwell/server/internal/workspace/orgcleanup"
	"inkwell/server/pkg/outbox"
)

func TestWarnedOrgIsDeletedAndOthersAreKept(t *testing.T) {
	db := open(t, "workspace")
	ctx := context.Background()
	store := orgcleanup.NewPostgresStore(db, outbox.NewPostgresStore(db, orgcleanup.OutboxTable))
	id, other := uuid.New(), uuid.New()
	for _, org := range []uuid.UUID{id, other} {
		exec(t, db, `INSERT INTO organizations (id, name, slug, owner_id) VALUES ($1, 'Org', $2, $3)`, org, org.String(), uuid.New())
	}
	get := func() orgcleanup.Org {
		t.Helper()
		orgs, err := store.List(ctx)
		must(t, err)
		for _, o := range orgs {
			if o.ID == id {
				return o
			}
		}
		t.Fatal("org missing")
		return orgcleanup.Org{}
	}

	now := time.Now()
	must(t, store.StartClock(ctx, id, now))
	must(t, store.Delete(ctx, id))
	get() // an org that was never warned can't be deleted

	org := get()
	must(t, store.Warn(ctx, org, false, now))
	must(t, store.Warn(ctx, org, false, now)) // a second instance, same step
	must(t, store.Warn(ctx, get(), true, now))
	var queued int
	must(t, db.QueryRow(`SELECT COUNT(*) FROM workspace_outbox`).Scan(&queued))
	if queued != 2 {
		t.Fatalf("queued %d warnings, want 2", queued)
	}

	loaded, err := workspacerepo.NewWorkspaceRepository(db).GetOrganizationByID(ctx, id)
	must(t, err)
	if loaded.DeletesAt() == nil {
		t.Error("the org doesn't report when it will be deleted")
	}

	if sent, err := store.WarningsSent(ctx, get()); err != nil || sent {
		t.Fatalf("sent = %v, %v before publishing; want false", sent, err)
	}
	exec(t, db, `UPDATE workspace_outbox SET published_at = NOW()`)
	if sent, err := store.WarningsSent(ctx, get()); err != nil || !sent {
		t.Fatalf("sent = %v, %v after publishing; want true", sent, err)
	}

	must(t, store.Delete(ctx, id))
	orgs, err := store.List(ctx)
	must(t, err)
	if len(orgs) != 1 || orgs[0].ID != other {
		t.Fatalf("left with %v, want only the other org", orgs)
	}

	must(t, store.StartClock(ctx, other, now))
	must(t, store.ClearAll(ctx))
	orgs, err = store.List(ctx)
	must(t, err)
	if orgs[0].UnpaidSince != nil {
		t.Error("ClearAll left progress behind")
	}
}

func TestTransferredOrgHasOneOwnerAndAFreshClock(t *testing.T) {
	db := open(t, "workspace")
	ctx := context.Background()
	repo := workspacerepo.NewWorkspaceRepository(db)
	org, old, next := uuid.New(), uuid.New(), uuid.New()
	exec(t, db, `INSERT INTO organizations (id, name, slug, owner_id, unpaid_since, first_warning_at) VALUES ($1, 'Org', 'org', $2, NOW(), NOW())`, org, old)
	exec(t, db, `INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'editor')`, org, old, next)

	if err := repo.TransferOrganization(ctx, org, old, uuid.New()); !errors.Is(err, domain.ErrMemberNotFound) {
		t.Fatalf("transfer to a stranger: err = %v, want ErrMemberNotFound", err)
	}
	unchanged, err := repo.GetOrganizationByID(ctx, org)
	must(t, err)
	if unchanged.OwnerID != old || unchanged.UnpaidSince == nil {
		t.Fatalf("a refused transfer changed the org: %+v", unchanged)
	}

	must(t, repo.TransferOrganization(ctx, org, old, next))
	got, err := repo.GetOrganizationByID(ctx, org)
	must(t, err)
	if got.OwnerID != next || got.UnpaidSince != nil || got.FirstWarningAt != nil {
		t.Errorf("org = %+v, want the new owner and no warnings", got)
	}
	for user, want := range map[uuid.UUID]domain.MemberRole{old: domain.MemberRoleAdmin, next: domain.MemberRoleOwner} {
		m, err := repo.GetOrgMember(ctx, org, user)
		must(t, err)
		if m.Role != want {
			t.Errorf("role = %s, want %s", m.Role, want)
		}
	}
	must(t, repo.RemoveOrgMember(ctx, org, old))
}

func TestOrgProjectsAreRemovedOutright(t *testing.T) {
	db := open(t, "scripts")
	ctx := context.Background()
	org, mine, personal := uuid.New(), uuid.New(), uuid.New()
	exec(t, db, `INSERT INTO projects (project_id, title, owner_id, org_id) VALUES ($1, 'Org novel', $2, $3)`, mine, uuid.New(), org)
	exec(t, db, `INSERT INTO projects (project_id, title, owner_id) VALUES ($1, 'Personal', $2)`, personal, uuid.New())
	exec(t, db, `INSERT INTO scenes (scene_id, project_id, scene_heading, order_index) VALUES ($1, $2, 'One', 0)`, uuid.New(), mine)

	must(t, outbox.RunInTx(ctx, db, func(tx *sql.Tx) error {
		deleted, err := scriptsrepo.NewRepository(db).Project.HardDeleteOrgProjectsTx(ctx, tx, org)
		if len(deleted) != 1 || deleted[0].ID != mine {
			t.Errorf("deleted %v, want the org's project", deleted)
		}
		return err
	}))
	var left uuid.UUID
	must(t, db.QueryRow(`SELECT project_id FROM projects`).Scan(&left)) // no tombstone either
	var scenes int
	must(t, db.QueryRow(`SELECT COUNT(*) FROM scenes`).Scan(&scenes))
	if left != personal || scenes != 0 {
		t.Errorf("left project %s and %d scenes, want only the personal project", left, scenes)
	}
}

// open gives the test its own schema with every migration of service applied.
func open(t *testing.T, service string) *sql.DB {
	t.Helper()
	dsn := os.Getenv("ORGCLEANUP_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("ORGCLEANUP_TEST_DATABASE_URL is required")
	}
	schema := "orgcleanup_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	sep := "?"
	if strings.Contains(dsn, "?") {
		sep = "&"
	}
	db, err := sql.Open("postgres", dsn+sep+"search_path="+schema+",public")
	must(t, err)
	t.Cleanup(func() {
		_, _ = db.Exec(`DROP SCHEMA ` + schema + ` CASCADE`)
		_ = db.Close()
	})
	exec(t, db, `CREATE SCHEMA `+schema)
	files, err := filepath.Glob("../../internal/" + service + "/migrations/*.up.sql")
	must(t, err)
	if len(files) == 0 {
		t.Fatal("no migrations found")
	}
	sort.Strings(files)
	for _, f := range files {
		body, err := os.ReadFile(f)
		must(t, err)
		if _, err := db.Exec(string(body)); err != nil {
			t.Fatalf("%s: %v", f, err)
		}
	}
	return db
}

func exec(t *testing.T, db *sql.DB, query string, args ...any) {
	t.Helper()
	_, err := db.Exec(query, args...)
	must(t, err)
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
