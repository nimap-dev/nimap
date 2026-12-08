package httpapi

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"slices"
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

type LocationRef struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type SubnetRef struct {
	ID     uuid.UUID `json:"id"`
	Prefix string    `json:"prefix"`
	Name   *string   `json:"name,omitempty"`
}

type AddressRange struct {
	First string `json:"first" doc:"The first address, included"`
	Last  string `json:"last" doc:"The last address, included"`
}

type ReservedRange struct {
	First       string  `json:"first" doc:"The first address, included"`
	Last        string  `json:"last" doc:"The last address, included; the same as first for one address"`
	Description *string `json:"description,omitempty" maxLength:"500"`
}

type SubnetResponse struct {
	ID             uuid.UUID                `json:"id"`
	Prefix         string                   `json:"prefix" doc:"The network in CIDR notation, such as 10.20.0.0/24"`
	Name           *string                  `json:"name,omitempty"`
	Purpose        *string                  `json:"purpose,omitempty"`
	Description    *string                  `json:"description,omitempty"`
	VLAN           *VLANRef                 `json:"vlan,omitempty"`
	Location       *LocationRef             `json:"location,omitempty"`
	Building       *BuildingRef             `json:"building,omitempty"`
	Gateway        *string                  `json:"gateway,omitempty"`
	DHCPRange      *AddressRange            `json:"dhcpRange,omitempty"`
	ReservedRanges []ReservedRange          `json:"reservedRanges"`
	ParentID       *uuid.UUID               `json:"parentId,omitempty" doc:"The smallest subnet that contains this one, worked out from the prefixes"`
	Usage          SubnetUsage              `json:"usage"`
	Status         apitypes.LifecycleStatus `json:"status"`
	CreatedAt      time.Time                `json:"createdAt"`
	UpdatedAt      time.Time                `json:"updatedAt"`
}

type SubnetDeviceRef struct {
	ID     uuid.UUID                `json:"id"`
	Code   string                   `json:"code"`
	Name   string                   `json:"name"`
	Status apitypes.LifecycleStatus `json:"status"`
}

type SubnetAddress struct {
	First       string           `json:"first"`
	Last        string           `json:"last"`
	Size        float64          `json:"size" doc:"How many addresses the entry spans"`
	Kind        string           `json:"kind" enum:"device,gateway,reserved,dhcp,subnet,free"`
	Device      *SubnetDeviceRef `json:"device,omitempty"`
	Subnet      *SubnetRef       `json:"subnet,omitempty" doc:"The smaller subnet that holds these addresses"`
	Description *string          `json:"description,omitempty"`
}

type UnassignedDevice struct {
	Device       SubnetDeviceRef `json:"device"`
	ManagementIP string          `json:"managementIp"`
}

type subnetFields struct {
	Prefix         string
	Name           *string
	Purpose        *string
	Description    *string
	VLANID         *uuid.UUID
	LocationID     *uuid.UUID
	BuildingID     *uuid.UUID
	Gateway        *string
	DHCPRange      *AddressRange
	ReservedRanges []ReservedRange
}

type CreateSubnetRequest struct {
	Prefix         string                   `json:"prefix" minLength:"1" maxLength:"50" doc:"The network in CIDR notation; host bits are cleared, so 10.20.0.5/24 is saved as 10.20.0.0/24"`
	Name           *string                  `json:"name,omitempty" maxLength:"200"`
	Purpose        *string                  `json:"purpose,omitempty" maxLength:"200"`
	Description    *string                  `json:"description,omitempty"`
	VLANID         *uuid.UUID               `json:"vlanId,omitempty"`
	LocationID     *uuid.UUID               `json:"locationId,omitempty" doc:"Where the subnet is used; at most one of locationId and buildingId"`
	BuildingID     *uuid.UUID               `json:"buildingId,omitempty"`
	Gateway        *string                  `json:"gateway,omitempty" doc:"One address inside the subnet"`
	DHCPRange      *AddressRange            `json:"dhcpRange,omitempty"`
	ReservedRanges []ReservedRange          `json:"reservedRanges,omitempty" doc:"Ranges kept free for a purpose; they must not overlap each other"`
	Status         apitypes.LifecycleStatus `json:"status"`
}

func (r *CreateSubnetRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type UpdateSubnetRequest struct {
	Prefix         string          `json:"prefix" minLength:"1" maxLength:"50" doc:"The network in CIDR notation; host bits are cleared, so 10.20.0.5/24 is saved as 10.20.0.0/24"`
	Name           *string         `json:"name,omitempty" maxLength:"200"`
	Purpose        *string         `json:"purpose,omitempty" maxLength:"200"`
	Description    *string         `json:"description,omitempty"`
	VLANID         *uuid.UUID      `json:"vlanId,omitempty"`
	LocationID     *uuid.UUID      `json:"locationId,omitempty" doc:"Where the subnet is used; at most one of locationId and buildingId"`
	BuildingID     *uuid.UUID      `json:"buildingId,omitempty"`
	Gateway        *string         `json:"gateway,omitempty" doc:"One address inside the subnet"`
	DHCPRange      *AddressRange   `json:"dhcpRange,omitempty"`
	ReservedRanges []ReservedRange `json:"reservedRanges,omitempty" doc:"The subnet's reserved ranges, replacing the ones it has"`
}

func (r *UpdateSubnetRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type UpdateSubnetStatusRequest struct {
	Status apitypes.LifecycleStatus `json:"status"`
}

type ListSubnetsInput struct {
	Status []apitypes.LifecycleStatus `query:"status" doc:"Lifecycle statuses to include. Defaults to planned and active."`
	VLANID uuid.UUID                  `query:"vlanId" doc:"Only return subnets on this VLAN."`
}

type SubnetIDInput struct {
	ID uuid.UUID `path:"id"`
}

type CreateSubnetInput struct {
	Body CreateSubnetRequest
}

type UpdateSubnetInput struct {
	ID   uuid.UUID `path:"id"`
	Body UpdateSubnetRequest
}

type UpdateSubnetStatusInput struct {
	ID   uuid.UUID `path:"id"`
	Body UpdateSubnetStatusRequest
}

type SubnetOutput struct {
	Body SubnetResponse
}

type ListSubnetsOutput struct {
	Body []SubnetResponse
}

type ListSubnetAddressesOutput struct {
	Body []SubnetAddress
}

type ListUnassignedDevicesOutput struct {
	Body []UnassignedDevice
}

// subnetData holds every subnet, reserved range and addressed device. The
// hierarchy and the usage depend on all of them, and nimap is not meant for
// numbers of subnets where reading them all would matter.
type subnetData struct {
	subnets  []gen.ListSubnetsRow
	reserved map[uuid.UUID][]gen.SubnetReservedRange
	devices  []gen.ListAddressedDevicesRow
}

func loadSubnetData(ctx context.Context, q *gen.Queries) (subnetData, error) {
	subnets, err := q.ListSubnets(ctx)
	if err != nil {
		return subnetData{}, err
	}

	ranges, err := q.ListSubnetReservedRanges(ctx, nil)
	if err != nil {
		return subnetData{}, err
	}

	devices, err := q.ListAddressedDevices(ctx)
	if err != nil {
		return subnetData{}, err
	}

	reserved := make(map[uuid.UUID][]gen.SubnetReservedRange)
	for _, r := range ranges {
		reserved[r.SubnetID] = append(reserved[r.SubnetID], r)
	}

	return subnetData{subnets: subnets, reserved: reserved, devices: devices}, nil
}

func (d subnetData) find(id uuid.UUID) (gen.ListSubnetsRow, bool) {
	for _, row := range d.subnets {
		if row.Subnet.ID == id {
			return row, true
		}
	}

	return gen.ListSubnetsRow{}, false
}

// layout lays out a subnet's addresses, with the entries each span came from.
func (d subnetData) layout(row gen.ListSubnetsRow) ([]SubnetAddress, SubnetUsage) {
	s := row.Subnet

	var spans []addressSpan
	var entries []SubnetAddress

	add := func(first, last netip.Addr, kind addressKind, entry SubnetAddress) {
		spans = append(spans, addressSpan{first: first, last: last, kind: kind})
		entry.First, entry.Last, entry.Kind = first.String(), last.String(), string(kind)
		entry.Size = spanSize(first, last)
		entries = append(entries, entry)
	}

	var children []netip.Prefix
	for _, child := range d.subnets {
		if child.ParentID == nil || *child.ParentID != s.ID {
			continue
		}

		children = append(children, child.Subnet.Prefix)
		first, last := prefixBounds(child.Subnet.Prefix)
		add(first, last, addressKindSubnet, SubnetAddress{Subnet: &SubnetRef{
			ID:     child.Subnet.ID,
			Prefix: child.Subnet.Prefix.String(),
			Name:   child.Subnet.Name,
		}})
	}

	for _, device := range d.devices {
		addr := device.ManagementIp.Addr()
		if !s.Prefix.Contains(addr) || slices.ContainsFunc(children, func(p netip.Prefix) bool { return p.Contains(addr) }) {
			continue
		}

		add(addr, addr, addressKindDevice, SubnetAddress{Device: &SubnetDeviceRef{
			ID:     device.ID,
			Code:   device.Code,
			Name:   device.Name,
			Status: apitypes.LifecycleStatus(device.Status),
		}})
	}

	if s.Gateway != nil {
		add(*s.Gateway, *s.Gateway, addressKindGateway, SubnetAddress{})
	}

	for _, r := range d.reserved[s.ID] {
		add(r.FirstAddress.Addr(), r.LastAddress.Addr(), addressKindReserved, SubnetAddress{Description: r.Description})
	}

	if s.DhcpFirst != nil && s.DhcpLast != nil {
		add(*s.DhcpFirst, *s.DhcpLast, addressKindDHCP, SubnetAddress{})
	}

	layout, usage := layoutSubnet(s.Prefix, spans)
	for _, span := range layout {
		if span.kind == addressKindFree {
			entries = append(entries, SubnetAddress{
				First: span.first.String(),
				Last:  span.last.String(),
				Size:  spanSize(span.first, span.last),
				Kind:  string(addressKindFree),
			})
		}
	}

	order := func(entry SubnetAddress) netip.Addr {
		addr, _ := netip.ParseAddr(entry.First)
		return addr
	}
	slices.SortStableFunc(entries, func(a, b SubnetAddress) int { return order(a).Compare(order(b)) })

	return entries, usage
}

func (d subnetData) response(row gen.ListSubnetsRow) SubnetResponse {
	s := row.Subnet
	_, usage := d.layout(row)

	body := SubnetResponse{
		ID:             s.ID,
		Prefix:         s.Prefix.String(),
		Name:           s.Name,
		Purpose:        s.Purpose,
		Description:    s.Description,
		ReservedRanges: []ReservedRange{},
		ParentID:       row.ParentID,
		Usage:          usage,
		Status:         apitypes.LifecycleStatus(s.Status),
		CreatedAt:      s.CreatedAt,
		UpdatedAt:      s.UpdatedAt,
	}

	if s.VlanID != nil && row.VlanNumber != nil {
		body.VLAN = &VLANRef{
			ID:     *s.VlanID,
			Number: *row.VlanNumber,
			Name:   *row.VlanName,
			Status: apitypes.LifecycleStatus(row.VlanStatus.LifecycleStatus),
		}
	}

	if s.LocationID != nil && row.LocationName != nil {
		body.Location = &LocationRef{ID: *s.LocationID, Name: *row.LocationName}
	}

	if s.BuildingID != nil && row.BuildingName != nil {
		body.Building = &BuildingRef{ID: *s.BuildingID, Name: *row.BuildingName}
	}

	if s.Gateway != nil {
		gateway := s.Gateway.String()
		body.Gateway = &gateway
	}

	if s.DhcpFirst != nil && s.DhcpLast != nil {
		body.DHCPRange = &AddressRange{First: s.DhcpFirst.String(), Last: s.DhcpLast.String()}
	}

	for _, r := range d.reserved[s.ID] {
		body.ReservedRanges = append(body.ReservedRanges, ReservedRange{
			First:       r.FirstAddress.Addr().String(),
			Last:        r.LastAddress.Addr().String(),
			Description: r.Description,
		})
	}

	return body
}

func getSubnetResponse(ctx context.Context, q *gen.Queries, id uuid.UUID) (SubnetResponse, error) {
	data, err := loadSubnetData(ctx, q)
	if err != nil {
		return SubnetResponse{}, err
	}

	row, ok := data.find(id)
	if !ok {
		return SubnetResponse{}, pgx.ErrNoRows
	}

	return data.response(row), nil
}

type parsedSubnet struct {
	prefix    netip.Prefix
	gateway   *netip.Addr
	dhcpFirst *netip.Addr
	dhcpLast  *netip.Addr
	reserved  []gen.InsertSubnetReservedRangeParams
}

func unprocessable(location, message, value string) error {
	return huma.Error422UnprocessableEntity(message, &huma.ErrorDetail{
		Location: location,
		Message:  message,
		Value:    value,
	})
}

// parseSubnetFields checks the addresses against the prefix and each other,
// which the database can only partly do and cannot word well.
func parseSubnetFields(f subnetFields) (parsedSubnet, error) {
	var parsed parsedSubnet

	prefix, err := netip.ParsePrefix(strings.TrimSpace(f.Prefix))
	if err != nil || prefix.Addr().Zone() != "" || prefix.Addr().Is4In6() {
		return parsed, unprocessable("body.prefix", "not a network in CIDR notation, such as 10.20.0.0/24", f.Prefix)
	}
	parsed.prefix = prefix.Masked()

	if f.LocationID != nil && f.BuildingID != nil {
		return parsed, unprocessable("body.buildingId", "give at most one of locationId and buildingId", f.BuildingID.String())
	}

	usableFirst, usableLast := usableRange(parsed.prefix)
	inside := func(location, value string) (netip.Addr, error) {
		addr, err := netip.ParseAddr(strings.TrimSpace(value))
		if err != nil || addr.Zone() != "" {
			return addr, unprocessable(location, "not a single IPv4 or IPv6 address", value)
		}

		addr = addr.Unmap()
		if addr.Less(usableFirst) || usableLast.Less(addr) {
			return addr, unprocessable(location, fmt.Sprintf("not a usable address in %s", parsed.prefix), value)
		}

		return addr, nil
	}

	if f.Gateway != nil {
		gateway, err := inside("body.gateway", *f.Gateway)
		if err != nil {
			return parsed, err
		}
		parsed.gateway = &gateway
	}

	if f.DHCPRange != nil {
		first, err := inside("body.dhcpRange.first", f.DHCPRange.First)
		if err != nil {
			return parsed, err
		}

		last, err := inside("body.dhcpRange.last", f.DHCPRange.Last)
		if err != nil {
			return parsed, err
		}

		if last.Less(first) {
			return parsed, unprocessable("body.dhcpRange.last", "the last address comes before the first", f.DHCPRange.Last)
		}

		parsed.dhcpFirst, parsed.dhcpLast = &first, &last
	}

	for i, r := range f.ReservedRanges {
		location := fmt.Sprintf("body.reservedRanges[%d]", i)

		first, err := inside(location+".first", r.First)
		if err != nil {
			return parsed, err
		}

		last, err := inside(location+".last", r.Last)
		if err != nil {
			return parsed, err
		}

		if last.Less(first) {
			return parsed, unprocessable(location+".last", "the last address comes before the first", r.Last)
		}

		for j, other := range parsed.reserved {
			if !last.Less(other.FirstAddress.Addr()) && !other.LastAddress.Addr().Less(first) {
				return parsed, unprocessable(location+".first", fmt.Sprintf("overlaps reserved range %d", j+1), r.First)
			}
		}

		var description *string
		if r.Description != nil {
			if trimmed := strings.TrimSpace(*r.Description); trimmed != "" {
				description = &trimmed
			}
		}

		parsed.reserved = append(parsed.reserved, gen.InsertSubnetReservedRangeParams{
			FirstAddress: netip.PrefixFrom(first, first.BitLen()),
			LastAddress:  netip.PrefixFrom(last, last.BitLen()),
			Description:  description,
		})
	}

	return parsed, nil
}

// subnetCheckError turns a constraint on `subnets` that the caller violated
// into a readable 4xx, and returns nil for anything else.
func subnetCheckError(ctx context.Context, q *gen.Queries, err error, prefix netip.Prefix) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return nil
	}

	switch pgErr.Code {
	case "23505":
		existing, lookupErr := q.GetSubnetByPrefix(ctx, prefix)
		detail := &huma.ErrorDetail{Location: "body.prefix", Message: "already exists"}
		if lookupErr == nil {
			detail.Value = existing.String()
		}

		return huma.Error409Conflict(fmt.Sprintf("subnet %s already exists", prefix), detail)
	case "23503":
		switch pgErr.ConstraintName {
		case "subnet_vlan_fk":
			return unprocessable("body.vlanId", "no such vlan", "")
		case "subnet_location_fk":
			return unprocessable("body.locationId", "no such location", "")
		case "subnet_building_fk":
			return unprocessable("body.buildingId", "no such building", "")
		default:
			return nil
		}
	case "23514":
		return huma.Error422UnprocessableEntity("subnet is not valid")
	default:
		return nil
	}
}

// writeSubnet saves a subnet and replaces its reserved ranges in one
// transaction, and answers with the saved subnet.
func writeSubnet(
	ctx context.Context,
	q *gen.Queries,
	pool *pgxpool.Pool,
	fields subnetFields,
	save func(qtx *gen.Queries, parsed parsedSubnet) (uuid.UUID, error),
	failure string,
) (SubnetResponse, error) {
	parsed, err := parseSubnetFields(fields)
	if err != nil {
		return SubnetResponse{}, err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return SubnetResponse{}, huma.Error500InternalServerError(failure)
	}
	defer tx.Rollback(ctx)

	qtx := q.WithTx(tx)

	id, err := save(qtx, parsed)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return SubnetResponse{}, huma.Error404NotFound("subnet not found")
		}

		if invalid := subnetCheckError(ctx, q, err, parsed.prefix); invalid != nil {
			return SubnetResponse{}, invalid
		}

		return SubnetResponse{}, huma.Error500InternalServerError(failure)
	}

	if err := qtx.DeleteSubnetReservedRanges(ctx, id); err != nil {
		return SubnetResponse{}, huma.Error500InternalServerError(failure)
	}

	for _, r := range parsed.reserved {
		r.SubnetID = id
		if err := qtx.InsertSubnetReservedRange(ctx, r); err != nil {
			return SubnetResponse{}, huma.Error500InternalServerError(failure)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return SubnetResponse{}, huma.Error500InternalServerError(failure)
	}

	body, err := getSubnetResponse(ctx, q, id)
	if err != nil {
		return SubnetResponse{}, huma.Error500InternalServerError(failure)
	}

	return body, nil
}

func RegisterSubnets(api huma.API, q *gen.Queries, pool *pgxpool.Pool) {
	huma.Register(api, huma.Operation{
		OperationID: "list-subnets",
		Method:      http.MethodGet,
		Path:        "/api/subnets",
		Summary:     "Returns all subnets with their usage, IPv4 before IPv6 and in address order",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *ListSubnetsInput) (*ListSubnetsOutput, error) {
		data, err := loadSubnetData(ctx, q)
		if err != nil {
			return nil, huma.Error500InternalServerError("subnet list failed")
		}

		statuses := apitypes.LifecycleStatusStrings(in.Status)

		result := make([]SubnetResponse, 0, len(data.subnets))
		for _, row := range data.subnets {
			if !slices.Contains(statuses, string(row.Subnet.Status)) {
				continue
			}
			if in.VLANID != uuid.Nil && (row.Subnet.VlanID == nil || *row.Subnet.VlanID != in.VLANID) {
				continue
			}

			result = append(result, data.response(row))
		}

		return &ListSubnetsOutput{Body: result}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-unassigned-devices",
		Method:      http.MethodGet,
		Path:        "/api/subnets/unassigned-devices",
		Summary:     "Returns planned and active devices whose management IP is in no subnet",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, _ *struct{}) (*ListUnassignedDevicesOutput, error) {
		data, err := loadSubnetData(ctx, q)
		if err != nil {
			return nil, huma.Error500InternalServerError("unassigned device list failed")
		}

		result := []UnassignedDevice{}
		for _, device := range data.devices {
			addr := device.ManagementIp.Addr()
			if slices.ContainsFunc(data.subnets, func(row gen.ListSubnetsRow) bool { return row.Subnet.Prefix.Contains(addr) }) {
				continue
			}

			result = append(result, UnassignedDevice{
				Device: SubnetDeviceRef{
					ID:     device.ID,
					Code:   device.Code,
					Name:   device.Name,
					Status: apitypes.LifecycleStatus(device.Status),
				},
				ManagementIP: addr.String(),
			})
		}

		return &ListUnassignedDevicesOutput{Body: result}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-subnet",
		Method:      http.MethodGet,
		Path:        "/api/subnets/{id}",
		Summary:     "Returns the subnet with the provided id",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *SubnetIDInput) (*SubnetOutput, error) {
		body, err := getSubnetResponse(ctx, q, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("subnet not found")
			}

			return nil, huma.Error500InternalServerError("subnet get failed")
		}

		return &SubnetOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-subnet-addresses",
		Method:      http.MethodGet,
		Path:        "/api/subnets/{id}/addresses",
		Summary:     "Lays out the subnet's addresses in order",
		Description: "Lists planned and active devices whose management IP falls in the subnet and not in a smaller one, the gateway, reserved ranges, the DHCP range, smaller subnets inside it and the free ranges between them. Entries can overlap, such as a device inside the DHCP range; free ranges never do.",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *SubnetIDInput) (*ListSubnetAddressesOutput, error) {
		data, err := loadSubnetData(ctx, q)
		if err != nil {
			return nil, huma.Error500InternalServerError("subnet address list failed")
		}

		row, ok := data.find(in.ID)
		if !ok {
			return nil, huma.Error404NotFound("subnet not found")
		}

		entries, _ := data.layout(row)

		return &ListSubnetAddressesOutput{Body: entries}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "create-subnet",
		Method:        http.MethodPost,
		Path:          "/api/subnets",
		Summary:       "Creates a subnet",
		Description:   "Refused when the same network is already there; a subnet may sit inside a larger one.",
		Tags:          []string{"subnets"},
		DefaultStatus: http.StatusCreated,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *CreateSubnetInput) (*SubnetOutput, error) {
		b := in.Body
		body, err := writeSubnet(ctx, q, pool, subnetFields{
			Prefix:         b.Prefix,
			Name:           b.Name,
			Purpose:        b.Purpose,
			Description:    b.Description,
			VLANID:         b.VLANID,
			LocationID:     b.LocationID,
			BuildingID:     b.BuildingID,
			Gateway:        b.Gateway,
			DHCPRange:      b.DHCPRange,
			ReservedRanges: b.ReservedRanges,
		}, func(qtx *gen.Queries, parsed parsedSubnet) (uuid.UUID, error) {
			return qtx.CreateSubnet(ctx, gen.CreateSubnetParams{
				Prefix:      parsed.prefix,
				Name:        b.Name,
				Purpose:     b.Purpose,
				Description: b.Description,
				VlanID:      b.VLANID,
				LocationID:  b.LocationID,
				BuildingID:  b.BuildingID,
				Gateway:     parsed.gateway,
				DhcpFirst:   parsed.dhcpFirst,
				DhcpLast:    parsed.dhcpLast,
				Status:      gen.LifecycleStatus(b.Status),
			})
		}, "subnet creation failed")
		if err != nil {
			return nil, err
		}

		return &SubnetOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-subnet",
		Method:      http.MethodPut,
		Path:        "/api/subnets/{id}",
		Summary:     "Updates the subnet with the provided id",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateSubnetInput) (*SubnetOutput, error) {
		b := in.Body
		body, err := writeSubnet(ctx, q, pool, subnetFields{
			Prefix:         b.Prefix,
			Name:           b.Name,
			Purpose:        b.Purpose,
			Description:    b.Description,
			VLANID:         b.VLANID,
			LocationID:     b.LocationID,
			BuildingID:     b.BuildingID,
			Gateway:        b.Gateway,
			DHCPRange:      b.DHCPRange,
			ReservedRanges: b.ReservedRanges,
		}, func(qtx *gen.Queries, parsed parsedSubnet) (uuid.UUID, error) {
			return qtx.UpdateSubnet(ctx, gen.UpdateSubnetParams{
				ID:          in.ID,
				Prefix:      parsed.prefix,
				Name:        b.Name,
				Purpose:     b.Purpose,
				Description: b.Description,
				VlanID:      b.VLANID,
				LocationID:  b.LocationID,
				BuildingID:  b.BuildingID,
				Gateway:     parsed.gateway,
				DhcpFirst:   parsed.dhcpFirst,
				DhcpLast:    parsed.dhcpLast,
			})
		}, "subnet update failed")
		if err != nil {
			return nil, err
		}

		return &SubnetOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-subnet-status",
		Method:      http.MethodPatch,
		Path:        "/api/subnets/{id}/status",
		Summary:     "Updates the status of the subnet with the provided id",
		Tags:        []string{"subnets"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateSubnetStatusInput) (*SubnetOutput, error) {
		id, err := q.UpdateSubnetStatus(ctx, gen.UpdateSubnetStatusParams{
			ID:     in.ID,
			Status: gen.LifecycleStatus(in.Body.Status),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("subnet not found")
			}

			return nil, huma.Error500InternalServerError("subnet status update failed")
		}

		body, err := getSubnetResponse(ctx, q, id)
		if err != nil {
			return nil, huma.Error500InternalServerError("subnet status update failed")
		}

		return &SubnetOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "delete-subnet",
		Method:        http.MethodDelete,
		Path:          "/api/subnets/{id}",
		Summary:       "Deletes the subnet with the provided id",
		Description:   "Its reserved ranges go with it. Smaller subnets and device addresses inside it then belong to the next larger subnet.",
		Tags:          []string{"subnets"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *SubnetIDInput) (*struct{}, error) {
		affected, err := q.DeleteSubnet(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("subnet deletion failed")
		}

		if affected == 0 {
			return nil, huma.Error404NotFound("subnet not found")
		}

		return nil, nil
	})
}
