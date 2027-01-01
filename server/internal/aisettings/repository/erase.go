package repository

import (
	"context"
	"database/sql"

	"inkwell/server/pkg/erasure"
)

// EraseUser removes the AI providers and keys the user saved.
func EraseUser(db *sql.DB) erasure.Func {
	return func(ctx context.Context, user erasure.User) error {
		return erasure.Exec(ctx, db, erasure.Statement{Query: `DELETE FROM user_ai_providers WHERE user_id = $1`, Args: []any{user.ID}})
	}
}
