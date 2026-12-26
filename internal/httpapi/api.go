package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"reflect"
	"strings"

	"github.com/alexedwards/scs/v2"
	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/media"
	"github.com/nimap-dev/nimap/internal/text"
)

// NewAPI creates the huma API on router and registers every operation.
//
// exposeDocs serves the OpenAPI document, the API reference and the JSON
// schemas the responses link to; without it none of them is reachable.
//
// pool, sessions and oidc may be nil when the API is built only to emit the OpenAPI
// document (see the `openapi` command): handlers are registered but never
// invoked during specification generation.
func NewAPI(router *http.ServeMux, version string, exposeDocs bool, pool *pgxpool.Pool, sessions *scs.SessionManager, store *media.Store, oidc *auth.OIDCProvider, baseURL, inventoryPrefix string) huma.API {
	huma.DefaultArrayNullable = false

	q := gen.New(pool)

	config := huma.DefaultConfig("nimap API", version)
	config.OpenAPIPath = "/api/openapi"
	config.DocsPath = "/api/docs"
	config.SchemasPath = "/api/schemas"
	if !exposeDocs {
		config.OpenAPIPath = ""
		config.DocsPath = ""
		config.SchemasPath = ""
		config.CreateHooks = nil
	}
	config.Components.SecuritySchemes = map[string]*huma.SecurityScheme{
		"session": {
			Type:        "apiKey",
			In:          "cookie",
			Name:        auth.SessionCookieName,
			Description: "The session cookie set by logging in through the web interface or POST /api/auth/login.",
		},
		"apiKey": {
			Type:        "http",
			Scheme:      "bearer",
			Description: "An API key from the account page, sent as Authorization: Bearer <key>. It acts as its user, except for the operations that need a session; a read-only key cannot change anything.",
		},
	}

	api := humago.New(router, config)
	api.UseMiddleware(NewAuthMiddleware(api, sessions, q))
	RegisterAuth(api, q, pool, sessions)
	RegisterAuthProviders(api, oidc)
	RegisterVersion(api, version)
	RegisterAPIKeys(api, q, pool)
	RegisterBuildings(api, q, pool)
	RegisterLocations(api, q, pool)
	RegisterAdmin(api, q, pool)
	RegisterSecurityEvents(api, q)
	RegisterAssets(api, q, pool, store)
	RegisterDeviceTypes(api, q)
	RegisterDeviceModels(api, q, pool)
	RegisterDevices(api, q, pool, inventoryPrefix)
	RegisterDeviceLabels(api, q, baseURL)
	RegisterDevicePlacements(api, q, pool)
	RegisterLogicalLocations(api, q, pool)
	RegisterManufacturers(api, q, pool)
	RegisterVLANs(api, q)
	RegisterSubnets(api, q, pool)
	RegisterTags(api, q)
	RegisterFloors(api, q, pool)
	RegisterRooms(api, q, pool)
	RegisterRoomTypes(api, q)
	RegisterFloorPlans(api, q, pool, store)
	RegisterSearch(api, q)
	RegisterImpact(api, q)
	RegisterHistory(api, q)

	// The middleware decides access from each operation's metadata; the
	// document says the same, so a client sees which operations take a key.
	for _, item := range api.OpenAPI().Paths {
		for _, op := range []*huma.Operation{
			item.Get, item.Post, item.Put, item.Patch, item.Delete,
		} {
			if op == nil {
				continue
			}

			_, needsPermission := requiresPermission(op)
			switch {
			case requiresSession(op):
				op.Security = []map[string][]string{{"session": {}}}
			case needsPermission || requiresAuth(op):
				op.Security = []map[string][]string{{"session": {}}, {"apiKey": {}}}
			}
		}
	}

	return api
}

// isStillReferenced reports whether a delete failed because other rows still
// point at the record.
func isStillReferenced(err error) bool {
	var pgErr *pgconn.PgError

	return errors.As(err, &pgErr) && (pgErr.Code == "23001" || pgErr.Code == "23503")
}

// trimText trims the text fields of a request body before its handler sees
// them. A blank optional field becomes a missing one, and a blank required one
// (a string with a minLength, which spaces alone satisfy) is refused.
func trimText(body any) []error {
	value := reflect.ValueOf(body).Elem()

	var errs []error
	for i := range value.NumField() {
		field := value.Type().Field(i)
		switch {
		case field.Type.Kind() == reflect.String:
			trimmed := strings.TrimSpace(value.Field(i).String())
			value.Field(i).SetString(trimmed)
			if trimmed == "" && field.Tag.Get("minLength") != "" {
				name, _, _ := strings.Cut(field.Tag.Get("json"), ",")
				errs = append(errs, &huma.ErrorDetail{
					Location: "body." + name,
					Message:  "cannot be blank",
					Value:    "",
				})
			}
		case field.Type == reflect.TypeFor[*string]():
			trimmed := text.TrimmedOrNil(value.Field(i).Interface().(*string))
			value.Field(i).Set(reflect.ValueOf(trimmed))
		}
	}

	return errs
}

// checkWebsite refuses a website that is not an http or https address with a
// host, such as a javascript: URL, which would run when a client renders it as
// a link.
func checkWebsite(website *string) []error {
	if website == nil {
		return nil
	}

	parsed, err := url.Parse(*website)
	if err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != "" {
		return nil
	}

	return []error{&huma.ErrorDetail{
		Location: "body.website",
		Message:  "must be an http or https address",
		Value:    *website,
	}}
}
