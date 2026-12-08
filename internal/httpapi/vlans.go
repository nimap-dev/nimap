package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
	"github.com/nimap-dev/nimap/internal/text"
)

type VLANResponse struct {
	ID          uuid.UUID                `json:"id"`
	Number      int16                    `json:"number" doc:"The VLAN ID, 1–4094"`
	Name        string                   `json:"name"`
	Description *string                  `json:"description,omitempty"`
	Status      apitypes.LifecycleStatus `json:"status"`
	SubnetCount int64                    `json:"subnetCount" doc:"How many subnets are on the VLAN"`
	CreatedAt   time.Time                `json:"createdAt"`
	UpdatedAt   time.Time                `json:"updatedAt"`
}

type VLANRef struct {
	ID     uuid.UUID                `json:"id"`
	Number int16                    `json:"number"`
	Name   string                   `json:"name"`
	Status apitypes.LifecycleStatus `json:"status"`
}

type CreateVLANRequest struct {
	Number      int16                    `json:"number" minimum:"1" maximum:"4094" doc:"The VLAN ID, unique in the instance"`
	Name        string                   `json:"name" minLength:"1" maxLength:"200"`
	Description *string                  `json:"description,omitempty"`
	Status      apitypes.LifecycleStatus `json:"status"`
}

func (r *CreateVLANRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type UpdateVLANRequest struct {
	Number      int16   `json:"number" minimum:"1" maximum:"4094" doc:"The VLAN ID, unique in the instance"`
	Name        string  `json:"name" minLength:"1" maxLength:"200"`
	Description *string `json:"description,omitempty"`
}

func (r *UpdateVLANRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type UpdateVLANStatusRequest struct {
	Status apitypes.LifecycleStatus `json:"status"`
}

type ListVLANsInput struct {
	Status []apitypes.LifecycleStatus `query:"status" doc:"Lifecycle statuses to include. Defaults to planned and active."`
}

type GetVLANInput struct {
	ID uuid.UUID `path:"id"`
}

type CreateVLANInput struct {
	Body CreateVLANRequest
}

type UpdateVLANInput struct {
	ID   uuid.UUID `path:"id"`
	Body UpdateVLANRequest
}

type UpdateVLANStatusInput struct {
	ID   uuid.UUID `path:"id"`
	Body UpdateVLANStatusRequest
}

type DeleteVLANInput struct {
	ID uuid.UUID `path:"id"`
}

type VLANOutput struct {
	Body VLANResponse
}

type ListVLANsOutput struct {
	Body []VLANResponse
}

func RegisterVLANs(api huma.API, q *gen.Queries) {
	huma.Register(api, huma.Operation{
		OperationID: "get-vlan",
		Method:      http.MethodGet,
		Path:        "/api/vlans/{id}",
		Summary:     "Returns the VLAN with the provided id",
		Tags:        []string{"vlans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *GetVLANInput) (*VLANOutput, error) {
		body, err := getVLANResponse(ctx, q, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("vlan not found")
			}

			return nil, huma.Error500InternalServerError("vlan get failed")
		}

		return &VLANOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-vlans",
		Method:      http.MethodGet,
		Path:        "/api/vlans",
		Summary:     "Returns all VLANs, ordered by VLAN ID",
		Tags:        []string{"vlans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *ListVLANsInput) (*ListVLANsOutput, error) {
		rows, err := q.ListVLANs(ctx, apitypes.LifecycleStatusStrings(in.Status))
		if err != nil {
			return nil, huma.Error500InternalServerError("vlan list failed")
		}

		result := make([]VLANResponse, 0, len(rows))
		for _, row := range rows {
			result = append(result, vlanResponse(row.Vlan, row.SubnetCount))
		}

		return &ListVLANsOutput{Body: result}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-vlan",
		Method:        http.MethodPost,
		Path:          "/api/vlans",
		Summary:       "Creates a VLAN",
		Tags:          []string{"vlans"},
		DefaultStatus: http.StatusCreated,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *CreateVLANInput) (*VLANOutput, error) {
		id, err := q.CreateVLAN(ctx, gen.CreateVLANParams{
			Number:      in.Body.Number,
			Name:        in.Body.Name,
			Description: in.Body.Description,
			Status:      gen.LifecycleStatus(in.Body.Status),
		})
		if err != nil {
			if invalid := vlanCheckError(err, in.Body.Number); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("vlan creation failed")
		}

		body, err := getVLANResponse(ctx, q, id)
		if err != nil {
			return nil, huma.Error500InternalServerError("vlan creation failed")
		}

		return &VLANOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-vlan",
		Method:      http.MethodPut,
		Path:        "/api/vlans/{id}",
		Summary:     "Updates the VLAN with the provided id",
		Tags:        []string{"vlans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateVLANInput) (*VLANOutput, error) {
		id, err := q.UpdateVLAN(ctx, gen.UpdateVLANParams{
			ID:          in.ID,
			Number:      in.Body.Number,
			Name:        in.Body.Name,
			Description: in.Body.Description,
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("vlan not found")
			}

			if invalid := vlanCheckError(err, in.Body.Number); invalid != nil {
				return nil, invalid
			}

			return nil, huma.Error500InternalServerError("vlan update failed")
		}

		body, err := getVLANResponse(ctx, q, id)
		if err != nil {
			return nil, huma.Error500InternalServerError("vlan update failed")
		}

		return &VLANOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-vlan-status",
		Method:      http.MethodPatch,
		Path:        "/api/vlans/{id}/status",
		Summary:     "Updates the status of the VLAN with the provided id",
		Tags:        []string{"vlans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateVLANStatusInput) (*VLANOutput, error) {
		id, err := q.UpdateVLANStatus(ctx, gen.UpdateVLANStatusParams{
			ID:     in.ID,
			Status: gen.LifecycleStatus(in.Body.Status),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("vlan not found")
			}

			return nil, huma.Error500InternalServerError("vlan status update failed")
		}

		body, err := getVLANResponse(ctx, q, id)
		if err != nil {
			return nil, huma.Error500InternalServerError("vlan status update failed")
		}

		return &VLANOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "delete-vlan",
		Method:        http.MethodDelete,
		Path:          "/api/vlans/{id}",
		Summary:       "Deletes the VLAN with the provided id",
		Description:   "Refused while any subnet is on the VLAN.",
		Tags:          []string{"vlans"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *DeleteVLANInput) (*struct{}, error) {
		affected, err := q.DeleteVLAN(ctx, in.ID)
		if err != nil {
			if !isStillReferenced(err) {
				return nil, huma.Error500InternalServerError("vlan deletion failed")
			}

			subnets, err := q.CountSubnetsWithVLAN(ctx, &in.ID)
			if err != nil {
				return nil, huma.Error500InternalServerError("vlan deletion failed")
			}

			return nil, huma.Error409Conflict(fmt.Sprintf(
				"vlan still has %s and cannot be deleted",
				text.Plural(subnets, "subnet", "subnets"),
			))
		}

		if affected == 0 {
			return nil, huma.Error404NotFound("vlan not found")
		}

		return nil, nil
	})
}

func vlanCheckError(err error, number int16) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return nil
	}

	switch pgErr.Code {
	case "23505":
		return huma.Error409Conflict(fmt.Sprintf("vlan %d already exists", number))
	case "23514":
		switch pgErr.ConstraintName {
		case "vlan_number_range":
			return huma.Error422UnprocessableEntity("vlan id must be between 1 and 4094")
		case "vlan_name_not_blank":
			return huma.Error422UnprocessableEntity("name cannot be blank")
		default:
			return huma.Error422UnprocessableEntity("vlan is not valid")
		}
	default:
		return nil
	}
}

func getVLANResponse(ctx context.Context, q *gen.Queries, id uuid.UUID) (VLANResponse, error) {
	row, err := q.GetVLAN(ctx, id)
	if err != nil {
		return VLANResponse{}, err
	}

	return vlanResponse(row.Vlan, row.SubnetCount), nil
}

func vlanResponse(vlan gen.Vlan, subnetCount int64) VLANResponse {
	return VLANResponse{
		ID:          vlan.ID,
		Number:      vlan.Number,
		Name:        vlan.Name,
		Description: vlan.Description,
		Status:      apitypes.LifecycleStatus(vlan.Status),
		SubnetCount: subnetCount,
		CreatedAt:   vlan.CreatedAt,
		UpdatedAt:   vlan.UpdatedAt,
	}
}
