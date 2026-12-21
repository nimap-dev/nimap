package httpapi

import (
	"net/http"
	"strings"

	"uuid"
)

// RegisterQRLinks serves the addresses printed in QR codes. Labels stay on
// devices for years, so these paths must keep working even when the pages they
// lead to move. They send the browser to baseURL, the address the web
// interface is served at, or next to themselves when it is not set.
func RegisterQRLinks(mux *http.ServeMux, baseURL string) {
	mux.HandleFunc("GET /api/q/d/{id}", func(w http.ResponseWriter, req *http.Request) {
		id, err := uuid.Parse(req.PathValue("id"))
		if err != nil {
			http.NotFound(w, req)
			return
		}

		target := "../../../devices/" + id.String()
		if baseURL != "" {
			target = strings.TrimRight(baseURL, "/") + "/devices/" + id.String()
		}

		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Location", target)
		w.WriteHeader(http.StatusFound)
	})
}
