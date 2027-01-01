package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"inkwell/server/internal/gateway/contextx"
	billingpb "inkwell/server/pkg/grpc/billing"
	identitypb "inkwell/server/pkg/grpc/identity"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

// services is the identity, workspace and billing services, recording the steps
// that change something.
type services struct {
	identitypb.IdentityServiceClient
	workspacepb.WorkspaceServiceClient
	billingpb.BillingServiceClient
	orgs             []*workspacepb.Organization
	orgsErr, planErr error
	steps            []string
}

func (s *services) ListOrganizationsForUser(context.Context, *workspacepb.ListOrganizationsForUserRequest, ...grpc.CallOption) (*workspacepb.ListOrganizationsForUserResponse, error) {
	return &workspacepb.ListOrganizationsForUserResponse{Organizations: s.orgs}, s.orgsErr
}

func (s *services) GetUser(context.Context, *identitypb.GetUserRequest, ...grpc.CallOption) (*identitypb.GetUserResponse, error) {
	return &identitypb.GetUserResponse{User: &identitypb.User{}}, nil
}

func (s *services) EndSubscriptions(context.Context, *billingpb.EndSubscriptionsRequest, ...grpc.CallOption) (*billingpb.EndSubscriptionsResponse, error) {
	s.steps = append(s.steps, "plan")
	return &billingpb.EndSubscriptionsResponse{}, s.planErr
}

func (s *services) DeleteAccount(context.Context, *identitypb.DeleteAccountRequest, ...grpc.CallOption) (*identitypb.DeleteAccountResponse, error) {
	s.steps = append(s.steps, "account")
	return &identitypb.DeleteAccountResponse{}, nil
}

func TestDeleteAccount(t *testing.T) {
	studio := func(owner string) []*workspacepb.Organization {
		return []*workspacepb.Organization{{Name: "Studio", OwnerId: owner}}
	}
	for name, tc := range map[string]struct {
		svc       services
		wantCode  int
		wantSteps []string
		wantText  string
	}{
		"plan ends before the account goes": {wantCode: http.StatusOK, wantSteps: []string{"plan", "account"}},
		"an org member is refused": {
			svc: services{orgs: studio("boss")}, wantCode: http.StatusUnprocessableEntity, wantText: "Ask an admin",
		},
		"an org owner is told to hand over": {
			svc: services{orgs: studio("me")}, wantCode: http.StatusUnprocessableEntity, wantText: "Make another member the owner",
		},
		"unknown membership is refused": {
			svc: services{orgsErr: status.Error(codes.Unavailable, "down")}, wantCode: http.StatusServiceUnavailable,
		},
		"a plan that can't be ended keeps the account": {
			svc: services{planErr: errors.New("paddle down")}, wantCode: http.StatusServiceUnavailable, wantSteps: []string{"plan"}, wantText: "was not deleted",
		},
	} {
		t.Run(name, func(t *testing.T) {
			svc := tc.svc
			h := &AuthHandler{identityClient: &svc, workspaces: &svc, billing: &svc}
			r := httptest.NewRequest(http.MethodDelete, "/", nil)
			w := httptest.NewRecorder()
			h.DeleteAccount(w, r.WithContext(contextx.WithUserID(r.Context(), "me")))
			if w.Code != tc.wantCode || !strings.Contains(w.Body.String(), tc.wantText) {
				t.Errorf("got %d %s, want %d mentioning %q", w.Code, w.Body, tc.wantCode, tc.wantText)
			}
			if !slices.Equal(svc.steps, tc.wantSteps) {
				t.Errorf("steps = %v, want %v", svc.steps, tc.wantSteps)
			}
		})
	}
}

func TestRemoveAvatarStaysInItsFolder(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "avatars")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	photo, outside := filepath.Join(dir, "a.png"), filepath.Join(root, "b.png")
	for _, f := range []string{photo, outside} {
		if err := os.WriteFile(f, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, url := range []string{"", "https://example.com/a.png", avatarURLPrefix, avatarURLPrefix + "../b.png"} {
		removeAvatar(dir, url)
	}
	for _, f := range []string{photo, outside} {
		if _, err := os.Stat(f); err != nil {
			t.Fatalf("%s was removed", f)
		}
	}
	removeAvatar(dir, avatarURLPrefix+"a.png")
	if _, err := os.Stat(photo); !errors.Is(err, os.ErrNotExist) {
		t.Error("the photo is still there")
	}
}
