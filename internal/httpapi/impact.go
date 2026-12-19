package httpapi

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
)

type SpaceImpactInput struct {
	Kind string    `query:"kind" required:"true" enum:"location,building,floor,room"`
	ID   uuid.UUID `query:"id" required:"true"`
}

type SpaceImpactResponse struct {
	Locations int `json:"locations" doc:"Planned and active locations inside it"`
	Buildings int `json:"buildings" doc:"Planned and active buildings inside it"`
	Floors    int `json:"floors" doc:"Planned and active floors inside it"`
	Rooms     int `json:"rooms" doc:"Planned and active rooms inside it"`
	Devices   int `json:"devices" doc:"Planned and active devices placed inside it now"`
}

type SpaceImpactOutput struct {
	Body SpaceImpactResponse
}

// DecommissionDevices says what happens to the devices in a space that is
// decommissioned or archived: they move to a logical location, or they get
// the space's new status and keep their placement.
type DecommissionDevices struct {
	Action            string     `json:"action" enum:"move,decommission"`
	LogicalLocationID *uuid.UUID `json:"logicalLocationId,omitempty" doc:"Where the devices go; required with the move action"`
}

func RegisterImpact(api huma.API, q *gen.Queries) {
	huma.Register(api, huma.Operation{
		OperationID: "get-space-impact",
		Method:      http.MethodGet,
		Path:        "/api/impact",
		Summary:     "Returns what decommissioning a location, building, floor or room would affect",
		Description: "The spaces counted take the same status along with it. The devices counted need a decision " +
			"in the status change: move them to a logical location, or decommission them too.",
		Tags:     []string{"lifecycle"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *SpaceImpactInput) (*SpaceImpactOutput, error) {
		impact, err := q.GetSpaceImpact(ctx, gen.GetSpaceImpactParams{ID: in.ID, Kind: in.Kind})
		if err != nil {
			return nil, huma.Error500InternalServerError("impact preview failed")
		}

		return &SpaceImpactOutput{Body: SpaceImpactResponse{
			Locations: len(impact.LocationIds),
			Buildings: len(impact.BuildingIds),
			Floors:    len(impact.FloorIds),
			Rooms:     len(impact.RoomIds),
			Devices:   len(impact.DeviceIds),
		}}, nil
	})
}

// changeSpaceStatus runs update, the space's own status change, and when the
// new status takes the space out of service, carries it to everything inside:
// the spaces that are still planned or active get the same status, and the
// devices go where devices says. All of it is one transaction.
func changeSpaceStatus(
	ctx context.Context,
	q *gen.Queries,
	pool *pgxpool.Pool,
	kind string,
	id uuid.UUID,
	status apitypes.LifecycleStatus,
	devices *DecommissionDevices,
	update func(qtx *gen.Queries) error,
) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return huma.Error500InternalServerError(kind + " status update failed")
	}
	defer tx.Rollback(ctx)

	qtx := q.WithTx(tx)
	if err := update(qtx); err != nil {
		return err
	}

	if status == apitypes.LifecycleStatusDecommissioned || status == apitypes.LifecycleStatusArchived {
		impact, err := qtx.GetSpaceImpact(ctx, gen.GetSpaceImpactParams{ID: id, Kind: kind})
		if err != nil {
			return huma.Error500InternalServerError(kind + " status update failed")
		}

		newStatus := gen.LifecycleStatus(status)
		if err := errors.Join(
			qtx.SetLocationsStatus(ctx, gen.SetLocationsStatusParams{Ids: impact.LocationIds, Status: newStatus}),
			qtx.SetBuildingsStatus(ctx, gen.SetBuildingsStatusParams{Ids: impact.BuildingIds, Status: newStatus}),
			qtx.SetFloorsStatus(ctx, gen.SetFloorsStatusParams{Ids: impact.FloorIds, Status: newStatus}),
			qtx.SetRoomsStatus(ctx, gen.SetRoomsStatusParams{Ids: impact.RoomIds, Status: newStatus}),
		); err != nil {
			return huma.Error500InternalServerError(kind + " status update failed")
		}

		if len(impact.DeviceIds) > 0 {
			switch {
			case devices == nil:
				return huma.Error422UnprocessableEntity(
					"devices are placed inside; say whether to move them to a logical location or decommission them too",
					&huma.ErrorDetail{Location: "body.devices", Message: "required while devices are placed inside"},
				)
			case devices.Action == "decommission":
				if err := qtx.SetDevicesStatus(ctx, gen.SetDevicesStatusParams{Ids: impact.DeviceIds, Status: newStatus}); err != nil {
					return huma.Error500InternalServerError(kind + " status update failed")
				}
			default:
				if devices.LogicalLocationID == nil {
					return huma.Error422UnprocessableEntity(
						"say which logical location the devices move to",
						&huma.ErrorDetail{Location: "body.devices.logicalLocationId", Message: "required with the move action"},
					)
				}

				locationStatus, err := qtx.GetLogicalLocationStatus(ctx, *devices.LogicalLocationID)
				if err != nil && !errors.Is(err, pgx.ErrNoRows) {
					return huma.Error500InternalServerError(kind + " status update failed")
				}
				if err != nil || locationStatus != gen.LifecycleStatusActive {
					return huma.Error422UnprocessableEntity(
						"devices can only be moved to an active logical location",
						&huma.ErrorDetail{Location: "body.devices.logicalLocationId", Message: "no such active logical location"},
					)
				}

				if err := placeInLogicalLocation(ctx, qtx, impact.DeviceIds, *devices.LogicalLocationID); err != nil {
					return err
				}
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return huma.Error500InternalServerError(kind + " status update failed")
	}

	return nil
}
