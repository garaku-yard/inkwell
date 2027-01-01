package orgcleanup

import (
	"context"
	"database/sql"
	"encoding/json"
	"time"

	"github.com/google/uuid"

	"inkwell/server/pkg/events"
	"inkwell/server/pkg/outbox"
)

// OutboxTable holds the workspace service's pending events.
const OutboxTable = "workspace_outbox"

// PostgresStore implements Store on the workspace database.
type PostgresStore struct {
	db     *sql.DB
	outbox outbox.Store
}

// NewPostgresStore builds a PostgresStore.
func NewPostgresStore(db *sql.DB, ob outbox.Store) *PostgresStore {
	return &PostgresStore{db: db, outbox: ob}
}

func (s *PostgresStore) List(ctx context.Context) ([]Org, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, owner_id, unpaid_since, first_warning_at, final_warning_at
		FROM organizations ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Org
	for rows.Next() {
		var o Org
		if err := rows.Scan(&o.ID, &o.Name, &o.OwnerID, &o.UnpaidSince, &o.FirstWarningAt, &o.FinalWarningAt); err != nil {
			return nil, err
		}
		out = append(out, o)
	}
	return out, rows.Err()
}

func (s *PostgresStore) StartClock(ctx context.Context, id uuid.UUID, now time.Time) error {
	_, err := s.db.ExecContext(ctx, `UPDATE organizations SET unpaid_since = $2 WHERE id = $1 AND unpaid_since IS NULL`, id, now)
	return err
}

func (s *PostgresStore) ClearClock(ctx context.Context, id uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, clearClockSQL+` WHERE id = $1`, id)
	return err
}

// ClearAll forgets every org's progress. It runs while deletion is switched off,
// so switching it on again gives everyone the full period.
func (s *PostgresStore) ClearAll(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, clearClockSQL+` WHERE unpaid_since IS NOT NULL`)
	return err
}

const clearClockSQL = `UPDATE organizations SET unpaid_since = NULL, first_warning_at = NULL, final_warning_at = NULL`

func (s *PostgresStore) Warn(ctx context.Context, org Org, final bool, now time.Time) error {
	query := `UPDATE organizations SET first_warning_at = $2 WHERE id = $1 AND unpaid_since IS NOT NULL AND first_warning_at IS NULL`
	after := org.Retention
	after.FirstWarningAt = &now
	if final {
		query = `UPDATE organizations SET final_warning_at = $2 WHERE id = $1 AND first_warning_at IS NOT NULL AND final_warning_at IS NULL`
		after = org.Retention
		after.FinalWarningAt = &now
	}
	payload, err := json.Marshal(events.OrgDeletionWarning{
		OrgID: org.ID.String(), OrgName: org.Name, OwnerID: org.OwnerID.String(), DeletesAt: *after.DeletesAt(),
	})
	if err != nil {
		return err
	}
	return outbox.RunInTx(ctx, s.db, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, query, org.ID, now)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return err // another instance got here first
		}
		return s.outbox.EnqueueTx(ctx, tx, outbox.Event{Type: events.EventTypeOrgDeletionWarning, Payload: payload})
	})
}

func (s *PostgresStore) WarningsSent(ctx context.Context, org Org) (bool, error) {
	var sent int
	err := s.db.QueryRowContext(ctx, `
		SELECT COUNT(*) FROM workspace_outbox
		WHERE event_type = $1 AND payload->>'org_id' = $2 AND created_at >= $3 AND published_at IS NOT NULL`,
		events.EventTypeOrgDeletionWarning, org.ID.String(), *org.UnpaidSince).Scan(&sent)
	return sent >= 2, err
}

func (s *PostgresStore) Delete(ctx context.Context, id uuid.UUID) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM organizations WHERE id = $1 AND final_warning_at IS NOT NULL`, id)
	return err
}
