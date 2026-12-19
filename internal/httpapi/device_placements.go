package httpapi

import (
	"context"
	"errors"
	"net/http"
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

type SetDevicePlacementRequest struct {
	FloorID  uuid.UUID       `json:"floorId"`
	RoomID   *uuid.UUID      `json:"roomId,omitempty" doc:"A room on the same floor; leave it out for a device on the floor but in no room"`
	AutoRoom bool            `json:"autoRoom,omitempty" doc:"Put the device in whichever room of the floor covers the position, instead of giving roomId"`
	Position *apitypes.Point `json:"position,omitempty" doc:"Where on the floor, in [longitude, latitude]; leave it out when only the room is known"`
}

type SetDevicePlacementInput struct {
	ID   uuid.UUID `path:"id"`
	Body SetDevicePlacementRequest
}

type RemoveDevicePlacementInput struct {
	ID uuid.UUID `path:"id"`
}

type ListDevicePlacementsInput struct {
	ID uuid.UUID `path:"id"`
}

type DevicePlacementHistoryResponse struct {
	ID              uuid.UUID           `json:"id"`
	Floor           *FloorRef           `json:"floor,omitempty" doc:"Set for a stay on a floor; missing for a stay in a logical location"`
	Building        *BuildingRef        `json:"building,omitempty"`
	Room            *RoomRef            `json:"room,omitempty"`
	Position        *apitypes.Point     `json:"position,omitempty" doc:"The last position the device had while placed here"`
	LogicalLocation *LogicalLocationRef `json:"logicalLocation,omitempty" doc:"Set for a stay in a logical location, such as storage"`
	PlacedAt        time.Time           `json:"placedAt"`
	RemovedAt       *time.Time          `json:"removedAt,omitempty" doc:"When the device left; missing for where it is now"`
}

type MoveDeviceToLogicalLocationRequest struct {
	LogicalLocationID uuid.UUID `json:"logicalLocationId"`
}

type MoveDeviceToLogicalLocationInput struct {
	ID   uuid.UUID `path:"id"`
	Body MoveDeviceToLogicalLocationRequest
}

type MoveDevicesToLogicalLocationInput struct {
	Body struct {
		DeviceIDs         []uuid.UUID `json:"deviceIds" minItems:"1" maxItems:"500"`
		LogicalLocationID uuid.UUID   `json:"logicalLocationId"`
	}
}

type ListDevicePlacementsOutput struct {
	Body []DevicePlacementHistoryResponse
}

func RegisterDevicePlacements(api huma.API, q *gen.Queries, pool *pgxpool.Pool) {
	huma.Register(api, huma.Operation{
		OperationID: "list-device-placements",
		Method:      http.MethodGet,
		Path:        "/api/devices/{id}/placements",
		Summary:     "Returns where the device has been, newest first",
		Description: "Each entry is a stay on one floor and in one room, or in one logical location. " +
			"Moving the position within a floor and room changes the entry rather than adding one.",
		Tags:     []string{"devices"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *ListDevicePlacementsInput) (*ListDevicePlacementsOutput, error) {
		rows, err := q.ListDevicePlacements(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("device placement history failed")
		}

		result := make([]DevicePlacementHistoryResponse, 0, len(rows))
		for _, row := range rows {
			entry := DevicePlacementHistoryResponse{
				ID:        row.ID,
				PlacedAt:  row.PlacedAt,
				RemovedAt: row.RemovedAt,
			}

			if row.FloorID != nil {
				entry.Floor = &FloorRef{ID: *row.FloorID, Name: *row.FloorName, Number: *row.FloorNumber}
				entry.Building = &BuildingRef{ID: *row.BuildingID, Name: *row.BuildingName}
			}

			if row.LogicalLocationID != nil {
				entry.LogicalLocation = &LogicalLocationRef{
					ID:   *row.LogicalLocationID,
					Code: row.LogicalLocationCode,
					Name: *row.LogicalLocationName,
				}
			}

			if row.RoomID != nil && row.RoomName != nil {
				entry.Room = &RoomRef{ID: *row.RoomID, Name: *row.RoomName, Number: row.RoomNumber}
			}

			entry.Position, err = apitypes.DecodeGeoJSON[apitypes.Point](row.Position)
			if err != nil {
				return nil, huma.Error500InternalServerError("device placement history failed")
			}

			result = append(result, entry)
		}

		return &ListDevicePlacementsOutput{Body: result}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "set-device-placement",
		Method:      http.MethodPut,
		Path:        "/api/devices/{id}/placement",
		Summary:     "Places the device on a floor, optionally in a room and at a position",
		Description: "Moving the position within the same floor and room changes the current placement. " +
			"A different floor or room ends it and starts a new one, so the move stays in the device's history.",
		Tags:     []string{"devices"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *SetDevicePlacementInput) (*DeviceOutput, error) {
		if in.Body.AutoRoom && in.Body.RoomID != nil {
			return nil, huma.Error422UnprocessableEntity("give roomId or autoRoom, not both")
		}
		if in.Body.AutoRoom && in.Body.Position == nil {
			return nil, huma.Error422UnprocessableEntity("autoRoom needs a position")
		}

		position, err := apitypes.PointGeoJSON(in.Body.Position)
		if err != nil {
			return nil, huma.Error422UnprocessableEntity("position is not a valid point")
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("device placement failed")
		}
		defer tx.Rollback(ctx)

		qtx := q.WithTx(tx)

		roomID := in.Body.RoomID
		if in.Body.AutoRoom {
			id, err := qtx.FindRoomAtPoint(ctx, gen.FindRoomAtPointParams{
				FloorID:  in.Body.FloorID,
				Position: *position,
			})
			switch {
			case err == nil:
				roomID = &id
			case !errors.Is(err, pgx.ErrNoRows):
				if invalid := devicePlacementCheckError(err); invalid != nil {
					return nil, invalid
				}

				return nil, huma.Error500InternalServerError("device placement failed")
			}
		}

		current, err := qtx.LockCurrentDevicePlacement(ctx, in.ID)
		sameRoom := (current.RoomID == nil && roomID == nil) ||
			(current.RoomID != nil && roomID != nil && *current.RoomID == *roomID)
		switch {
		case err == nil && current.FloorID != nil && *current.FloorID == in.Body.FloorID && sameRoom:
			_, err = qtx.UpdateDevicePlacementPosition(ctx, gen.UpdateDevicePlacementPositionParams{
				ID:       current.ID,
				Position: position,
			})
		case err == nil || errors.Is(err, pgx.ErrNoRows):
			if err == nil {
				_, err = qtx.EndDevicePlacement(ctx, in.ID)
				if err != nil {
					return nil, huma.Error500InternalServerError("device placement failed")
				}
			}

			_, err = qtx.CreateDevicePlacement(ctx, gen.CreateDevicePlacementParams{
				DeviceID: in.ID,
				FloorID:  in.Body.FloorID,
				RoomID:   roomID,
				Position: position,
			})
		}
		if err != nil {
			if invalid := devicePlacementCheckError(err); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("device placement failed")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("device placement failed")
		}

		body, err := getDeviceResponse(ctx, q, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("device placement failed")
		}

		return &DeviceOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "move-device-to-logical-location",
		Method:      http.MethodPut,
		Path:        "/api/devices/{id}/logical-location",
		Summary:     "Moves the device to a logical location, such as storage or service",
		Description: "Ends where the device is now, on a floor or in another logical location, so the move stays in its history. " +
			"Only an active logical location takes devices.",
		Tags:     []string{"devices"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *MoveDeviceToLogicalLocationInput) (*DeviceOutput, error) {
		if err := moveDevicesToLogicalLocation(ctx, q, pool, []uuid.UUID{in.ID}, in.Body.LogicalLocationID); err != nil {
			return nil, err
		}

		body, err := getDeviceResponse(ctx, q, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("device not found")
			}

			return nil, huma.Error500InternalServerError("device move failed")
		}

		return &DeviceOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "move-devices-to-logical-location",
		Method:        http.MethodPost,
		Path:          "/api/devices/logical-location",
		Summary:       "Moves several devices to a logical location at once",
		Description:   "All of the devices move or none of them do.",
		Tags:          []string{"devices"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *MoveDevicesToLogicalLocationInput) (*struct{}, error) {
		return nil, moveDevicesToLogicalLocation(ctx, q, pool, in.Body.DeviceIDs, in.Body.LogicalLocationID)
	})

	huma.Register(api, huma.Operation{
		OperationID:   "remove-device-placement",
		Method:        http.MethodDelete,
		Path:          "/api/devices/{id}/placement",
		Summary:       "Takes the device off the map or out of its logical location",
		Description:   "Ends the current placement only, leaving the device with no known place. The device, its data and its placement history stay.",
		Tags:          []string{"devices"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *RemoveDevicePlacementInput) (*struct{}, error) {
		affected, err := q.EndDevicePlacement(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("device placement removal failed")
		}

		if affected == 0 {
			return nil, huma.Error404NotFound("device is not placed anywhere")
		}

		return nil, nil
	})
}

func moveDevicesToLogicalLocation(
	ctx context.Context,
	q *gen.Queries,
	pool *pgxpool.Pool,
	deviceIDs []uuid.UUID,
	logicalLocationID uuid.UUID,
) error {
	status, err := q.GetLogicalLocationStatus(ctx, logicalLocationID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return huma.Error422UnprocessableEntity(
				"logical location not found",
				&huma.ErrorDetail{Location: "body.logicalLocationId", Message: "no such logical location"},
			)
		}

		return huma.Error500InternalServerError("device move failed")
	}
	if status != gen.LifecycleStatusActive {
		return huma.Error422UnprocessableEntity(
			"devices can only be moved to an active logical location",
			&huma.ErrorDetail{Location: "body.logicalLocationId", Message: "not active"},
		)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return huma.Error500InternalServerError("device move failed")
	}
	defer tx.Rollback(ctx)

	if err := placeInLogicalLocation(ctx, q.WithTx(tx), deviceIDs, logicalLocationID); err != nil {
		return err
	}

	if err := tx.Commit(ctx); err != nil {
		return huma.Error500InternalServerError("device move failed")
	}

	return nil
}

// placeInLogicalLocation ends where the devices are now and starts a stay in
// the logical location. A device already there keeps its stay, so the history
// does not grow a second entry for the same place.
func placeInLogicalLocation(ctx context.Context, qtx *gen.Queries, deviceIDs []uuid.UUID, logicalLocationID uuid.UUID) error {
	if _, err := qtx.EndDevicePlacements(ctx, gen.EndDevicePlacementsParams{
		DeviceIds:             deviceIDs,
		KeepLogicalLocationID: &logicalLocationID,
	}); err != nil {
		return huma.Error500InternalServerError("device move failed")
	}

	if _, err := qtx.CreateLogicalPlacements(ctx, gen.CreateLogicalPlacementsParams{
		DeviceIds:         deviceIDs,
		LogicalLocationID: &logicalLocationID,
	}); err != nil {
		if invalid := devicePlacementCheckError(err); invalid != nil {
			return invalid
		}

		return huma.Error500InternalServerError("device move failed")
	}

	return nil
}

// devicePlacementCheckError turns a constraint on `device_placements` that the
// caller violated, or a position PostGIS could not read, into a readable 4xx,
// and returns nil for anything else.
func devicePlacementCheckError(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return nil
	}

	switch pgErr.Code {
	case "23503":
		switch pgErr.ConstraintName {
		case "device_placement_device_fk":
			return huma.Error404NotFound("device not found")
		case "device_placement_floor_fk":
			return huma.Error422UnprocessableEntity(
				"floor not found",
				&huma.ErrorDetail{Location: "body.floorId", Message: "no such floor"},
			)
		default:
			return huma.Error422UnprocessableEntity(
				"room not found on this floor",
				&huma.ErrorDetail{Location: "body.roomId", Message: "no such room on the floor"},
			)
		}
	case "23514", "22023", "XX000":
		return huma.Error422UnprocessableEntity(
			"position is not a valid point",
			&huma.ErrorDetail{Location: "body.position", Message: "not a valid point"},
		)
	default:
		return nil
	}
}
