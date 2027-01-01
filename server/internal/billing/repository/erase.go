package repository

import (
	"context"
	"database/sql"

	"inkwell/server/pkg/erasure"
)

// EraseUser removes the user's plan, limits and usage. End their subscription
// first: without these rows nothing here knows Paddle is still charging them.
// Paddle keeps its own invoices.
func EraseUser(db *sql.DB) erasure.Func {
	return func(ctx context.Context, user erasure.User) error {
		return erasure.Exec(ctx, db,
			erasure.Statement{
				Query: `DELETE FROM billing_audit_logs WHERE performed_by = $1 OR resource_id = $1::text
				        OR resource_id IN (SELECT id::text FROM user_subscriptions WHERE user_id = $1)`,
				Args: []any{user.ID},
			},
			erasure.Statement{Query: `DELETE FROM user_subscriptions WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{Query: `DELETE FROM usage_metrics WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{Query: `DELETE FROM user_limit_overrides WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{Query: `DELETE FROM user_usage_totals WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{Query: `DELETE FROM usage_events WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.PublishedEvents("billing_outbox", user),
		)
	}
}
