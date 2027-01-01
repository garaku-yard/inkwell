package repository

import (
	"context"
	"database/sql"

	"inkwell/server/pkg/erasure"
	"inkwell/server/pkg/outbox"
)

// EraseUser removes the user's own workspaces, their memberships and the
// invitations they sent or were sent. Deleting an account is refused while it
// belongs to an organization, so owning one here means something went wrong.
func EraseUser(db *sql.DB) erasure.Func {
	return func(ctx context.Context, user erasure.User) error {
		return outbox.RunInTx(ctx, db, func(tx *sql.Tx) error {
			var owns bool
			if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM organizations WHERE owner_id = $1)`, user.ID).Scan(&owns); err != nil {
				return err
			}
			if owns {
				return erasure.ErrStillOwnsOrg
			}
			return erasure.ExecTx(ctx, tx,
				erasure.Statement{Query: `DELETE FROM workspaces WHERE owner_id = $1`, Args: []any{user.ID}},
				erasure.Statement{Query: `DELETE FROM workspace_members WHERE user_id = $1`, Args: []any{user.ID}},
				erasure.Statement{Query: `DELETE FROM workspace_invites WHERE invited_by = $1 OR lower(email) = lower($2)`, Args: []any{user.ID, user.Email}},
				erasure.Statement{Query: `DELETE FROM org_members WHERE user_id = $1`, Args: []any{user.ID}},
				erasure.Statement{Query: `DELETE FROM org_invites WHERE invited_by = $1 OR lower(email) = lower($2)`, Args: []any{user.ID, user.Email}},
				erasure.PublishedEvents("workspace_outbox", user),
			)
		})
	}
}
