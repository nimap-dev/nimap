package apitypes

import "github.com/danielgtaylor/huma/v2"

type SecurityEventKind string

var SecurityEventKinds = []SecurityEventKind{
	"login",
	"login_failed",
	"logout",
	"user_created",
	"user_updated",
	"user_deleted",
	"role_changed",
	"password_changed",
	"password_reset",
	"identity_linked",
	"identity_unlinked",
	"api_key_created",
	"api_key_revoked",
	"api_key_rejected",
}

func (SecurityEventKind) Schema(r huma.Registry) *huma.Schema {
	values := make([]any, len(SecurityEventKinds))
	for i, kind := range SecurityEventKinds {
		values[i] = string(kind)
	}

	return &huma.Schema{
		Type: huma.TypeString,
		Enum: values,
	}
}
