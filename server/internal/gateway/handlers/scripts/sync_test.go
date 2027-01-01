package scripts

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"inkwell/server/internal/gateway/contextx"
	scriptspb "inkwell/server/pkg/grpc/scripts"
	workspacepb "inkwell/server/pkg/grpc/workspace"
)

type syncScriptsStub struct {
	scriptspb.ScriptsServiceClient
	req    *scriptspb.SyncProjectRequest
	orgID  string // the org that owns the project on the server
	pushed bool   // SyncVault was reached
}

func (s *syncScriptsStub) GetProjectAccessMetadata(context.Context, *scriptspb.GetProjectAccessMetadataRequest, ...grpc.CallOption) (*scriptspb.GetProjectAccessMetadataResponse, error) {
	if s.orgID == "" {
		return nil, status.Error(codes.NotFound, "no such project yet")
	}
	return &scriptspb.GetProjectAccessMetadataResponse{OwnerId: "owner-1", OrgId: s.orgID}, nil
}

func (s *syncScriptsStub) SyncVault(context.Context, *scriptspb.SyncVaultRequest, ...grpc.CallOption) (*scriptspb.SyncVaultResponse, error) {
	s.pushed = true
	return &scriptspb.SyncVaultResponse{}, nil
}

// syncWorkspaceStub archives one org.
type syncWorkspaceStub struct {
	workspacepb.WorkspaceServiceClient
}

func (syncWorkspaceStub) GetOrganization(_ context.Context, in *workspacepb.GetOrganizationRequest, _ ...grpc.CallOption) (*workspacepb.GetOrganizationResponse, error) {
	return &workspacepb.GetOrganizationResponse{Organization: &workspacepb.Organization{Archived: in.OrgId == "archived-org"}}, nil
}

func (s *syncScriptsStub) SyncProject(_ context.Context, req *scriptspb.SyncProjectRequest, _ ...grpc.CallOption) (*scriptspb.SyncProjectResponse, error) {
	s.req = req
	return &scriptspb.SyncProjectResponse{Changes: req.Changes}, nil
}

func TestSyncProjectPreservesOrgIDAcrossGateway(t *testing.T) {
	stub := &syncScriptsStub{}
	h := &ScriptsHandler{scriptsClient: stub, workspaceClient: syncWorkspaceStub{}}
	router := chi.NewRouter()
	router.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			next.ServeHTTP(w, r.WithContext(contextx.WithUserID(r.Context(), "owner-1")))
		})
	})
	router.Post("/sync/projects/{projectId}", h.SyncProject)

	req := httptest.NewRequest(http.MethodPost, "/sync/projects/project-1", strings.NewReader(
		`{"changes":{"project":{"id":"project-1","title":"Team script","org_id":"org-1"}}}`,
	))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200; body=%s", rec.Code, rec.Body.String())
	}
	if got := stub.req.GetChanges().GetProject().GetOrgId(); got != "org-1" {
		t.Fatalf("gRPC request org_id = %q, want org-1", got)
	}
	if !strings.Contains(rec.Body.String(), `"org_id":"org-1"`) {
		t.Fatalf("response dropped org_id: %s", rec.Body.String())
	}
}

func TestSyncIntoArchivedOrg(t *testing.T) {
	const scene = `"scenes":[{"id":"scene-1"}]`
	for name, tc := range map[string]struct {
		path, serverOrg, body string
		want                  int
	}{
		"push is refused":             {"/sync/projects/p", "archived-org", `{"changes":{` + scene + `}}`, http.StatusForbidden},
		"pull still works":            {"/sync/projects/p", "archived-org", `{"changes":{}}`, http.StatusOK},
		"moving it out is refused":    {"/sync/projects/p", "archived-org", `{"changes":{"project":{"id":"p"}}}`, http.StatusForbidden},
		"first push is refused":       {"/sync/projects/p", "", `{"changes":{"project":{"id":"p","org_id":"archived-org"}}}`, http.StatusForbidden},
		"first push to an active org": {"/sync/projects/p", "", `{"changes":{"project":{"id":"p","org_id":"org-1"}}}`, http.StatusOK},
		"vault push is refused":       {"/sync/vault/projects/p", "archived-org", `{"files":[{"path":"a.md"}]}`, http.StatusForbidden},
		"vault pull still works":      {"/sync/vault/projects/p", "archived-org", `{}`, http.StatusOK},
	} {
		t.Run(name, func(t *testing.T) {
			stub := &syncScriptsStub{orgID: tc.serverOrg}
			h := &ScriptsHandler{scriptsClient: stub, workspaceClient: syncWorkspaceStub{}}
			router := chi.NewRouter()
			router.Post("/sync/projects/{projectId}", h.SyncProject)
			router.Post("/sync/vault/projects/{projectId}", h.SyncVault)

			req := httptest.NewRequest(http.MethodPost, tc.path, strings.NewReader(tc.body))
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, req.WithContext(contextx.WithUserID(req.Context(), "owner-1")))

			if rec.Code != tc.want {
				t.Fatalf("status = %d, want %d; body=%s", rec.Code, tc.want, rec.Body.String())
			}
			if reached := stub.req != nil || stub.pushed; reached != (tc.want == http.StatusOK) {
				t.Errorf("reached scripts = %v", reached)
			}
		})
	}
}
