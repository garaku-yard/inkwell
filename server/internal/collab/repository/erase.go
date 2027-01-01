package repository

import (
	"context"
	"database/sql"

	"inkwell/server/pkg/erasure"
	"inkwell/server/pkg/outbox"
)

// erasedComment replaces a comment that other people have replied to.
const erasedComment = "[deleted]"

// EraseUser removes the user's comments, memberships, invitations and edit
// sessions. Deleting a comment takes its replies with it, so one that other
// people answered is emptied and loses its author instead. Projects the user
// owned are cleared separately, by the project.deleted events scripts sends.
func EraseUser(db *sql.DB) erasure.Func {
	return func(ctx context.Context, user erasure.User) error {
		return outbox.RunInTx(ctx, db, func(tx *sql.Tx) error {
			for {
				res, err := tx.ExecContext(ctx, `
					DELETE FROM comments c WHERE user_id = $1
					AND NOT EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = c.comment_id)`, user.ID)
				if err != nil {
					return err
				}
				if n, err := res.RowsAffected(); err != nil {
					return err
				} else if n == 0 {
					break
				}
			}
			return erasure.ExecTx(ctx, tx,
				erasure.Statement{Query: `UPDATE comments SET user_id = '00000000-0000-0000-0000-000000000000', content = $2, updated_at = NOW() WHERE user_id = $1`, Args: []any{user.ID, erasedComment}},
				erasure.Statement{Query: `DELETE FROM collaborators WHERE user_id = $1`, Args: []any{user.ID}},
				erasure.Statement{Query: `DELETE FROM invitations WHERE inviter_id = $1 OR lower(email) = lower($2)`, Args: []any{user.ID, user.Email}},
				erasure.Statement{Query: `DELETE FROM edit_sessions WHERE user_id = $1`, Args: []any{user.ID}},
				erasure.PublishedEvents("collab_outbox", user),
			)
		})
	}
}
