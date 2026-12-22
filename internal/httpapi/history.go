package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"reflect"
	"slices"
	"time"

	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/ridge-sh/kit/slicex"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
	"github.com/nimap-dev/nimap/internal/utils"
)

// hiddenHistoryFields are columns that say nothing to a reader: they change on
// every write, repeat another field or point into storage.
var hiddenHistoryFields = []string{
	"id",
	"created_at",
	"updated_at",
	"representative_point",
	"storage_path",
	"checksum",
	"tag_kind",
	"code_next",
}

type HistoryActor struct {
	ID   uuid.UUID `json:"id"`
	Name *string   `json:"name,omitempty" doc:"The name when the change was made; missing once the user or key is gone"`
}

type HistoryFieldChange struct {
	Field  string `json:"field" doc:"The database column, such as serial_number"`
	Before any    `json:"before" doc:"Null for a value that was not set; a geometry is {\"geometry\": true}"`
	After  any    `json:"after"`
}

type HistoryEntry struct {
	ID          int64                `json:"id"`
	ChangedAt   time.Time            `json:"changedAt"`
	RequestID   *uuid.UUID           `json:"requestId,omitempty" doc:"Shared by every change of one request"`
	Action      apitypes.AuditAction `json:"action"`
	Kind        apitypes.RecordKind  `json:"kind"`
	RecordID    uuid.UUID            `json:"recordId"`
	RecordLabel *string              `json:"recordLabel,omitempty"`
	ParentKind  *apitypes.RecordKind `json:"parentKind,omitempty"`
	ParentID    *uuid.UUID           `json:"parentId,omitempty"`
	User        *HistoryActor        `json:"user,omitempty" doc:"Missing for a change the system made"`
	APIKey      *HistoryActor        `json:"apiKey,omitempty" doc:"Set when the change came through an API key"`
	Changes     []HistoryFieldChange `json:"changes" doc:"The fields that changed; for a create or delete the fields that were set"`
}

type HistoryReference struct {
	Kind    apitypes.RecordKind `json:"kind"`
	Label   string              `json:"label"`
	Deleted bool                `json:"deleted"`
}

type HistoryResponse struct {
	Entries    []HistoryEntry              `json:"entries"`
	References map[string]HistoryReference `json:"references" doc:"Names of the records the entries and their values point at, by id"`
	NextCursor *int64                      `json:"nextCursor,omitempty" doc:"Pass as cursor for the next page; missing on the last one"`
}

type ListHistoryInput struct {
	RecordID  uuid.UUID              `query:"recordId" doc:"A record; its child records' changes, such as a floor's rooms, are included. Without it the history of all records is listed, which only an administrator may do."`
	Kind      []apitypes.RecordKind  `query:"kind" doc:"Only changes of these kinds of records"`
	UserID    []uuid.UUID            `query:"userId" doc:"Only changes made by one of these users"`
	Action    []apitypes.AuditAction `query:"action" doc:"Only these kinds of changes"`
	RequestID uuid.UUID              `query:"requestId"`
	From      time.Time              `query:"from" doc:"Changes at or after this time"`
	To        time.Time              `query:"to" doc:"Changes before this time"`
	Cursor    int64                  `query:"cursor" minimum:"0"`
	Limit     int32                  `query:"limit" minimum:"1" maximum:"200" default:"50"`
}

type HistoryOutput struct {
	Body HistoryResponse
}

type HistoryUserResponse struct {
	ID   uuid.UUID `json:"id"`
	Name *string   `json:"name,omitempty"`
}

type ListHistoryUsersOutput struct {
	Body []HistoryUserResponse
}

func RegisterHistory(api huma.API, q *gen.Queries) {
	huma.Register(api, huma.Operation{
		OperationID: "list-history",
		Method:      http.MethodGet,
		Path:        "/api/history",
		Summary:     "Returns changes of records, newest first",
		Description: "Anyone who may read records may read one record's history; the history of all records is for administrators.",
		Tags:        []string{"history"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *ListHistoryInput) (*HistoryOutput, error) {
		if roleID, _ := RoleIDFromContext(ctx); in.RecordID == uuid.Nil() && !auth.Allows(roleID, auth.ManageUsers) {
			return nil, huma.Error403Forbidden("give recordId; the history of all records is for administrators")
		}

		params := gen.ListAuditLogParams{
			RecordKinds: utils.EnumFilter(in.Kind),
			UserIds:     in.UserID,
			Actions:     utils.EnumFilter(in.Action),
			RowLimit:    in.Limit + 1,
		}
		if in.RecordID != uuid.Nil() {
			params.RecordID = &in.RecordID
		}
		if in.RequestID != uuid.Nil() {
			params.RequestID = &in.RequestID
		}
		if !in.From.IsZero() {
			params.ChangedFrom = &in.From
		}
		if !in.To.IsZero() {
			params.ChangedTo = &in.To
		}
		if in.Cursor > 0 {
			params.Cursor = &in.Cursor
		}

		rows, err := q.ListAuditLog(ctx, params)
		if err != nil {
			return nil, huma.Error500InternalServerError("history list failed")
		}

		body := HistoryResponse{
			Entries:    make([]HistoryEntry, 0, len(rows)),
			References: map[string]HistoryReference{},
		}
		if len(rows) > int(in.Limit) {
			rows = rows[:in.Limit]
			body.NextCursor = &rows[len(rows)-1].ID
		}

		var ids []uuid.UUID
		for _, row := range rows {
			entry, err := historyEntry(row)
			if err != nil {
				return nil, huma.Error500InternalServerError("history list failed")
			}

			ids = append(ids, entry.RecordID)
			if entry.ParentID != nil {
				ids = append(ids, *entry.ParentID)
			}
			for _, change := range entry.Changes {
				for _, value := range []any{change.Before, change.After} {
					if text, ok := value.(string); ok {
						if id, err := uuid.Parse(text); err == nil {
							ids = append(ids, id)
						}
					}
				}
			}

			body.Entries = append(body.Entries, entry)
		}

		references, err := q.ListAuditReferences(ctx, ids)
		if err != nil {
			return nil, huma.Error500InternalServerError("history list failed")
		}
		for _, reference := range references {
			body.References[reference.RecordID.String()] = HistoryReference{
				Kind:    apitypes.RecordKind(reference.RecordKind),
				Label:   reference.RecordLabel,
				Deleted: reference.Deleted,
			}
		}

		return &HistoryOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-history-users",
		Method:      http.MethodGet,
		Path:        "/api/history/users",
		Summary:     "Returns everyone who has changed a record, for filtering the history",
		Tags:        []string{"history"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ManageUsers},
	}, func(ctx context.Context, _ *struct{}) (*ListHistoryUsersOutput, error) {
		rows, err := q.ListAuditUsers(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("history user list failed")
		}

		return &ListHistoryUsersOutput{Body: slicex.Map(rows, func(row gen.ListAuditUsersRow) HistoryUserResponse {
			return HistoryUserResponse{ID: row.UserID, Name: row.UserName}
		})}, nil
	})
}

// historyEntry turns a stored entry into its response, comparing the stored
// rows field by field so only what changed goes out.
func historyEntry(row gen.AuditLog) (HistoryEntry, error) {
	entry := HistoryEntry{
		ID:          row.ID,
		ChangedAt:   row.ChangedAt,
		RequestID:   row.RequestID,
		Action:      apitypes.AuditAction(row.Action),
		Kind:        apitypes.RecordKind(row.RecordKind),
		RecordID:    row.RecordID,
		RecordLabel: row.RecordLabel,
		ParentID:    row.ParentID,
		Changes:     []HistoryFieldChange{},
	}
	if row.ParentKind != nil {
		kind := apitypes.RecordKind(*row.ParentKind)
		entry.ParentKind = &kind
	}
	if row.UserID != nil {
		entry.User = &HistoryActor{ID: *row.UserID, Name: row.UserName}
	}
	if row.ApiKeyID != nil {
		entry.APIKey = &HistoryActor{ID: *row.ApiKeyID, Name: row.ApiKeyName}
	}

	var before, after map[string]any
	if row.Before != nil {
		if err := json.Unmarshal(row.Before, &before); err != nil {
			return entry, err
		}
	}
	if row.After != nil {
		if err := json.Unmarshal(row.After, &after); err != nil {
			return entry, err
		}
	}

	var fields []string
	for field := range before {
		fields = append(fields, field)
	}
	for field := range after {
		if _, ok := before[field]; !ok {
			fields = append(fields, field)
		}
	}
	slices.Sort(fields)

	for _, field := range fields {
		if slices.Contains(hiddenHistoryFields, field) {
			continue
		}

		old, new := before[field], after[field]
		if old == nil && new == nil || reflect.DeepEqual(old, new) {
			continue
		}

		for _, value := range []*any{&old, &new} {
			if geometry, ok := (*value).(map[string]any); ok && geometry["coordinates"] != nil {
				*value = map[string]any{"geometry": true}
			}
		}

		entry.Changes = append(entry.Changes, HistoryFieldChange{Field: field, Before: old, After: new})
	}

	return entry, nil
}
