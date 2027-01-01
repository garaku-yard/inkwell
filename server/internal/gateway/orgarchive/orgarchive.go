// Package orgarchive marks organizations as archived while their owner has no
// plan that includes organizations.
//
// Archived is worked out from billing on every read and stored nowhere, so an
// org comes back as soon as its owner pays again and no event can be missed.
package orgarchive

import (
	"context"
	"time"

	"google.golang.org/grpc"

	billingpb "inkwell/server/pkg/grpc/billing"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

const billingTimeout = 3 * time.Second

// client fills Organization.archived on the workspace reads that return one.
type client struct {
	workspacepb.WorkspaceServiceClient
	billing billingpb.BillingServiceClient
}

// Wrap returns a workspace client whose organization reads carry archived.
func Wrap(ws workspacepb.WorkspaceServiceClient, billing billingpb.BillingServiceClient) workspacepb.WorkspaceServiceClient {
	return &client{WorkspaceServiceClient: ws, billing: billing}
}

func (c *client) GetOrganization(ctx context.Context, in *workspacepb.GetOrganizationRequest, opts ...grpc.CallOption) (*workspacepb.GetOrganizationResponse, error) {
	resp, err := c.WorkspaceServiceClient.GetOrganization(ctx, in, opts...)
	if err != nil {
		return nil, err
	}
	if org := resp.GetOrganization(); org != nil {
		mark(org, c.unpaid(ctx, org.GetOwnerId()))
	}
	return resp, nil
}

func (c *client) ListOrganizationsForUser(ctx context.Context, in *workspacepb.ListOrganizationsForUserRequest, opts ...grpc.CallOption) (*workspacepb.ListOrganizationsForUserResponse, error) {
	resp, err := c.WorkspaceServiceClient.ListOrganizationsForUser(ctx, in, opts...)
	if err != nil {
		return nil, err
	}
	byOwner := map[string]bool{}
	for _, org := range resp.GetOrganizations() {
		owner := org.GetOwnerId()
		if _, seen := byOwner[owner]; !seen {
			byOwner[owner] = c.unpaid(ctx, owner)
		}
		mark(org, byOwner[owner])
	}
	return resp, nil
}

// mark sets archived, and drops the deletion date of an org that was renewed
// since the workspace service last checked.
func mark(org *workspacepb.Organization, archived bool) {
	org.Archived = archived
	if !archived {
		org.DeletesAt = ""
	}
}

// unpaid reports whether ownerID's plan definitely excludes organizations. A
// billing failure counts as paid, so an outage never locks a paying team out.
func (c *client) unpaid(ctx context.Context, ownerID string) bool {
	ctx, cancel := context.WithTimeout(ctx, billingTimeout)
	defer cancel()
	resp, err := c.billing.GetEffectiveTier(ctx, &billingpb.GetEffectiveTierRequest{UserId: ownerID})
	if err != nil || resp.GetPlan() == nil {
		return false
	}
	return !resp.GetPlan().GetBusinessWorkspaces()
}
