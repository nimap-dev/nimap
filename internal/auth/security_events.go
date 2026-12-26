package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"time"

	"uuid"

	"github.com/nimap-dev/nimap/internal/db/gen"
)

const (
	maxUserAgentLength    = 500
	maxSecurityNameLength = 100
)

// Reasons a login or an API key was refused, as SecurityEventDetails carries
// them.
const (
	ReasonUnknownUser   = "unknown_user"
	ReasonNoPassword    = "no_password"
	ReasonWrongPassword = "wrong_password"
	ReasonSSOFailed     = "sso_failed"
	ReasonSSONotAllowed = "sso_not_allowed"
	ReasonKeyUnknown    = "unknown_key"
	ReasonKeyExpired    = "expired_key"
)

const (
	MethodPassword = "password"
	MethodSSO      = "sso"
)

// SecurityEvent is one entry of the security audit: who got in, who did not,
// and what happened to accounts and API keys.
type SecurityEvent struct {
	Kind gen.AuthSecurityEventKind
	// UserID is the account the event is about.
	UserID uuid.UUID
	// UserName is needed only when there is no account to read the name from.
	UserName string
	// ActorID is who did it, unset for an anonymous request and for the system.
	ActorID uuid.UUID
	Details SecurityEventDetails
}

// SecurityEventDetails is what is worth knowing beyond who and when. Which
// fields are set depends on the kind of event. It never holds a secret.
type SecurityEventDetails struct {
	Method    string                `json:"method,omitempty" enum:"password,sso" doc:"How the user logged in or tried to"`
	Reason    string                `json:"reason,omitempty" enum:"unknown_user,no_password,wrong_password,sso_failed,sso_not_allowed,unknown_key,expired_key" doc:"Why a login or an API key was refused"`
	Issuer    string                `json:"issuer,omitempty" doc:"OIDC issuer of the single sign-on account"`
	Email     string                `json:"email,omitempty" doc:"Email the issuer reported"`
	KeyName   string                `json:"keyName,omitempty"`
	KeyPrefix string                `json:"keyPrefix,omitempty" doc:"The start of the API key"`
	ReadOnly  bool                  `json:"readOnly,omitempty" doc:"Whether the created API key may only read"`
	Changes   []SecurityEventChange `json:"changes,omitempty"`
}

type SecurityEventChange struct {
	Field  string `json:"field" enum:"username,email,role"`
	Before string `json:"before,omitempty"`
	After  string `json:"after"`
}

type client struct {
	ip        *netip.Addr
	userAgent *string
}

type clientKey struct{}

// RecordSecurityEvent stores event with the client the request came from. Pass
// the queries of the transaction making the change, so neither is saved
// without the other.
func RecordSecurityEvent(ctx context.Context, q *gen.Queries, event SecurityEvent) error {
	event.Details.Email = cleanText(event.Details.Email, maxUserAgentLength)
	details, err := json.Marshal(event.Details)
	if err != nil {
		return fmt.Errorf("encode security event: %w", err)
	}

	from, _ := ctx.Value(clientKey{}).(client)
	params := gen.CreateSecurityEventParams{
		Kind:      event.Kind,
		Ip:        from.ip,
		UserAgent: from.userAgent,
		Details:   details,
	}
	if event.UserID != uuid.Nil() {
		params.UserID = &event.UserID
	}
	if name := cleanText(event.UserName, maxSecurityNameLength); name != "" {
		params.UserName = &name
	}
	if event.ActorID != uuid.Nil() {
		params.ActorID = &event.ActorID
	}

	if err := q.CreateSecurityEvent(ctx, params); err != nil {
		return fmt.Errorf("record security event %s: %w", event.Kind, err)
	}
	return nil
}

// RecordSecurityEventOrLog stores an event for a request that is refused or ends either
// way, so a failure is only logged. A client that hangs up early is recorded
// too.
func RecordSecurityEventOrLog(ctx context.Context, q *gen.Queries, event SecurityEvent) {
	ctx = context.WithoutCancel(ctx)
	if err := RecordSecurityEvent(ctx, q, event); err != nil {
		slog.ErrorContext(ctx, "could not record security event", "kind", event.Kind, "error", err)
	}
}

// RecordRejectedAPIKey stores that a key was refused, at most once a minute per
// address, so a script left with a dead key does not fill the audit.
func RecordRejectedAPIKey(ctx context.Context, q *gen.Queries, userID *uuid.UUID, details SecurityEventDetails) {
	ctx = context.WithoutCancel(ctx)
	from, _ := ctx.Value(clientKey{}).(client)

	details.KeyPrefix = cleanText(details.KeyPrefix, maxSecurityNameLength)
	encoded, err := json.Marshal(details)
	if err == nil {
		err = q.CreateRejectedAPIKeyEvent(ctx, gen.CreateRejectedAPIKeyEventParams{
			UserID:    userID,
			Ip:        from.ip,
			UserAgent: from.userAgent,
			Details:   encoded,
		})
	}
	if err != nil {
		slog.ErrorContext(ctx, "could not record rejected api key", "error", err)
	}
}

// PruneSecurityEvents deletes events older than days, now and then once a day
// until ctx ends.
func PruneSecurityEvents(ctx context.Context, q *gen.Queries, days int) {
	ticker := time.NewTicker(24 * time.Hour)
	defer ticker.Stop()

	for {
		deleted, err := q.DeleteSecurityEventsBefore(ctx, time.Now().AddDate(0, 0, -days))
		switch {
		case ctx.Err() != nil:
			return
		case err != nil:
			slog.Error("could not delete old security events", "error", err)
		case deleted > 0:
			slog.Info("deleted old security events", "count", deleted, "older_than_days", days)
		}

		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// ClientMiddleware puts the address and browser of the client on the request
// context for the security audit. X-Forwarded-For counts only when the
// connection comes from a trusted proxy, because anyone else can make it up.
func ClientMiddleware(trustedProxies []netip.Prefix) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			from := client{ip: clientIP(r, trustedProxies)}
			if userAgent := cleanText(r.UserAgent(), maxUserAgentLength); userAgent != "" {
				from.userAgent = &userAgent
			}
			next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), clientKey{}, from)))
		})
	}
}

// clientIP walks from the connection back through X-Forwarded-For and returns
// the first address that is not a trusted proxy. Each proxy appends the address
// it was called from, so what stands left of that one is the client's own word.
func clientIP(r *http.Request, trustedProxies []netip.Prefix) *netip.Addr {
	remote, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return nil
	}
	ip := remote.Addr().Unmap().WithZone("")

	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for _, hop := range slices.Backward(hops) {
		if !slices.ContainsFunc(trustedProxies, func(proxy netip.Prefix) bool { return proxy.Contains(ip) }) {
			break
		}

		hop = strings.TrimSpace(hop)
		next, err := netip.ParseAddr(hop)
		if err != nil {
			withPort, err := netip.ParseAddrPort(hop)
			if err != nil {
				break
			}
			next = withPort.Addr()
		}
		ip = next.Unmap().WithZone("")
	}

	return &ip
}

// cleanText makes text a client sent storable: valid, without null characters
// and at most limit characters long.
func cleanText(text string, limit int) string {
	text = strings.ReplaceAll(strings.ToValidUTF8(text, ""), "\x00", "")
	if runes := []rune(text); len(runes) > limit {
		return string(runes[:limit])
	}
	return text
}
