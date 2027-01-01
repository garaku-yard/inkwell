package service

import (
	"context"
	"errors"
	"testing"

	"github.com/google/uuid"

	"inkwell/server/internal/workspace/domain"
	"inkwell/server/internal/workspace/repository"
)

// roleRepo is one org and one workspace with the same owner. It records the
// roles written.
type roleRepo struct {
	repository.WorkspaceRepository
	owner   uuid.UUID
	written []domain.MemberRole
}

func (r *roleRepo) GetOrganizationByID(context.Context, uuid.UUID) (*domain.Organization, error) {
	return &domain.Organization{OwnerID: r.owner}, nil
}
func (r *roleRepo) GetWorkspaceByID(context.Context, uuid.UUID) (*domain.Workspace, error) {
	return &domain.Workspace{OwnerID: r.owner}, nil
}
func (r *roleRepo) UpdateOrgMemberRole(_ context.Context, _, _ uuid.UUID, role domain.MemberRole) error {
	r.written = append(r.written, role)
	return nil
}
func (r *roleRepo) UpdateMemberRole(_ context.Context, _, _ uuid.UUID, role domain.MemberRole) error {
	r.written = append(r.written, role)
	return nil
}
func (r *roleRepo) GetOrgMember(context.Context, uuid.UUID, uuid.UUID) (*domain.OrgMember, error) {
	return &domain.OrgMember{}, nil
}
func (r *roleRepo) GetMember(context.Context, uuid.UUID, uuid.UUID) (*domain.WorkspaceMember, error) {
	return &domain.WorkspaceMember{}, nil
}

// Only the owner can give the org away, and not to themselves.
func TestTransferNeedsTheOwner(t *testing.T) {
	ctx, id, member := context.Background(), uuid.New(), uuid.New()
	repo := &roleRepo{owner: uuid.New()} // has no TransferOrganization: reaching it panics
	s := &workspaceService{repo: repo}
	if _, err := s.TransferOrganization(ctx, id, member, uuid.New()); !errors.Is(err, domain.ErrNotOwner) {
		t.Errorf("by a member: err = %v, want ErrNotOwner", err)
	}
	if _, err := s.TransferOrganization(ctx, id, repo.owner, repo.owner); !errors.Is(err, domain.ErrAlreadyOwner) {
		t.Errorf("to themselves: err = %v, want ErrAlreadyOwner", err)
	}
}

// An admin may change roles, so the roles themselves need limits: nobody can be
// made owner, who controls billing, and the owner can't be demoted.
func TestRoleChangesCannotTouchOwnership(t *testing.T) {
	ctx, id, member := context.Background(), uuid.New(), uuid.New()
	repo := &roleRepo{owner: uuid.New()}
	s := &workspaceService{repo: repo}
	for name, change := range map[string]func(user uuid.UUID, role domain.MemberRole) error{
		"org": func(u uuid.UUID, r domain.MemberRole) error {
			_, err := s.UpdateOrgMemberRole(ctx, id, u, r)
			return err
		},
		"workspace": func(u uuid.UUID, r domain.MemberRole) error {
			_, err := s.UpdateMemberRole(ctx, id, u, r)
			return err
		},
	} {
		repo.written = nil
		if err := change(member, domain.MemberRoleOwner); !errors.Is(err, domain.ErrInvalidRole) {
			t.Errorf("%s: making a member owner: err = %v", name, err)
		}
		if err := change(member, "superuser"); !errors.Is(err, domain.ErrInvalidRole) {
			t.Errorf("%s: unknown role: err = %v", name, err)
		}
		if err := change(repo.owner, domain.MemberRoleViewer); !errors.Is(err, domain.ErrOwnerRoleFixed) {
			t.Errorf("%s: demoting the owner: err = %v", name, err)
		}
		if len(repo.written) != 0 {
			t.Errorf("%s: wrote %v despite refusing", name, repo.written)
		}
		if err := change(member, domain.MemberRoleAdmin); err != nil || len(repo.written) != 1 {
			t.Errorf("%s: an ordinary change failed: %v", name, err)
		}
	}
	if _, err := s.InviteOrgMember(ctx, id, "a@b.co", "owner", member); !errors.Is(err, domain.ErrInvalidRole) {
		t.Errorf("org invite as owner: err = %v", err)
	}
	if _, err := s.InviteMember(ctx, id, "a@b.co", "owner", member); !errors.Is(err, domain.ErrInvalidRole) {
		t.Errorf("workspace invite as owner: err = %v", err)
	}
}
