package orgcleanup

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"

	billingpb "inkwell/server/pkg/grpc/billing"
	scriptspb "inkwell/server/pkg/grpc/scripts"
)

// BillingClient implements Billing over gRPC.
type BillingClient struct {
	Client billingpb.BillingServiceClient
}

func (b BillingClient) PaysForOrgs(ctx context.Context, userID uuid.UUID) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	resp, err := b.Client.GetEffectiveTier(ctx, &billingpb.GetEffectiveTierRequest{UserId: userID.String()})
	if err != nil {
		return false, err
	}
	if resp.GetPlan() == nil {
		return false, errors.New("billing returned no plan")
	}
	return resp.GetPlan().GetBusinessWorkspaces(), nil
}

// ProjectsClient implements Projects over gRPC.
type ProjectsClient struct {
	Client scriptspb.ScriptsServiceClient
}

func (p ProjectsClient) DeleteOrgProjects(ctx context.Context, orgID uuid.UUID) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	resp, err := p.Client.DeleteOrgProjects(ctx, &scriptspb.DeleteOrgProjectsRequest{OrgId: orgID.String()})
	if err != nil {
		return 0, err
	}
	return int(resp.GetDeleted()), nil
}
