package workspace

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"inkwell/server/internal/gateway/apierror"
	"inkwell/server/internal/gateway/contextx"
	billingpb "inkwell/server/pkg/grpc/billing"
	scriptspb "inkwell/server/pkg/grpc/scripts"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

// fakeBillingClient returns a plan with a fixed business-workspace entitlement,
// a nil plan, or an error. Only GetEffectiveTier is exercised by the gate.
type fakeBillingClient struct {
	billingpb.BillingServiceClient
	allowed bool
	noPlan  bool
	err     error
	preview *billingpb.PreviewPlanChangeResponse
}

func (f *fakeBillingClient) PreviewPlanChange(_ context.Context, _ *billingpb.PreviewPlanChangeRequest, _ ...grpc.CallOption) (*billingpb.PreviewPlanChangeResponse, error) {
	return f.preview, f.err
}

func (f *fakeBillingClient) GetEffectiveTier(_ context.Context, _ *billingpb.GetEffectiveTierRequest, _ ...grpc.CallOption) (*billingpb.GetEffectiveTierResponse, error) {
	if f.err != nil {
		return nil, f.err
	}
	if f.noPlan {
		return &billingpb.GetEffectiveTierResponse{}, nil
	}
	return &billingpb.GetEffectiveTierResponse{
		Plan: &billingpb.Plan{BusinessWorkspaces: f.allowed},
	}, nil
}

func TestCheckBusinessWorkspaceEntitlement(t *testing.T) {
	tests := []struct {
		name    string
		billing *fakeBillingClient
		denied  bool
	}{
		{"business tier allows", &fakeBillingClient{allowed: true}, false},
		{"non-business tier denied", &fakeBillingClient{allowed: false}, true},
		{"billing error fails open", &fakeBillingClient{err: status.Error(codes.Unavailable, "down")}, false},
		{"nil plan fails open", &fakeBillingClient{noPlan: true}, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			h := &WorkspaceHandler{billingClient: tc.billing}
			err := h.checkBusinessWorkspaceEntitlement(context.Background(), "user-1")
			if !tc.denied {
				if err != nil {
					t.Fatalf("expected allow, got %v", err)
				}
				return
			}
			var ae *apierror.Error
			if !errors.As(err, &ae) {
				t.Fatalf("error is %T, want *apierror.Error", err)
			}
			if ae.HTTPStatus != http.StatusForbidden {
				t.Errorf("status = %d, want %d", ae.HTTPStatus, http.StatusForbidden)
			}
		})
	}
}

func TestPreviewSeats(t *testing.T) {
	quote := &billingpb.PreviewPlanChangeResponse{DueNowCents: 2950, RecurringCents: 8850, Currency: "USD", BillingCycle: "monthly"}
	for name, tc := range map[string]struct {
		billing    *fakeBillingClient
		wantBilled bool
		wantErr    bool
	}{
		"paid plan is quoted":       {billing: &fakeBillingClient{preview: quote}, wantBilled: true},
		"no payment gateway":        {billing: &fakeBillingClient{err: status.Error(codes.FailedPrecondition, "off")}},
		"plan granted by hand":      {billing: &fakeBillingClient{err: status.Error(codes.NotFound, "none")}},
		"billing down is not free":  {billing: &fakeBillingClient{err: status.Error(codes.Unavailable, "down")}, wantErr: true},
		"unpaid plan is not quoted": {billing: &fakeBillingClient{err: status.Error(codes.AlreadyExists, "past due")}, wantErr: true},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := (&WorkspaceHandler{billingClient: tc.billing}).previewSeats(context.Background(), "owner", 3)
			if (err != nil) != tc.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
			}
			if err != nil {
				return
			}
			if got.Billed != tc.wantBilled {
				t.Errorf("billed = %v, want %v", got.Billed, tc.wantBilled)
			}
			if tc.wantBilled && (got.DueNowCents != 2950 || got.RecurringCents != 8850) {
				t.Errorf("preview = %+v", got)
			}
		})
	}
}

// seatBilling records every seat count it is asked to charge for.
type seatBilling struct {
	fakeBillingClient
	synced []int32
}

func (f *seatBilling) SyncSeats(_ context.Context, in *billingpb.SyncSeatsRequest, _ ...grpc.CallOption) (*billingpb.SyncSeatsResponse, error) {
	f.synced = append(f.synced, in.GetSeats())
	return &billingpb.SyncSeatsResponse{}, nil
}

// orgWorkspaces is a workspace service holding one old-style org workspace.
type orgWorkspaces struct {
	workspacepb.WorkspaceServiceClient
}

var oldOrg = &workspacepb.Workspace{Id: "w", Type: "org", OwnerId: "owner"}

func (orgWorkspaces) CreateOrgWorkspace(context.Context, *workspacepb.CreateOrgWorkspaceRequest, ...grpc.CallOption) (*workspacepb.CreateOrgWorkspaceResponse, error) {
	return &workspacepb.CreateOrgWorkspaceResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) AcceptInvite(context.Context, *workspacepb.AcceptInviteRequest, ...grpc.CallOption) (*workspacepb.AcceptInviteResponse, error) {
	return &workspacepb.AcceptInviteResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) GetWorkspace(context.Context, *workspacepb.GetWorkspaceRequest, ...grpc.CallOption) (*workspacepb.GetWorkspaceResponse, error) {
	return &workspacepb.GetWorkspaceResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) ListMembers(context.Context, *workspacepb.ListMembersRequest, ...grpc.CallOption) (*workspacepb.ListMembersResponse, error) {
	return &workspacepb.ListMembersResponse{Members: []*workspacepb.WorkspaceMember{
		{UserId: "admin", Role: "admin"}, {UserId: "editor", Role: "editor"}, {UserId: "viewer", Role: "viewer"},
	}}, nil
}

func (orgWorkspaces) UpdateWorkspace(context.Context, *workspacepb.UpdateWorkspaceRequest, ...grpc.CallOption) (*workspacepb.UpdateWorkspaceResponse, error) {
	return &workspacepb.UpdateWorkspaceResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) EnableCategory(context.Context, *workspacepb.EnableCategoryRequest, ...grpc.CallOption) (*workspacepb.EnableCategoryResponse, error) {
	return &workspacepb.EnableCategoryResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) DisableCategory(context.Context, *workspacepb.DisableCategoryRequest, ...grpc.CallOption) (*workspacepb.DisableCategoryResponse, error) {
	return &workspacepb.DisableCategoryResponse{Workspace: oldOrg}, nil
}

func (orgWorkspaces) InviteMember(context.Context, *workspacepb.InviteMemberRequest, ...grpc.CallOption) (*workspacepb.InviteMemberResponse, error) {
	return &workspacepb.InviteMemberResponse{InviteToken: "t"}, nil
}

func (orgWorkspaces) UpdateMemberRole(context.Context, *workspacepb.UpdateMemberRoleRequest, ...grpc.CallOption) (*workspacepb.UpdateMemberRoleResponse, error) {
	return &workspacepb.UpdateMemberRoleResponse{Member: &workspacepb.WorkspaceMember{}}, nil
}

func (orgWorkspaces) RemoveMember(context.Context, *workspacepb.RemoveMemberRequest, ...grpc.CallOption) (*workspacepb.RemoveMemberResponse, error) {
	return &workspacepb.RemoveMemberResponse{}, nil
}

// Seats are bought by the owner, who confirms the price. People joining or
// leaving an old org workspace must not change what the owner pays for.
func TestOldOrgWorkspacesLeavePurchasedSeatsAlone(t *testing.T) {
	billing := &seatBilling{fakeBillingClient: fakeBillingClient{allowed: true}}
	h := &WorkspaceHandler{client: orgWorkspaces{}, billingClient: billing}
	for name, tc := range map[string]struct {
		method, body string
		handle       http.HandlerFunc
	}{
		"create":        {http.MethodPost, `{"name":"Studio"}`, h.CreateOrgWorkspace},
		"accept invite": {http.MethodPost, "", h.AcceptInvite},
		"remove member": {http.MethodDelete, "", h.RemoveMember},
	} {
		r := httptest.NewRequest(tc.method, "/", strings.NewReader(tc.body))
		w := httptest.NewRecorder()
		tc.handle(w, r.WithContext(contextx.WithUserID(r.Context(), "owner")))
		if w.Code >= 300 {
			t.Errorf("%s: status %d: %s", name, w.Code, w.Body)
		}
	}
	if len(billing.synced) != 0 {
		t.Errorf("seats changed to %v, want no change", billing.synced)
	}
}

// ownedOrg records the order an org and its projects are deleted in.
type ownedOrg struct {
	workspacepb.WorkspaceServiceClient
	scriptspb.ScriptsServiceClient
	projectsErr error
	calls       []string
}

func (o *ownedOrg) GetOrgMember(_ context.Context, in *workspacepb.GetOrgMemberRequest, _ ...grpc.CallOption) (*workspacepb.GetOrgMemberResponse, error) {
	return &workspacepb.GetOrgMemberResponse{Member: &workspacepb.OrgMember{Role: in.GetUserId()}}, nil
}

func (o *ownedOrg) TransferOrganization(context.Context, *workspacepb.TransferOrganizationRequest, ...grpc.CallOption) (*workspacepb.TransferOrganizationResponse, error) {
	o.calls = append(o.calls, "transfer")
	return &workspacepb.TransferOrganizationResponse{Organization: &workspacepb.Organization{}}, nil
}

func (o *ownedOrg) DeleteOrganization(context.Context, *workspacepb.DeleteOrganizationRequest, ...grpc.CallOption) (*workspacepb.DeleteOrganizationResponse, error) {
	o.calls = append(o.calls, "org")
	return &workspacepb.DeleteOrganizationResponse{}, nil
}

func (o *ownedOrg) DeleteOrgProjects(context.Context, *scriptspb.DeleteOrgProjectsRequest, ...grpc.CallOption) (*scriptspb.DeleteOrgProjectsResponse, error) {
	o.calls = append(o.calls, "projects")
	return &scriptspb.DeleteOrgProjectsResponse{}, o.projectsErr
}

func TestDeletingAndTransferringAnOrg(t *testing.T) {
	down := status.Error(codes.Unavailable, "down")
	for name, tc := range map[string]struct {
		role        string
		transfer    bool
		projectsErr error
		want        []string
	}{
		"owner deletes, projects first":      {role: "owner", want: []string{"projects", "org"}},
		"org stays if its projects can't go": {role: "owner", projectsErr: down, want: []string{"projects"}},
		"admin can't delete":                 {role: "admin"},
		"owner transfers":                    {role: "owner", transfer: true, want: []string{"transfer"}},
		"admin can't transfer":               {role: "admin", transfer: true},
	} {
		t.Run(name, func(t *testing.T) {
			org := &ownedOrg{projectsErr: tc.projectsErr}
			h := &WorkspaceHandler{client: org, scriptsClient: org}
			method, handle := http.MethodDelete, h.DeleteOrganization
			if tc.transfer {
				method, handle = http.MethodPost, h.TransferOrganization
			}
			r := httptest.NewRequest(method, "/", strings.NewReader(`{"user_id":"new"}`))
			handle(httptest.NewRecorder(), r.WithContext(contextx.WithUserID(r.Context(), tc.role)))
			if !slices.Equal(org.calls, tc.want) {
				t.Errorf("calls = %v, want %v", org.calls, tc.want)
			}
		})
	}
}

// Knowing a workspace's id must not be enough to see or change it.
func TestWorkspaceRoutesCheckTheCallersRole(t *testing.T) {
	h := &WorkspaceHandler{client: orgWorkspaces{}, billingClient: &seatBilling{}}
	everyone := []string{"owner", "admin", "editor", "viewer"}
	managers := []string{"owner", "admin"}
	for name, tc := range map[string]struct {
		method, body string
		handle       http.HandlerFunc
		allowed      []string
	}{
		"get":              {http.MethodGet, "", h.GetWorkspace, everyone},
		"list members":     {http.MethodGet, "", h.ListMembers, everyone},
		"update":           {http.MethodPatch, `{"name":"New"}`, h.UpdateWorkspace, managers},
		"enable category":  {http.MethodPost, "", h.EnableCategory, managers},
		"disable category": {http.MethodDelete, "", h.DisableCategory, managers},
		"invite":           {http.MethodPost, `{"target":"a@b.co","role":"editor"}`, h.InviteMember, managers},
		"change role":      {http.MethodPatch, `{"role":"admin"}`, h.UpdateMemberRole, managers},
		"remove member":    {http.MethodDelete, "", h.RemoveMember, managers},
	} {
		for _, user := range []string{"owner", "admin", "editor", "viewer", "stranger"} {
			r := httptest.NewRequest(tc.method, "/", strings.NewReader(tc.body))
			w := httptest.NewRecorder()
			tc.handle(w, r.WithContext(contextx.WithUserID(r.Context(), user)))
			if slices.Contains(tc.allowed, user) {
				if w.Code >= 300 {
					t.Errorf("%s as %s: status %d, want success: %s", name, user, w.Code, w.Body)
				}
			} else if w.Code != http.StatusForbidden {
				t.Errorf("%s as %s: status %d, want 403", name, user, w.Code)
			}
		}
	}
}
