package workspace

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"inkwell/server/internal/gateway/apierror"
	"inkwell/server/internal/gateway/handlers"
	billingpb "inkwell/server/pkg/grpc/billing"
	"inkwell/server/pkg/grpc/identity"
	scriptspb "inkwell/server/pkg/grpc/scripts"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

// Organization roles, mirrored from the workspace member vocabulary. Management
// actions (invite / change role / remove / update / delete) require owner or
// admin; reads require any membership.
const (
	roleOwner = "owner"
	roleAdmin = "admin"
)

// anyRole allows every member.
var anyRole = []string{roleOwner, roleAdmin, "editor", "viewer"}

// orgSeatLimit returns how many seats the org owner has purchased — the org's
// member cap. It reads the owner's subscription quantity; no active per-seat
// subscription means a single seat (owner only). Fails to 1 on any billing
// error so a hiccup never silently grants unlimited seats. A past-due plan keeps
// its seats; once the grace period ends the org is archived instead.
func (h *WorkspaceHandler) orgSeatLimit(ctx context.Context, ownerID string) int32 {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	resp, err := h.billingClient.GetUserSubscription(ctx, &billingpb.GetUserSubscriptionRequest{UserId: ownerID})
	if err != nil || resp.GetSubscription() == nil {
		return 1
	}
	sub := resp.GetSubscription()
	if s := sub.GetStatus(); s != "active" && s != "trialing" && s != "past_due" {
		return 1
	}
	if q := sub.GetQuantity(); q > 1 {
		return q
	}
	return 1
}

// requireOrgRole resolves the caller's role in the org and authorizes the
// request against the allowed roles, returning 403 when the caller is not a
// member or lacks a permitted role. The role
// is always the one the server resolves, never a client-supplied value.
func (h *WorkspaceHandler) requireOrgRole(ctx context.Context, orgID, userID string, allowed ...string) error {
	resp, err := h.client.GetOrgMember(ctx, &workspacepb.GetOrgMemberRequest{OrgId: orgID, UserId: userID})
	if err != nil {
		return apierror.New(apierror.CodePermissionDenied, http.StatusForbidden, "you are not a member of this organization")
	}
	role := resp.GetMember().GetRole()
	for _, a := range allowed {
		if role == a {
			return nil
		}
	}
	return apierror.New(apierror.CodePermissionDenied, http.StatusForbidden, "you do not have permission to perform this action in this organization")
}

// CreateOrganization provisions a new organization owned by the authenticated
// user. Gated behind the Business billing tier (orgs are the Business feature);
// the owner becomes the first member.
func (h *WorkspaceHandler) CreateOrganization(w http.ResponseWriter, r *http.Request) {
	type createOrgBody struct {
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	handlers.Endpoint[createOrgBody, workspacepb.Organization]{
		Method:        http.MethodPost,
		Auth:          true,
		Decode:        jsonBodyOrInvalid[createOrgBody],
		SuccessStatus: http.StatusCreated,
		Handle: func(r *http.Request, userID string, body *createOrgBody) (*workspacepb.Organization, error) {
			if body.Name == "" {
				return nil, apierror.New(apierror.CodeInvalidArgument, http.StatusBadRequest, "name is required")
			}
			if err := h.checkBusinessWorkspaceEntitlement(r.Context(), userID); err != nil {
				return nil, err
			}
			resp, err := h.client.CreateOrganization(r.Context(), &workspacepb.CreateOrganizationRequest{
				OwnerId:     userID,
				Name:        body.Name,
				Description: body.Description,
			})
			if err != nil {
				return nil, err
			}
			return resp.Organization, nil
		},
	}.ServeHTTP(w, r)
}

// ListOrganizations returns every organization the authenticated user belongs to.
func (h *WorkspaceHandler) ListOrganizations(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, []*workspacepb.Organization]{
		Method: http.MethodGet,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*[]*workspacepb.Organization, error) {
			resp, err := h.client.ListOrganizationsForUser(r.Context(), &workspacepb.ListOrganizationsForUserRequest{UserId: userID})
			if err != nil {
				return nil, err
			}
			return &resp.Organizations, nil
		},
	}.ServeHTTP(w, r)
}

// GetOrganization returns an organization by id. Requires the caller to be a
// member; the caller's role is echoed back in member_role.
func (h *WorkspaceHandler) GetOrganization(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, workspacepb.Organization]{
		Method: http.MethodGet,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*workspacepb.Organization, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin, "editor", "viewer"); err != nil {
				return nil, err
			}
			resp, err := h.client.GetOrganization(r.Context(), &workspacepb.GetOrganizationRequest{OrgId: orgID, UserId: userID})
			if err != nil {
				return nil, err
			}
			return resp.Organization, nil
		},
	}.ServeHTTP(w, r)
}

// UpdateOrganization applies partial updates. Requires owner or admin.
func (h *WorkspaceHandler) UpdateOrganization(w http.ResponseWriter, r *http.Request) {
	type updateOrgBody struct {
		Name        *string `json:"name"`
		Description *string `json:"description"`
		AvatarURL   *string `json:"avatar_url"`
	}
	handlers.Endpoint[updateOrgBody, workspacepb.Organization]{
		Auth:   true,
		Decode: jsonBodyOrInvalid[updateOrgBody],
		Handle: func(r *http.Request, userID string, body *updateOrgBody) (*workspacepb.Organization, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin); err != nil {
				return nil, err
			}
			resp, err := h.client.UpdateOrganization(r.Context(), &workspacepb.UpdateOrganizationRequest{
				OrgId: orgID,
				Name:  body.Name, Description: body.Description, AvatarUrl: body.AvatarURL,
			})
			if err != nil {
				return nil, err
			}
			return resp.Organization, nil
		},
	}.ServeHTTP(w, r)
}

// TransferOrganization makes another member the owner. Owner only.
func (h *WorkspaceHandler) TransferOrganization(w http.ResponseWriter, r *http.Request) {
	type transferBody struct {
		UserID string `json:"user_id"`
	}
	handlers.Endpoint[transferBody, workspacepb.Organization]{
		Method: http.MethodPost,
		Auth:   true,
		Decode: jsonBodyOrInvalid[transferBody],
		Handle: func(r *http.Request, userID string, body *transferBody) (*workspacepb.Organization, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner); err != nil {
				return nil, err
			}
			resp, err := h.client.TransferOrganization(r.Context(), &workspacepb.TransferOrganizationRequest{
				OrgId: orgID, UserId: userID, NewOwnerId: body.UserID,
			})
			if err != nil {
				return nil, err
			}
			return resp.Organization, nil
		},
	}.ServeHTTP(w, r)
}

// DeleteOrganization permanently removes an organization and its projects. The
// projects go first: once the org is gone nobody could reach what was left.
// Owner only (the service re-checks ownership defensively).
func (h *WorkspaceHandler) DeleteOrganization(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, struct{}]{
		Method:        http.MethodDelete,
		Auth:          true,
		Decode:        handlers.NoBody[struct{}],
		SuccessStatus: http.StatusNoContent,
		Handle: func(r *http.Request, userID string, _ *struct{}) (*struct{}, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner); err != nil {
				return nil, err
			}
			if _, err := h.scriptsClient.DeleteOrgProjects(r.Context(), &scriptspb.DeleteOrgProjectsRequest{OrgId: orgID}); err != nil {
				return nil, err
			}
			if _, err := h.client.DeleteOrganization(r.Context(), &workspacepb.DeleteOrganizationRequest{
				OrgId:  orgID,
				UserId: userID,
			}); err != nil {
				return nil, err
			}
			return nil, nil
		},
	}.ServeHTTP(w, r)
}

// ListOrgMembers returns the org's members, enriched with identity-resolved
// display names so the UI never shows raw UUIDs. Requires membership.
func (h *WorkspaceHandler) ListOrgMembers(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, []map[string]any]{
		Method: http.MethodGet,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*[]map[string]any, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin, "editor", "viewer"); err != nil {
				return nil, err
			}
			resp, err := h.client.ListOrgMembers(r.Context(), &workspacepb.ListOrgMembersRequest{OrgId: orgID})
			if err != nil {
				return nil, err
			}

			// Resolve each member's display identity. GetUser is per-user (the
			// batch GetUsers is unimplemented); org member counts are small. A
			// lookup failure degrades to the raw row rather than failing the list.
			out := make([]map[string]any, 0, len(resp.Members))
			for _, m := range resp.Members {
				row := map[string]any{
					"id":         m.GetId(),
					"org_id":     m.GetOrgId(),
					"user_id":    m.GetUserId(),
					"role":       m.GetRole(),
					"invited_by": m.GetInvitedBy(),
				}
				if ures, uerr := h.identityClient.GetUser(r.Context(), &identity.GetUserRequest{UserId: m.GetUserId()}); uerr == nil && ures.GetUser() != nil {
					u := ures.GetUser()
					name := u.GetUsername()
					if u.GetUsername() != "" && u.GetUserTag() != "" {
						name = u.GetUsername() + "#" + u.GetUserTag()
					}
					row["name"] = name
					row["email"] = u.GetEmail()
					row["avatar_url"] = u.GetAvatarUrl()
				}
				out = append(out, row)
			}
			return &out, nil
		},
	}.ServeHTTP(w, r)
}

// InviteOrgMember generates an invitation token. Requires owner or admin. The
// target accepts a plain email, an `@username`, or a `username#tag`.
func (h *WorkspaceHandler) InviteOrgMember(w http.ResponseWriter, r *http.Request) {
	type inviteBody struct {
		Target string `json:"target"`
		Email  string `json:"email"` // legacy alias for Target
		Role   string `json:"role"`
	}
	handlers.Endpoint[inviteBody, map[string]string]{
		Method:        http.MethodPost,
		Auth:          true,
		Decode:        jsonBodyOrInvalid[inviteBody],
		SuccessStatus: http.StatusCreated,
		Handle: func(r *http.Request, invitedBy string, body *inviteBody) (*map[string]string, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, invitedBy, roleOwner, roleAdmin); err != nil {
				return nil, err
			}
			target := body.Target
			if target == "" {
				target = body.Email
			}
			if target == "" || body.Role == "" {
				return nil, apierror.New(apierror.CodeInvalidArgument, http.StatusBadRequest, "target (email or @username or username#tag) and role are required")
			}

			// Seat enforcement: members plus pending invites must stay within the
			// purchased seat count. Both occupy a seat, so an invite is refused
			// when none is free.
			orgResp, err := h.client.GetOrganization(r.Context(), &workspacepb.GetOrganizationRequest{OrgId: orgID})
			if err != nil {
				return nil, err
			}
			if orgResp.GetOrganization().GetArchived() {
				return nil, handlers.ErrOrgArchived
			}
			limit := h.orgSeatLimit(r.Context(), orgResp.GetOrganization().GetOwnerId())
			usage, err := h.client.CountOrgSeats(r.Context(), &workspacepb.CountOrgSeatsRequest{OrgId: orgID})
			if err != nil {
				return nil, err
			}
			if usage.GetSeats()+usage.GetPendingInvites() >= limit {
				return nil, apierror.New(apierror.CodeResourceExhausted, http.StatusTooManyRequests,
					fmt.Sprintf("This organization has used all %d seats. Remove a member or add seats to invite more.", limit))
			}
			resolvedEmail, err := ResolveEmailOrTag(r.Context(), h.identityClient, target)
			if err != nil {
				return nil, apierror.New(apierror.CodeInvalidArgument, http.StatusBadRequest, err.Error())
			}
			resp, err := h.client.InviteOrgMember(r.Context(), &workspacepb.InviteOrgMemberRequest{
				OrgId:     orgID,
				Email:     resolvedEmail,
				Role:      body.Role,
				InvitedBy: invitedBy,
			})
			if err != nil {
				return nil, err
			}
			return &map[string]string{"invite_token": resp.InviteToken}, nil
		},
	}.ServeHTTP(w, r)
}

// UpdateOrgMemberRole changes a member's role. Requires owner or admin.
func (h *WorkspaceHandler) UpdateOrgMemberRole(w http.ResponseWriter, r *http.Request) {
	type updateRoleBody struct {
		Role string `json:"role"`
	}
	handlers.Endpoint[updateRoleBody, workspacepb.OrgMember]{
		Auth:   true,
		Decode: jsonBodyOrInvalid[updateRoleBody],
		Handle: func(r *http.Request, userID string, body *updateRoleBody) (*workspacepb.OrgMember, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin); err != nil {
				return nil, err
			}
			resp, err := h.client.UpdateOrgMemberRole(r.Context(), &workspacepb.UpdateOrgMemberRoleRequest{
				OrgId:  orgID,
				UserId: chi.URLParam(r, "userId"),
				Role:   body.Role,
			})
			if err != nil {
				return nil, err
			}
			return resp.Member, nil
		},
	}.ServeHTTP(w, r)
}

// RemoveOrgMember removes a member. Requires owner or admin.
func (h *WorkspaceHandler) RemoveOrgMember(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, struct{}]{
		Method:        http.MethodDelete,
		Auth:          true,
		Decode:        handlers.NoBody[struct{}],
		SuccessStatus: http.StatusNoContent,
		Handle: func(r *http.Request, userID string, _ *struct{}) (*struct{}, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin); err != nil {
				return nil, err
			}
			if _, err := h.client.RemoveOrgMember(r.Context(), &workspacepb.RemoveOrgMemberRequest{
				OrgId:  orgID,
				UserId: chi.URLParam(r, "userId"),
			}); err != nil {
				return nil, err
			}
			return nil, nil
		},
	}.ServeHTTP(w, r)
}

// OrgSeats returns the org's seat usage: members in use, pending invites (which
// also hold a seat), and the total purchased. Requires membership.
func (h *WorkspaceHandler) OrgSeats(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, map[string]int32]{
		Method: http.MethodGet,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*map[string]int32, error) {
			orgID := chi.URLParam(r, "orgId")
			if err := h.requireOrgRole(r.Context(), orgID, userID, roleOwner, roleAdmin, "editor", "viewer"); err != nil {
				return nil, err
			}
			orgResp, err := h.client.GetOrganization(r.Context(), &workspacepb.GetOrganizationRequest{OrgId: orgID})
			if err != nil {
				return nil, err
			}
			resp, err := h.client.CountOrgSeats(r.Context(), &workspacepb.CountOrgSeatsRequest{OrgId: orgID})
			if err != nil {
				return nil, err
			}
			return &map[string]int32{
				"members": resp.GetSeats(),
				"pending": resp.GetPendingInvites(),
				"total":   h.orgSeatLimit(r.Context(), orgResp.GetOrganization().GetOwnerId()),
			}, nil
		},
	}.ServeHTTP(w, r)
}

// orgSeatsBody is the requested seat total for an org.
type orgSeatsBody struct {
	Seats int32 `json:"seats"`
}

// resolveSeatChange authorizes a seat change and returns the owner billed for
// it, the seat count to apply and the org's current usage. Owner only, since
// seats bill to the owner's subscription, and never below the member count.
func (h *WorkspaceHandler) resolveSeatChange(ctx context.Context, orgID, userID string, requested int32) (string, int32, *workspacepb.CountOrgSeatsResponse, error) {
	if err := h.requireOrgRole(ctx, orgID, userID, roleOwner); err != nil {
		return "", 0, nil, err
	}
	orgResp, err := h.client.GetOrganization(ctx, &workspacepb.GetOrganizationRequest{OrgId: orgID})
	if err != nil {
		return "", 0, nil, err
	}
	usage, err := h.client.CountOrgSeats(ctx, &workspacepb.CountOrgSeatsRequest{OrgId: orgID})
	if err != nil {
		return "", 0, nil, err
	}
	if requested < usage.GetSeats() {
		return "", 0, nil, apierror.New(apierror.CodeInvalidArgument, http.StatusBadRequest,
			fmt.Sprintf("Can't set fewer than %d seats — that's the current member count. Remove members first.", usage.GetSeats()))
	}
	return orgResp.GetOrganization().GetOwnerId(), max(requested, 1), usage, nil
}

// seatChangePreview is what a seat change costs, in minor units including tax.
// Billed is false when no payment is involved: billing isn't set up on this
// server, or the owner's plan was granted by hand.
type seatChangePreview struct {
	Billed         bool   `json:"billed"`
	DueNowCents    int64  `json:"dueNowCents"` // negative when the customer is credited
	RecurringCents int64  `json:"recurringCents"`
	Currency       string `json:"currency"`
	BillingCycle   string `json:"billingCycle"`
	Ending         bool   `json:"ending"`
}

// PreviewOrgSeats prices a seat change so the owner can confirm it first.
func (h *WorkspaceHandler) PreviewOrgSeats(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[orgSeatsBody, seatChangePreview]{
		Method: http.MethodPost,
		Auth:   true,
		Decode: jsonBodyOrInvalid[orgSeatsBody],
		Handle: func(r *http.Request, userID string, body *orgSeatsBody) (*seatChangePreview, error) {
			ownerID, seats, _, err := h.resolveSeatChange(r.Context(), chi.URLParam(r, "orgId"), userID, body.Seats)
			if err != nil {
				return nil, err
			}
			return h.previewSeats(r.Context(), ownerID, seats)
		},
	}.ServeHTTP(w, r)
}

func (h *WorkspaceHandler) previewSeats(ctx context.Context, ownerID string, seats int32) (*seatChangePreview, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	p, err := h.billingClient.PreviewPlanChange(ctx, &billingpb.PreviewPlanChangeRequest{UserId: ownerID, Quantity: seats})
	switch status.Code(err) {
	case codes.OK:
		return &seatChangePreview{
			Billed:         true,
			DueNowCents:    p.GetDueNowCents(),
			RecurringCents: p.GetRecurringCents(),
			Currency:       p.GetCurrency(),
			BillingCycle:   p.GetBillingCycle(),
			Ending:         p.GetEnding(),
		}, nil
	case codes.FailedPrecondition, codes.NotFound:
		// No payment gateway, or no subscription at one. SyncSeats charges nothing
		// in either case.
		return &seatChangePreview{}, nil
	default:
		return nil, err
	}
}

// SetOrgSeats sets the org's seat count by updating the owner's subscription
// quantity (the per-seat charge prorates through the payment gateway when one is
// configured). See resolveSeatChange for who may do this.
func (h *WorkspaceHandler) SetOrgSeats(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[orgSeatsBody, map[string]int32]{
		Auth:   true,
		Decode: jsonBodyOrInvalid[orgSeatsBody],
		Handle: func(r *http.Request, userID string, body *orgSeatsBody) (*map[string]int32, error) {
			ownerID, seats, usage, err := h.resolveSeatChange(r.Context(), chi.URLParam(r, "orgId"), userID, body.Seats)
			if err != nil {
				return nil, err
			}
			if _, err := h.billingClient.SyncSeats(r.Context(), &billingpb.SyncSeatsRequest{UserId: ownerID, Seats: seats}); err != nil {
				return nil, err
			}
			return &map[string]int32{
				"members": usage.GetSeats(),
				"pending": usage.GetPendingInvites(),
				"total":   h.orgSeatLimit(r.Context(), ownerID),
			}, nil
		},
	}.ServeHTTP(w, r)
}

// ListIncomingOrgInvites returns the pending org invitations addressed to the
// authenticated user (by their account email), for the invitations inbox.
func (h *WorkspaceHandler) ListIncomingOrgInvites(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, []*workspacepb.IncomingOrgInvite]{
		Method: http.MethodGet,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*[]*workspacepb.IncomingOrgInvite, error) {
			// Resolve the caller's email — org invites are addressed by email.
			ures, err := h.identityClient.GetUser(r.Context(), &identity.GetUserRequest{UserId: userID})
			if err != nil || ures.GetUser() == nil {
				empty := []*workspacepb.IncomingOrgInvite{}
				return &empty, nil
			}
			resp, err := h.client.ListIncomingOrgInvites(r.Context(), &workspacepb.ListIncomingOrgInvitesRequest{Email: ures.GetUser().GetEmail()})
			if err != nil {
				return nil, err
			}
			return &resp.Invites, nil
		},
	}.ServeHTTP(w, r)
}

// AcceptOrgInvite redeems an invitation token for the authenticated user.
func (h *WorkspaceHandler) AcceptOrgInvite(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, workspacepb.Organization]{
		Method: http.MethodPost,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, userID string, _ *struct{}) (*workspacepb.Organization, error) {
			resp, err := h.client.AcceptOrgInvite(r.Context(), &workspacepb.AcceptOrgInviteRequest{
				Token:  chi.URLParam(r, "token"),
				UserId: userID,
			})
			if err != nil {
				return nil, err
			}
			return resp.Organization, nil
		},
	}.ServeHTTP(w, r)
}

// DeclineOrgInvite invalidates an invitation token.
func (h *WorkspaceHandler) DeclineOrgInvite(w http.ResponseWriter, r *http.Request) {
	handlers.Endpoint[struct{}, map[string]bool]{
		Method: http.MethodPost,
		Auth:   true,
		Decode: handlers.NoBody[struct{}],
		Handle: func(r *http.Request, _ string, _ *struct{}) (*map[string]bool, error) {
			if _, err := h.client.DeclineOrgInvite(r.Context(), &workspacepb.DeclineOrgInviteRequest{
				Token: chi.URLParam(r, "token"),
			}); err != nil {
				return nil, err
			}
			return &map[string]bool{"success": true}, nil
		},
	}.ServeHTTP(w, r)
}
