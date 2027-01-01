package orgarchive

import (
	"context"
	"testing"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	billingpb "inkwell/server/pkg/grpc/billing"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

type workspaceStub struct {
	workspacepb.WorkspaceServiceClient
}

func (workspaceStub) GetOrganization(_ context.Context, in *workspacepb.GetOrganizationRequest, _ ...grpc.CallOption) (*workspacepb.GetOrganizationResponse, error) {
	return &workspacepb.GetOrganizationResponse{Organization: &workspacepb.Organization{Id: in.OrgId, OwnerId: in.OrgId, DeletesAt: "2027-07-01T00:00:00Z"}}, nil
}

func (workspaceStub) ListOrganizationsForUser(context.Context, *workspacepb.ListOrganizationsForUserRequest, ...grpc.CallOption) (*workspacepb.ListOrganizationsForUserResponse, error) {
	return &workspacepb.ListOrganizationsForUserResponse{Organizations: []*workspacepb.Organization{
		{OwnerId: "paid"}, {OwnerId: "unpaid"}, {OwnerId: "unpaid"},
	}}, nil
}

type billingStub struct {
	billingpb.BillingServiceClient
	calls int
}

func (b *billingStub) GetEffectiveTier(_ context.Context, in *billingpb.GetEffectiveTierRequest, _ ...grpc.CallOption) (*billingpb.GetEffectiveTierResponse, error) {
	b.calls++
	switch in.UserId {
	case "down":
		return nil, status.Error(codes.Unavailable, "down")
	case "no-plan":
		return &billingpb.GetEffectiveTierResponse{}, nil
	}
	return &billingpb.GetEffectiveTierResponse{Plan: &billingpb.Plan{BusinessWorkspaces: in.UserId == "paid"}}, nil
}

func TestGetOrganizationArchived(t *testing.T) {
	c := Wrap(workspaceStub{}, &billingStub{})
	for owner, want := range map[string]bool{"paid": false, "unpaid": true, "down": false, "no-plan": false} {
		resp, err := c.GetOrganization(context.Background(), &workspacepb.GetOrganizationRequest{OrgId: owner})
		if err != nil {
			t.Fatal(err)
		}
		if got := resp.GetOrganization().GetArchived(); got != want {
			t.Errorf("owner %s: archived = %v, want %v", owner, got, want)
		}
		if got := resp.GetOrganization().GetDeletesAt() != ""; got != want {
			t.Errorf("owner %s: has a deletion date = %v, want %v", owner, got, want)
		}
	}
}

func TestListOrganizationsArchived(t *testing.T) {
	b := &billingStub{}
	resp, err := Wrap(workspaceStub{}, b).ListOrganizationsForUser(context.Background(), &workspacepb.ListOrganizationsForUserRequest{})
	if err != nil {
		t.Fatal(err)
	}
	for i, want := range []bool{false, true, true} {
		if got := resp.Organizations[i].GetArchived(); got != want {
			t.Errorf("org %d: archived = %v, want %v", i, got, want)
		}
	}
	if b.calls != 2 {
		t.Errorf("billing calls = %d, want one per owner", b.calls)
	}
}
