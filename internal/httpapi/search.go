package httpapi

import (
	"context"
	"net/http"
	"net/netip"
	"strings"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
)

const minSearchQueryLength = 2

type SearchPlace struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type SearchResult struct {
	Kind         string                    `json:"kind" enum:"device,location,building,floor,room,deviceModel,manufacturer,vlan,subnet,tag"`
	ID           uuid.UUID                 `json:"id"`
	Title        string                    `json:"title" doc:"The record's name; a subnet's prefix"`
	Code         *string                   `json:"code,omitempty" doc:"A device's short code, a room's number or a VLAN's ID"`
	Detail       *string                   `json:"detail,omitempty" doc:"A short second line: a device's model, a building's location, a model's manufacturer or a subnet's name"`
	Status       *apitypes.LifecycleStatus `json:"status,omitempty" doc:"Absent for records without a lifecycle, such as manufacturers and tags"`
	Icon         *string                   `json:"icon,omitempty" doc:"The device or room type's icon"`
	Color        *string                   `json:"color,omitempty" doc:"The device type's or tag's color"`
	TagKind      *apitypes.TagKind         `json:"tagKind,omitempty" doc:"What a tag is for"`
	Building     *SearchPlace              `json:"building,omitempty" doc:"Where the record is: a device's current building, a floor's or room's building"`
	Floor        *SearchPlace              `json:"floor,omitempty"`
	Room         *SearchPlace              `json:"room,omitempty"`
	MatchedField string                    `json:"matchedField" enum:"name,code,ip,serialNumber,inventoryNumber,physicalLabel,hostname,model,manufacturer,address,number,partNumber,prefix,contains" doc:"Which field matched; contains means the subnet holds the searched address"`
	MatchedValue string                    `json:"matchedValue" doc:"That field's value"`
}

type SearchInput struct {
	Query  string                     `query:"q" maxLength:"200" doc:"Text to look for, regardless of case and diacritics. Shorter than two characters finds nothing."`
	Status []apitypes.LifecycleStatus `query:"status" doc:"Lifecycle statuses to include. Defaults to planned and active. Records without a lifecycle are always included."`
	Limit  int32                      `query:"limit" minimum:"1" maximum:"50" default:"10" doc:"The most results of each kind"`
}

type SearchOutput struct {
	Body []SearchResult
}

func RegisterSearch(api huma.API, q *gen.Queries) {
	huma.Register(api, huma.Operation{
		OperationID: "search",
		Method:      http.MethodGet,
		Path:        "/api/search",
		Summary:     "Finds records by name, code, address, serial or inventory number and the like",
		Description: "Searches devices, locations, buildings, floors, rooms, models, manufacturers, VLANs, subnets and tags. " +
			"Exact matches come first, then matches at the start of a field, then anywhere in it. " +
			"A full IP address also finds the most specific subnet that holds it.",
		Tags:     []string{"search"},
		Metadata: map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *SearchInput) (*SearchOutput, error) {
		query := strings.TrimSpace(in.Query)
		if utf8.RuneCountInString(query) < minSearchQueryLength {
			return &SearchOutput{Body: []SearchResult{}}, nil
		}

		params := gen.SearchParams{
			Query:    query,
			Statuses: apitypes.LifecycleStatusStrings(in.Status),
			PerKind:  in.Limit,
		}
		if address, err := netip.ParseAddr(query); err == nil {
			params.Address = &address
		}

		rows, err := q.Search(ctx, params)
		if err != nil {
			return nil, huma.Error500InternalServerError("search failed")
		}

		place := func(id *uuid.UUID, name *string) *SearchPlace {
			if id == nil || name == nil {
				return nil
			}

			return &SearchPlace{ID: *id, Name: *name}
		}

		result := make([]SearchResult, 0, len(rows))
		for _, row := range rows {
			item := SearchResult{
				Kind:         row.Kind,
				ID:           row.ID,
				Title:        row.Title,
				Code:         row.Code,
				Detail:       row.Detail,
				Icon:         row.Icon,
				Color:        row.Color,
				Building:     place(row.BuildingID, row.BuildingName),
				Floor:        place(row.FloorID, row.FloorName),
				Room:         place(row.RoomID, row.RoomName),
				MatchedField: row.Field,
				MatchedValue: row.Value,
			}
			if row.Status != nil {
				status := apitypes.LifecycleStatus(*row.Status)
				item.Status = &status
			}
			if row.TagKind != nil {
				kind := apitypes.TagKind(*row.TagKind)
				item.TagKind = &kind
			}

			result = append(result, item)
		}

		return &SearchOutput{Body: result}, nil
	})
}
