package httpapi

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
)

type VersionOutput struct {
	Body struct {
		Version string `json:"version" doc:"The release the server was built from, such as 0.1.0, or dev for a local build" example:"0.1.0"`
	}
}

func RegisterVersion(api huma.API, version string) {
	huma.Register(api, huma.Operation{
		OperationID: "get-version",
		Method:      http.MethodGet,
		Path:        "/api/version",
		Summary:     "Return the version of the server",
		Tags:        []string{"version"},
		Metadata:    map[string]any{requireAuthMetaKey: true},
	}, func(context.Context, *struct{}) (*VersionOutput, error) {
		out := &VersionOutput{}
		out.Body.Version = version
		return out, nil
	})
}
