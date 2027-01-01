package repository

import (
	"context"
	"database/sql"

	"inkwell/server/pkg/erasure"
)

// EraseUser removes the user's notifications and preferences, and the delivery
// log entries that name them.
func EraseUser(db *sql.DB) erasure.Func {
	return func(ctx context.Context, user erasure.User) error {
		return erasure.Exec(ctx, db,
			erasure.Statement{Query: `DELETE FROM notifications WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{Query: `DELETE FROM notification_preferences WHERE user_id = $1`, Args: []any{user.ID}},
			erasure.Statement{
				Query: `DELETE FROM delivery_log WHERE strpos(dedup_key, $1) > 0 OR strpos(lower(dedup_key), lower($2)) > 0`,
				Args:  []any{user.ID.String(), ":" + user.Email},
			},
		)
	}
}
