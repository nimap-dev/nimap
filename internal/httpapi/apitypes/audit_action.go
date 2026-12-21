package apitypes

import "github.com/danielgtaylor/huma/v2"

type AuditAction string

const (
	AuditActionCreate AuditAction = "create"
	AuditActionUpdate AuditAction = "update"
	AuditActionDelete AuditAction = "delete"
)

var AuditActions = []AuditAction{
	AuditActionCreate,
	AuditActionUpdate,
	AuditActionDelete,
}

func (AuditAction) Schema(r huma.Registry) *huma.Schema {
	values := make([]any, len(AuditActions))
	for i, action := range AuditActions {
		values[i] = string(action)
	}

	return &huma.Schema{
		Type: huma.TypeString,
		Enum: values,
	}
}

// RecordKind is the table an audit entry is about, one per table the audit
// triggers watch.
type RecordKind string

var RecordKinds = []RecordKind{
	"locations",
	"buildings",
	"floors",
	"rooms",
	"room_types",
	"floor_plan_versions",
	"devices",
	"device_placements",
	"device_models",
	"device_types",
	"manufacturers",
	"tags",
	"device_tags",
	"device_model_tags",
	"manufacturer_tags",
	"vlans",
	"subnets",
	"subnet_reserved_ranges",
	"logical_locations",
	"assets",
	"asset_attachments",
}

func (RecordKind) Schema(r huma.Registry) *huma.Schema {
	values := make([]any, len(RecordKinds))
	for i, kind := range RecordKinds {
		values[i] = string(kind)
	}

	return &huma.Schema{
		Type: huma.TypeString,
		Enum: values,
	}
}
