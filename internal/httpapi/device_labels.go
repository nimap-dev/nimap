package httpapi

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strings"

	"uuid"

	"github.com/danielgtaylor/huma/v2"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/labels"
)

type LabelSize struct {
	Width  float64 `json:"width" minimum:"20" maximum:"150" doc:"In millimeters"`
	Height float64 `json:"height" minimum:"12" maximum:"100" doc:"In millimeters"`
}

type LabelSheet struct {
	Format  string `json:"format" enum:"3x8-70x37,3x7-63.5x38.1,2x7-99.1x38.1,4x10-48.5x25.4,5x13-38.1x21.2" doc:"Columns x rows, then the width x height of one label in millimeters"`
	StartAt int    `json:"startAt,omitempty" minimum:"1" default:"1" doc:"Position of the first label, counted from 1 row by row, to finish a partly used sheet"`
}

type PrintDeviceLabelsRequest struct {
	DeviceIDs []uuid.UUID `json:"deviceIds" minItems:"1" maxItems:"500" doc:"Printed in this order"`
	Label     *LabelSize  `json:"label,omitempty" doc:"One page of this size per label, for a label printer. Give exactly one of label and sheet."`
	Sheet     *LabelSheet `json:"sheet,omitempty" doc:"An A4 sheet of labels"`
}

type PrintDeviceLabelsInput struct {
	Body PrintDeviceLabelsRequest
}

type PrintDeviceLabelsOutput struct {
	ContentType        string `header:"Content-Type"`
	ContentDisposition string `header:"Content-Disposition"`
	CacheControl       string `header:"Cache-Control"`
	Body               []byte
}

func RegisterDeviceLabels(api huma.API, q *gen.Queries, baseURL string) {
	huma.Register(api, huma.Operation{
		OperationID: "print-device-labels",
		Method:      http.MethodPost,
		Path:        "/api/device-labels",
		Summary:     "Returns a PDF with QR labels for the given devices",
		Description: "Each label has a QR code leading to the device, its name, its short code and its inventory number. Changes nothing. Needs SERVICE_BASE_URL, the address the codes point at; without it the answer is 409.",
		Tags:        []string{"devices"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The labels",
				Content: map[string]*huma.MediaType{
					"application/pdf": {
						Schema: &huma.Schema{Type: "string", Format: "binary"},
					},
				},
			},
		},
	}, func(ctx context.Context, in *PrintDeviceLabelsInput) (*PrintDeviceLabelsOutput, error) {
		if baseURL == "" {
			return nil, huma.Error409Conflict("SERVICE_BASE_URL is not set on the server, so QR codes would have no address to point at")
		}

		if (in.Body.Label == nil) == (in.Body.Sheet == nil) {
			return nil, huma.Error422UnprocessableEntity("give exactly one of label and sheet")
		}

		rows, err := q.ListDeviceLabels(ctx, in.Body.DeviceIDs)
		if err != nil {
			return nil, huma.Error500InternalServerError("device label printing failed")
		}

		devices := make(map[uuid.UUID]gen.ListDeviceLabelsRow, len(rows))
		for _, row := range rows {
			devices[row.ID] = row
		}

		content := make([]labels.Label, 0, len(in.Body.DeviceIDs))
		for _, id := range in.Body.DeviceIDs {
			device, ok := devices[id]
			if !ok {
				return nil, huma.Error422UnprocessableEntity(
					"device not found",
					&huma.ErrorDetail{Location: "body.deviceIds", Message: "no such device", Value: id},
				)
			}

			content = append(content, labels.Label{
				URL:             strings.TrimRight(baseURL, "/") + "/api/q/d/" + id.String(),
				Name:            device.Name,
				Code:            device.Code,
				InventoryNumber: device.InventoryNumber,
			})
		}

		var pdf bytes.Buffer
		if in.Body.Label != nil {
			err = labels.WriteRoll(&pdf, content, in.Body.Label.Width, in.Body.Label.Height)
		} else {
			sheet := labels.Sheets[in.Body.Sheet.Format]
			if in.Body.Sheet.StartAt > sheet.Columns*sheet.Rows {
				return nil, huma.Error422UnprocessableEntity(
					"the sheet does not have that many labels",
					&huma.ErrorDetail{Location: "body.sheet.startAt", Message: "past the end of the sheet", Value: in.Body.Sheet.StartAt},
				)
			}
			err = labels.WriteSheet(&pdf, content, sheet, in.Body.Sheet.StartAt)
		}
		if errors.Is(err, labels.ErrTooSmall) {
			return nil, huma.Error422UnprocessableEntity(
				"the label is too small for a readable QR code with this server's address",
				&huma.ErrorDetail{Location: "body.label", Message: "too small for the QR code"},
			)
		}
		if err != nil {
			return nil, huma.Error500InternalServerError("device label printing failed")
		}

		return &PrintDeviceLabelsOutput{
			ContentType:        "application/pdf",
			ContentDisposition: `inline; filename="nimap-labels.pdf"`,
			CacheControl:       "no-store",
			Body:               pdf.Bytes(),
		}, nil
	})
}
