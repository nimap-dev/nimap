package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
)

type LogicalLocationRef struct {
	ID   uuid.UUID `json:"id"`
	Code *string   `json:"code,omitempty" doc:"Set on the places nimap starts with, until they are renamed; clients translate the name by it"`
	Name string    `json:"name"`
}

type LogicalLocationResponse struct {
	ID          uuid.UUID                `json:"id"`
	Code        *string                  `json:"code,omitempty" doc:"Set on the places nimap starts with, until they are renamed; clients translate the name by it"`
	Name        string                   `json:"name"`
	Status      apitypes.LifecycleStatus `json:"status"`
	IsDefault   bool                     `json:"isDefault" doc:"The place offered first when devices leave the map; exactly one place is the default"`
	DeviceCount int64                    `json:"deviceCount" doc:"Devices that are in this place now"`
	CreatedAt   time.Time                `json:"createdAt"`
	UpdatedAt   time.Time                `json:"updatedAt"`
}

type LogicalLocationRequest struct {
	Name string `json:"name" minLength:"1" maxLength:"100"`
}

func (r *LogicalLocationRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type CreateLogicalLocationInput struct {
	Body LogicalLocationRequest
}

type UpdateLogicalLocationInput struct {
	ID   uuid.UUID `path:"id"`
	Body LogicalLocationRequest
}

type UpdateLogicalLocationStatusInput struct {
	ID   uuid.UUID `path:"id"`
	Body struct {
		Status apitypes.LifecycleStatus `json:"status"`
	}
}

type LogicalLocationIDInput struct {
	ID uuid.UUID `path:"id"`
}

type LogicalLocationOutput struct {
	Body LogicalLocationResponse
}

type ListLogicalLocationsOutput struct {
	Body []LogicalLocationResponse
}

func RegisterLogicalLocations(api huma.API, q *gen.Queries, pool *pgxpool.Pool) {
	huma.Register(api, huma.Operation{
		OperationID: "list-logical-locations",
		Method:      http.MethodGet,
		Path:        "/api/logical-locations",
		Summary:     "Returns the places a device can be in without being on a floor, such as storage or service",
		Description: "The default place comes first, then the rest by name. Decommissioned places are included.",
		Tags:        []string{"logical-locations"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, _ *struct{}) (*ListLogicalLocationsOutput, error) {
		rows, err := q.ListLogicalLocations(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("logical location list failed")
		}

		result := make([]LogicalLocationResponse, 0, len(rows))
		for _, row := range rows {
			result = append(result, logicalLocationResponse(gen.GetLogicalLocationRow(row)))
		}

		return &ListLogicalLocationsOutput{Body: result}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-logical-location",
		Method:        http.MethodPost,
		Path:          "/api/logical-locations",
		Summary:       "Creates a logical location",
		Tags:          []string{"logical-locations"},
		DefaultStatus: http.StatusCreated,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *CreateLogicalLocationInput) (*LogicalLocationOutput, error) {
		id, err := q.CreateLogicalLocation(ctx, strings.TrimSpace(in.Body.Name))
		if err != nil {
			if invalid := logicalLocationCheckError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("logical location creation failed")
		}

		return logicalLocationOutput(ctx, q, id, "logical location creation failed")
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-logical-location",
		Method:      http.MethodPut,
		Path:        "/api/logical-locations/{id}",
		Summary:     "Renames the logical location with the provided id",
		Description: "A new name drops the code, so clients show the name as written instead of translating it.",
		Tags:        []string{"logical-locations"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateLogicalLocationInput) (*LogicalLocationOutput, error) {
		id, err := q.UpdateLogicalLocation(ctx, gen.UpdateLogicalLocationParams{
			ID:   in.ID,
			Name: strings.TrimSpace(in.Body.Name),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("logical location not found")
			}

			if invalid := logicalLocationCheckError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("logical location update failed")
		}

		return logicalLocationOutput(ctx, q, id, "logical location update failed")
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-logical-location-status",
		Method:      http.MethodPatch,
		Path:        "/api/logical-locations/{id}/status",
		Summary:     "Updates the status of the logical location with the provided id",
		Description: "The default place stays active; make another place the default first. " +
			"Devices already in a decommissioned place stay there, but no more can be moved in.",
		Tags:     []string{"logical-locations"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateLogicalLocationStatusInput) (*LogicalLocationOutput, error) {
		id, err := q.UpdateLogicalLocationStatus(ctx, gen.UpdateLogicalLocationStatusParams{
			ID:     in.ID,
			Status: gen.LifecycleStatus(in.Body.Status),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("logical location not found")
			}

			if invalid := logicalLocationCheckError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("logical location status update failed")
		}

		return logicalLocationOutput(ctx, q, id, "logical location status update failed")
	})

	huma.Register(api, huma.Operation{
		OperationID: "set-default-logical-location",
		Method:      http.MethodPut,
		Path:        "/api/logical-locations/{id}/default",
		Summary:     "Makes the logical location with the provided id the default",
		Description: "The place that was the default stops being it. Only an active place can be the default.",
		Tags:        []string{"logical-locations"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *LogicalLocationIDInput) (*LogicalLocationOutput, error) {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("default logical location change failed")
		}
		defer tx.Rollback(ctx)

		qtx := q.WithTx(tx)
		if err := qtx.ClearDefaultLogicalLocation(ctx); err != nil {
			return nil, huma.Error500InternalServerError("default logical location change failed")
		}

		id, err := qtx.SetDefaultLogicalLocation(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("logical location not found")
			}

			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.ConstraintName == "logical_location_default_active" {
				return nil, huma.Error409Conflict("only an active logical location can be the default")
			}

			return nil, huma.Error500InternalServerError("default logical location change failed")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("default logical location change failed")
		}

		return logicalLocationOutput(ctx, q, id, "default logical location change failed")
	})

	huma.Register(api, huma.Operation{
		OperationID:   "delete-logical-location",
		Method:        http.MethodDelete,
		Path:          "/api/logical-locations/{id}",
		Summary:       "Deletes the logical location with the provided id",
		Description:   "Refused for the default place and for a place any device has ever been in; decommission it instead.",
		Tags:          []string{"logical-locations"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *LogicalLocationIDInput) (*struct{}, error) {
		location, err := q.GetLogicalLocation(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("logical location not found")
			}

			return nil, huma.Error500InternalServerError("logical location deletion failed")
		}
		if location.IsDefault {
			return nil, huma.Error409Conflict("the default logical location cannot be deleted; make another place the default first")
		}

		if _, err := q.DeleteLogicalLocation(ctx, in.ID); err != nil {
			if isStillReferenced(err) {
				return nil, huma.Error409Conflict("devices have been in this logical location; decommission it instead of deleting it")
			}

			return nil, huma.Error500InternalServerError("logical location deletion failed")
		}

		return nil, nil
	})
}

func logicalLocationOutput(ctx context.Context, q *gen.Queries, id uuid.UUID, failure string) (*LogicalLocationOutput, error) {
	row, err := q.GetLogicalLocation(ctx, id)
	if err != nil {
		return nil, huma.Error500InternalServerError(failure)
	}

	return &LogicalLocationOutput{Body: logicalLocationResponse(row)}, nil
}

func logicalLocationResponse(row gen.GetLogicalLocationRow) LogicalLocationResponse {
	return LogicalLocationResponse{
		ID:          row.ID,
		Code:        row.Code,
		Name:        row.Name,
		Status:      apitypes.LifecycleStatus(row.Status),
		IsDefault:   row.IsDefault,
		DeviceCount: row.DeviceCount,
		CreatedAt:   row.CreatedAt,
		UpdatedAt:   row.UpdatedAt,
	}
}

func logicalLocationCheckError(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return nil
	}

	switch {
	case pgErr.Code == "23505":
		return huma.Error409Conflict(
			"a logical location with that name already exists",
			&huma.ErrorDetail{Location: "body.name", Message: "name is taken"},
		)
	case pgErr.ConstraintName == "logical_location_default_active":
		return huma.Error409Conflict("the default logical location stays active; make another place the default first")
	case pgErr.Code == "23514":
		return huma.Error422UnprocessableEntity("name cannot be blank")
	default:
		return nil
	}
}
