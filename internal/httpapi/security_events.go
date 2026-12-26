package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/ridge-sh/kit/slicex"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
	"github.com/nimap-dev/nimap/internal/utils"
)

type SecurityEventUser struct {
	ID   *uuid.UUID `json:"id,omitempty" doc:"Missing for a login with a name nobody has"`
	Name *string    `json:"name,omitempty" doc:"The name at the time; for a failed login of an unknown user the name that was entered"`
}

type SecurityEventResponse struct {
	ID         int64                      `json:"id"`
	OccurredAt time.Time                  `json:"occurredAt"`
	Kind       apitypes.SecurityEventKind `json:"kind"`
	User       *SecurityEventUser         `json:"user,omitempty" doc:"The account the event is about"`
	Actor      *SecurityEventUser         `json:"actor,omitempty" doc:"Who did it; missing for an anonymous request and for the system"`
	IP         *string                    `json:"ip,omitempty"`
	UserAgent  *string                    `json:"userAgent,omitempty"`
	Details    auth.SecurityEventDetails  `json:"details"`
}

type SecurityEventsResponse struct {
	Events     []SecurityEventResponse `json:"events"`
	NextCursor *int64                  `json:"nextCursor,omitempty" doc:"Pass as cursor for the next page; missing on the last one"`
}

type SecurityEventsOutput struct {
	Body SecurityEventsResponse
}

type ListSecurityEventsInput struct {
	UserID []uuid.UUID                  `query:"userId" doc:"Only events about or by one of these users"`
	Kind   []apitypes.SecurityEventKind `query:"kind" doc:"Only these kinds of events"`
	From   time.Time                    `query:"from" doc:"Events at or after this time"`
	To     time.Time                    `query:"to" doc:"Events before this time"`
	Cursor int64                        `query:"cursor" minimum:"0"`
	Limit  int32                        `query:"limit" minimum:"1" maximum:"200" default:"50"`
}

type ListAccountSecurityEventsInput struct {
	Cursor int64 `query:"cursor" minimum:"0"`
	Limit  int32 `query:"limit" minimum:"1" maximum:"200" default:"10"`
}

type ListSecurityEventUsersOutput struct {
	Body []SecurityEventUser
}

func RegisterSecurityEvents(api huma.API, q *gen.Queries) {
	huma.Register(api, huma.Operation{
		OperationID: "list-security-events",
		Method:      http.MethodGet,
		Path:        "/api/admin/security-events",
		Summary:     "Returns logins and changes of accounts and API keys, newest first",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, in *ListSecurityEventsInput) (*SecurityEventsOutput, error) {
		params := gen.ListSecurityEventsParams{
			UserIds:  in.UserID,
			Kinds:    utils.EnumFilter(in.Kind),
			RowLimit: in.Limit + 1,
		}
		if !in.From.IsZero() {
			params.OccurredFrom = &in.From
		}
		if !in.To.IsZero() {
			params.OccurredTo = &in.To
		}
		if in.Cursor > 0 {
			params.Cursor = &in.Cursor
		}

		rows, err := q.ListSecurityEvents(ctx, params)
		if err != nil {
			return nil, huma.Error500InternalServerError("security event list failed")
		}

		return securityEventsOutput(rows, in.Limit)
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-security-event-users",
		Method:      http.MethodGet,
		Path:        "/api/admin/security-events/users",
		Summary:     "Returns everyone the security events name, deleted users included, for filtering them",
		Tags:        []string{"admin"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers, requireSessionMetaKey: true},
	}, func(ctx context.Context, _ *struct{}) (*ListSecurityEventUsersOutput, error) {
		rows, err := q.ListSecurityEventUsers(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("security event user list failed")
		}

		return &ListSecurityEventUsersOutput{Body: slicex.Map(rows, func(row gen.ListSecurityEventUsersRow) SecurityEventUser {
			return SecurityEventUser{ID: &row.ID, Name: row.Name}
		})}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-account-security-events",
		Method:      http.MethodGet,
		Path:        "/api/auth/account/security-events",
		Summary:     "Returns the current user's logins and account changes, newest first",
		Description: "The address and browser are left out of an event somebody else caused, such as an administrator resetting the password.",
		Tags:        []string{"auth"},
		Metadata:    map[string]any{requireSessionMetaKey: true},
	}, func(ctx context.Context, in *ListAccountSecurityEventsInput) (*SecurityEventsOutput, error) {
		id, _ := UserIDFromContext(ctx)

		params := gen.ListOwnSecurityEventsParams{UserID: id, RowLimit: in.Limit + 1}
		if in.Cursor > 0 {
			params.Cursor = &in.Cursor
		}

		rows, err := q.ListOwnSecurityEvents(ctx, params)
		if err != nil {
			return nil, huma.Error500InternalServerError("security event list failed")
		}

		for i := range rows {
			if rows[i].ActorID != nil && *rows[i].ActorID != id {
				rows[i].Ip = nil
				rows[i].UserAgent = nil
			}
		}

		return securityEventsOutput(rows, in.Limit)
	})
}

// securityEventsOutput renders a page of events from rows, which hold one more
// than limit when another page follows.
func securityEventsOutput(rows []gen.AuthSecurityEvent, limit int32) (*SecurityEventsOutput, error) {
	body := SecurityEventsResponse{Events: make([]SecurityEventResponse, 0, len(rows))}
	if len(rows) > int(limit) {
		rows = rows[:limit]
		body.NextCursor = &rows[len(rows)-1].ID
	}

	for _, row := range rows {
		event := SecurityEventResponse{
			ID:         row.ID,
			OccurredAt: row.OccurredAt,
			Kind:       apitypes.SecurityEventKind(row.Kind),
			UserAgent:  row.UserAgent,
		}
		if err := json.Unmarshal(row.Details, &event.Details); err != nil {
			return nil, huma.Error500InternalServerError("security event list failed")
		}
		if row.UserID != nil || row.UserName != nil {
			event.User = &SecurityEventUser{ID: row.UserID, Name: row.UserName}
		}
		if row.ActorID != nil {
			event.Actor = &SecurityEventUser{ID: row.ActorID, Name: row.ActorName}
		}
		if row.Ip != nil {
			ip := row.Ip.String()
			event.IP = &ip
		}
		body.Events = append(body.Events, event)
	}

	return &SecurityEventsOutput{Body: body}, nil
}
