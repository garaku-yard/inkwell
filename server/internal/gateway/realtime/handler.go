package realtime

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/go-chi/chi/v5"

	"inkwell/server/internal/gateway/apierror"
	"inkwell/server/internal/gateway/contextx"
	"inkwell/server/internal/gateway/grpcclient"
	"inkwell/server/internal/gateway/handlers"
	"inkwell/server/pkg/grpc/identity"
)

const (
	// sendBuffer is how many outbound frames a connection can queue before the
	// hub starts dropping (slow client). Modest — clients re-sync on reconnect.
	sendBuffer = 32
	// heartbeat keeps the connection (and any intermediary) alive and surfaces
	// dead peers quickly.
	heartbeat = 30 * time.Second
	writeWait = 10 * time.Second
	// identityTimeout bounds the profile lookup so a slow identity service can't
	// stall the handshake — we fall back to a generic name on timeout.
	identityTimeout = 3 * time.Second
)

// Handler upgrades project editing sessions to WebSockets and joins them to the
// per-project room. Access is authorized with the same handlers.ResolveProjectRole
// the REST handlers use: any real role is admitted (a viewer may watch),
// everyone else is rejected before the upgrade. The resolved role is then
// carried on the connection to gate inbound TypeEdit frames — a viewer can
// receive updates but not emit them.
type Handler struct {
	hub            *Hub
	clients        *grpcclient.Registry
	presence       *PresenceStore   // cluster-wide roster; nil ⇒ local roster only
	sessions       *sessionRecorder // durable advisory locks; nil ⇒ live presence only
	originPatterns []string         // host patterns for the WS Origin check (empty ⇒ skip)
}

// NewHandler builds a realtime Handler. allowedOrigins are the gateway's
// configured origins; their hosts become the WebSocket Origin allowlist. A
// non-nil cluster enables the Redis-backed cross-instance plumbing: the hub
// mirrors broadcasts through the fan-out (and a subscriber loop delivers other
// instances' frames), and the join-time roster is read from the shared presence
// store. Pass nil for single-instance / no-Redis deployments.
func NewHandler(clients *grpcclient.Registry, allowedOrigins []string, cluster *Cluster) *Handler {
	hub := NewHub()
	h := &Handler{
		hub:            hub,
		clients:        clients,
		sessions:       newSessionRecorder(clients.Collab),
		originPatterns: toOriginPatterns(allowedOrigins),
	}
	if cluster != nil {
		hub.pub = cluster.Fanout
		h.presence = cluster.Presence
		go cluster.Fanout.Run(context.Background(), hub.deliverRemote)
	}
	return h
}

// presenceOp runs a short-lived presence-store call. Failures are non-fatal —
// presence is best-effort overlay state, never a reason to drop a live edit
// session — so the caller ignores the returned error beyond logging.
func presenceOp(fn func(context.Context) error) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := fn(ctx); err != nil {
		slog.Warn("realtime presence store op failed", "error", err)
	}
}

// toOriginPatterns strips the scheme from configured origins to the host:port
// form coder/websocket matches the Origin header against. A "*" or empty config
// yields no patterns, which the handler treats as "skip the library's check"
// (the gateway's OriginCheck middleware already guards the handshake).
func toOriginPatterns(allowed []string) []string {
	var out []string
	for _, o := range allowed {
		o = strings.TrimSpace(o)
		if o == "" || o == "*" {
			return nil
		}
		host := strings.TrimPrefix(strings.TrimPrefix(o, "https://"), "http://")
		host = strings.TrimSuffix(host, "/")
		if host != "" {
			out = append(out, host)
		}
	}
	return out
}

// HandleWS authorizes the caller, upgrades to a WebSocket, joins the project
// room, and exchanges presence with the rest of the room: the joiner receives
// the current roster, everyone else receives a peer_join; focus changes are
// relayed both ways. Unrecognised frames (Stage 3 element edits) are relayed
// verbatim.
func (h *Handler) HandleWS(w http.ResponseWriter, r *http.Request) {
	userID, ok := contextx.UserIDFrom(r.Context())
	if !ok || userID == "" {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	projectID := chi.URLParam(r, "projectId")
	if projectID == "" {
		http.Error(w, "project id is required", http.StatusBadRequest)
		return
	}

	// Reuse the REST access check: connecting only needs read access — a
	// viewer may watch, edit frames are gated per-frame in readPump.
	role, err := handlers.ResolveProjectRole(
		r.Context(), userID, projectID,
		h.clients.Scripts, h.clients.Collab, h.clients.Workspace,
	)
	if err != nil {
		apierror.Write(w, apierror.FromError(err))
		return
	}
	if !handlers.Can(role, handlers.ActionRead) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	// In an archived org everyone watches: the edits couldn't be saved.
	if handlers.Can(role, handlers.ActionRealtimeEdit) {
		if err := handlers.RequireActiveProjectOrg(r.Context(), h.clients.Scripts, h.clients.Workspace, projectID); errors.Is(err, handlers.ErrOrgArchived) {
			role = handlers.RoleViewer
		} else if err != nil {
			apierror.Write(w, err)
			return
		}
	}

	name, avatarURL := h.lookupIdentity(r.Context(), userID)

	acceptOpts := &websocket.AcceptOptions{}
	if len(h.originPatterns) > 0 {
		acceptOpts.OriginPatterns = h.originPatterns
	} else {
		// No configured patterns (dev / wildcard) — the gateway's OriginCheck
		// middleware already validated the Origin on this handshake.
		acceptOpts.InsecureSkipVerify = true
	}

	ws, err := websocket.Accept(w, r, acceptOpts)
	if err != nil {
		return // Accept has already written the failure
	}

	c := &conn{
		id:        h.hub.nextConnID(),
		projectID: projectID,
		userID:    userID,
		name:      name,
		avatarURL: avatarURL,
		role:      role,
		limiter:   newTokenBucket(editBucketCapacity, editBucketRefill, time.Now()),
		send:      make(chan []byte, sendBuffer),
	}

	// Join the local room (membership for delivery), capturing the local roster.
	roster := h.hub.join(projectID, c)
	defer h.hub.leave(projectID, c)

	// With a presence store, the join-time roster is the cluster-wide one so the
	// joiner sees peers on other gateway instances too, not just this one.
	if h.presence != nil {
		presenceOp(func(ctx context.Context) error { return h.presence.Add(ctx, projectID, c.peer()) })
		clusterCtx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
		if peers, err := h.presence.Roster(clusterCtx, projectID, c.id); err == nil {
			roster = peers
		}
		cancel()
		defer presenceOp(func(ctx context.Context) error { return h.presence.Remove(ctx, projectID, c.id) })
	}

	// Open a durable edit session so this user's soft-lock survives a reconnect
	// or a gateway restart (the presence store above is per-connection only). No
	// focus yet — that arrives with the first focus frame. Best-effort: a blank
	// id just means no persistence, and live presence is unaffected.
	c.sessionID = h.sessions.record(projectID, userID, "")
	defer h.sessions.end(c.sessionID)

	c.send <- encodeRoster(roster)
	h.hub.broadcast(projectID, c, encodePeer(TypePeerJoin, c.peer()))
	defer h.hub.broadcast(projectID, c, encodeLeave(c.id))

	// The request context is tied to the handshake; use a fresh one for the
	// connection lifetime, cancelled when either pump exits.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	defer ws.Close(websocket.StatusNormalClosure, "")

	go h.writePump(ctx, cancel, ws, c)
	h.readPump(ctx, ws, c, projectID)
}

// lookupIdentity resolves a display name and avatar for the connecting user.
// Failures (or a slow identity service) degrade to a generic name rather than
// blocking the handshake.
func (h *Handler) lookupIdentity(ctx context.Context, userID string) (name, avatarURL string) {
	fallback := "Someone"
	if len(userID) >= 8 {
		fallback = "User " + userID[:8]
	}
	lookupCtx, cancel := context.WithTimeout(ctx, identityTimeout)
	defer cancel()
	resp, err := h.clients.Identity.GetUser(lookupCtx, &identity.GetUserRequest{UserId: userID})
	if err != nil || resp.GetUser() == nil {
		return fallback, ""
	}
	u := resp.GetUser()
	name = strings.TrimSpace(fmt.Sprintf("%s %s", u.GetFirstName(), u.GetLastName()))
	if name == "" {
		name = u.GetUsername()
	}
	if name == "" {
		name = fallback
	}
	return name, u.GetAvatarUrl()
}

// readPump processes inbound frames until the peer disconnects or errors. Focus
// frames update presence and are relayed (with server-stamped identity);
// server-authoritative presence types from a client are ignored; everything
// else is relayed to the room verbatim for forward compatibility.
func (h *Handler) readPump(ctx context.Context, ws *websocket.Conn, c *conn, projectID string) {
	for {
		_, data, err := ws.Read(ctx)
		if err != nil {
			return
		}
		// Per-connection budget: drop frames from a socket that floods us. The
		// sender's autosave + reconnect resync recover anything dropped.
		if !c.limiter.allow(time.Now()) {
			continue
		}
		in, ok := parseInbound(data)
		if !ok {
			continue
		}
		switch in.Type {
		case TypeFocus:
			peer := h.hub.setFocus(c, in.ElementID, in.Label)
			h.hub.broadcast(projectID, c, encodePeer(TypeFocus, peer))
			if h.presence != nil {
				presenceOp(func(ctx context.Context) error { return h.presence.Update(ctx, projectID, peer) })
			}
			// Move the durable soft-lock to the newly focused element (and refresh
			// its activity). Empty elementID clears the focus while keeping the
			// session open.
			h.sessions.record(c.projectID, c.userID, in.ElementID)
		case TypeEdit:
			// Live content change — relay verbatim; the DB stays source of truth
			// via the sender's autosave. The sender is excluded by broadcast.
			// A viewer may join and receive updates but must not emit them: the
			// role resolved once at connect time (HandleWS) gates this, same
			// policy as the REST ActionEditContent check.
			if !handlers.Can(c.role, handlers.ActionRealtimeEdit) {
				continue
			}
			h.hub.broadcast(projectID, c, data)
		case TypeCaret:
			// Live cursor position — relay with server-stamped identity. Unlike
			// focus, it is NOT written to the presence store (typing-frequency
			// writes would thrash Redis) and never changes the connection's focus
			// state. Fans out cross-instance through the same broadcast path.
			h.hub.broadcast(projectID, c, encodeCaret(c, in.ElementID, in.Offset))
		case TypeRoster, TypePeerJoin, TypePeerLeave:
			// Presence is server-authoritative — never relay a client's claim.
			continue
		default:
			// Unrecognised — drop. New client→room frames must be added here
			// explicitly so a stray type can't be fanned out unchecked.
			continue
		}
	}
}

// writePump flushes queued frames and sends periodic pings. Any write failure
// cancels the connection so readPump unwinds too.
func (h *Handler) writePump(ctx context.Context, cancel context.CancelFunc, ws *websocket.Conn, c *conn) {
	ticker := time.NewTicker(heartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case msg := <-c.send:
			wctx, wcancel := context.WithTimeout(ctx, writeWait)
			err := ws.Write(wctx, websocket.MessageText, msg)
			wcancel()
			if err != nil {
				cancel()
				return
			}
		case <-ticker.C:
			pctx, pcancel := context.WithTimeout(ctx, writeWait)
			err := ws.Ping(pctx)
			pcancel()
			if err != nil {
				cancel()
				return
			}
			// Keep this connection's presence alive in the shared store.
			if h.presence != nil {
				presenceOp(func(opctx context.Context) error {
					return h.presence.Refresh(opctx, c.projectID, c.id)
				})
			}
			// Keep the durable session alive too, preserving its current focus
			// (passing the live focus, not empty, so the heartbeat never clears it).
			h.sessions.record(c.projectID, c.userID, h.hub.focusOf(c))
		}
	}
}
