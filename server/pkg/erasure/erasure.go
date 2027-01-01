// Package erasure lets each service remove what it holds about a deleted
// account. Every service registers a Func; the identity service calls them all
// before it drops the account itself.
package erasure

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"

	"github.com/google/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	commonpb "inkwell/server/pkg/grpc/common"
	"inkwell/server/pkg/outbox"
)

// User identifies the account being erased.
type User struct {
	ID    uuid.UUID
	Email string
}

// Func removes everything a service holds about user. It must be safe to repeat:
// an erasure that fails in one service is retried in all of them.
type Func func(ctx context.Context, user User) error

type server struct {
	commonpb.UnimplementedUserEraserServer
	erase Func
}

// Register serves erase on s.
func Register(s grpc.ServiceRegistrar, erase Func) {
	commonpb.RegisterUserEraserServer(s, server{erase: erase})
}

func (s server) EraseUser(ctx context.Context, req *commonpb.EraseUserRequest) (*commonpb.EraseUserResponse, error) {
	id, err := uuid.Parse(req.GetUserId())
	if err != nil || id == uuid.Nil || req.GetEmail() == "" {
		return nil, status.Error(codes.InvalidArgument, "user_id and email are required")
	}
	if err := s.erase(ctx, User{ID: id, Email: req.GetEmail()}); err != nil {
		slog.Error("erase user failed", "user_id", id, "error", err)
		return nil, status.Error(codes.Internal, "could not erase user")
	}
	return &commonpb.EraseUserResponse{}, nil
}

// Remote returns a Func that asks the service behind conn.
func Remote(conn grpc.ClientConnInterface) Func {
	client := commonpb.NewUserEraserClient(conn)
	return func(ctx context.Context, user User) error {
		_, err := client.EraseUser(ctx, &commonpb.EraseUserRequest{UserId: user.ID.String(), Email: user.Email})
		return err
	}
}

// Statement is one query and its arguments.
type Statement struct {
	Query string
	Args  []any
}

// Exec runs statements in one transaction.
func Exec(ctx context.Context, db *sql.DB, statements ...Statement) error {
	return outbox.RunInTx(ctx, db, func(tx *sql.Tx) error { return ExecTx(ctx, tx, statements...) })
}

// ExecTx runs statements in tx.
func ExecTx(ctx context.Context, tx *sql.Tx, statements ...Statement) error {
	for _, s := range statements {
		if _, err := tx.ExecContext(ctx, s.Query, s.Args...); err != nil {
			return fmt.Errorf("%s: %w", s.Query, err)
		}
	}
	return nil
}

// PublishedEvents removes the events in an outbox table that name the user. They
// are kept after sending, so they would outlive the account. Unsent ones stay.
func PublishedEvents(table string, user User) Statement {
	return Statement{
		`DELETE FROM ` + table + ` WHERE published_at IS NOT NULL
		 AND (strpos(payload::text, $1) > 0 OR strpos(lower(payload::text), lower($2)) > 0)`,
		[]any{user.ID.String(), `"` + user.Email + `"`},
	}
}

// ErrStillOwnsOrg means the account can't be erased without taking an
// organization away from its members.
var ErrStillOwnsOrg = errors.New("user still owns an organization")
