package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/cad"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi/apitypes"
	"github.com/nimap-dev/nimap/internal/media"
)

type LonLat struct {
	Lon float64 `json:"lon" minimum:"-180" maximum:"180"`
	Lat float64 `json:"lat" minimum:"-85" maximum:"85"`
}

type FloorPlanSource struct {
	AssetID     uuid.UUID `json:"assetId"`
	Filename    string    `json:"filename"`
	ContentType string    `json:"contentType"`
	Page        *int16    `json:"page,omitempty" doc:"The page of a PDF the plan was drawn from"`
}

type FloorPlanRaster struct {
	AssetID uuid.UUID `json:"assetId" doc:"The image the map draws; the plan-small variant of the asset is at most 4096 pixels on its longest edge"`
	Width   int32     `json:"width"`
	Height  int32     `json:"height"`
}

type FloorPlanGeoreference struct {
	Anchor    LonLat   `json:"anchor" doc:"Where the centre of the plan lies on the map"`
	Rotation  float64  `json:"rotation" doc:"Degrees clockwise from north"`
	PixelSize float64  `json:"pixelSize" doc:"Real metres covered by one pixel of the raster"`
	Corners   []LonLat `json:"corners" doc:"Corners of the raster on the map: top left, top right, bottom right, bottom left"`
}

type FloorPlanDrawing struct {
	Layers        []string `json:"layers" doc:"The layers of the DXF drawing the plan was drawn from"`
	MetresPerUnit float64  `json:"metresPerUnit" doc:"Real metres one unit of the drawing covers"`
}

type FloorPlanVersionResponse struct {
	ID           uuid.UUID                `json:"id"`
	FloorID      uuid.UUID                `json:"floorId"`
	Source       FloorPlanSource          `json:"source"`
	Raster       FloorPlanRaster          `json:"raster"`
	Georeference FloorPlanGeoreference    `json:"georeference"`
	Drawing      *FloorPlanDrawing        `json:"drawing,omitempty" doc:"Present for a plan drawn from a DXF drawing"`
	Description  *string                  `json:"description,omitempty"`
	Status       apitypes.FloorPlanStatus `json:"status"`
	CreatedAt    time.Time                `json:"createdAt"`
	UpdatedAt    time.Time                `json:"updatedAt"`
	ActivatedAt  *time.Time               `json:"activatedAt,omitempty"`
}

type ListFloorPlanVersionsInput struct {
	FloorID uuid.UUID `path:"id"`
}

type FloorPlanVersionInput struct {
	ID uuid.UUID `path:"id"`
}

type CreateFloorPlanVersionRequest struct {
	SourceAssetID        uuid.UUID `json:"sourceAssetId" doc:"An uploaded PDF, SVG, DXF or image"`
	Page                 *int16    `json:"page,omitempty" minimum:"1" doc:"The page of a PDF to draw the plan from; defaults to the first"`
	Layers               []string  `json:"layers,omitempty" doc:"The layers of a DXF drawing to draw; defaults to the visible ones"`
	MetresPerUnit        *float64  `json:"metresPerUnit,omitempty" exclusiveMinimum:"0" doc:"Real metres one unit of a DXF drawing covers; defaults to what the drawing's units say, and is needed when they say nothing"`
	PlaceFromCoordinates bool      `json:"placeFromCoordinates,omitempty" doc:"Place a DXF drawing drawn in S-JTSK (EPSG:5514) on the map by its coordinates"`
	Description          *string   `json:"description,omitempty" minLength:"1"`
}

func (r *CreateFloorPlanVersionRequest) Resolve(huma.Context) []error {
	return trimText(r)
}

type CreateFloorPlanVersionInput struct {
	FloorID uuid.UUID `path:"id"`
	Body    CreateFloorPlanVersionRequest
}

type UpdateFloorPlanGeoreferenceRequest struct {
	Anchor      LonLat  `json:"anchor" doc:"Where the centre of the plan lies on the map"`
	Rotation    float64 `json:"rotation" doc:"Degrees clockwise from north; any value is brought into 0 to 360"`
	PixelSize   float64 `json:"pixelSize" exclusiveMinimum:"0" doc:"Real metres covered by one pixel of the raster"`
	MoveObjects bool    `json:"moveObjects" doc:"On the active version, move the rooms of the floor along with the plan so they stay where they were drawn on it"`
}

type UpdateFloorPlanGeoreferenceInput struct {
	ID   uuid.UUID `path:"id"`
	Body UpdateFloorPlanGeoreferenceRequest
}

type FloorPlanVersionOutput struct {
	Body FloorPlanVersionResponse
}

type ListFloorPlanVersionsOutput struct {
	Body []FloorPlanVersionResponse
}

type AssetPagesInput struct {
	ID uuid.UUID `path:"id"`
}

type AssetPagesResponse struct {
	PageCount int `json:"pageCount" doc:"Pages a floor plan can be drawn from; only a PDF has more than one"`
}

type AssetPagesOutput struct {
	Body AssetPagesResponse
}

type AssetPageInput struct {
	ID   uuid.UUID `path:"id"`
	Page int       `path:"page" minimum:"1"`
}

type AssetDrawingInput struct {
	ID uuid.UUID `path:"id"`
}

type DrawingLayer struct {
	Name        string `json:"name"`
	Color       int    `json:"color" doc:"The AutoCAD colour index of the layer"`
	Visible     bool   `json:"visible" doc:"Whether the layer is switched on and thawed in the drawing"`
	EntityCount int    `json:"entityCount"`
	Shapes      int    `json:"shapes" doc:"How many closed outlines and hatches the layer holds"`
	Texts       int    `json:"texts" doc:"How many texts the layer holds"`
}

type DrawingExtent struct {
	MinX float64 `json:"minX"`
	MinY float64 `json:"minY"`
	MaxX float64 `json:"maxX"`
	MaxY float64 `json:"maxY"`
}

type AssetDrawingResponse struct {
	Layers           []DrawingLayer `json:"layers"`
	Units            int            `json:"units" doc:"The drawing's $INSUNITS code"`
	MetresPerUnit    *float64       `json:"metresPerUnit,omitempty" doc:"Real metres one unit covers, as the drawing's units say; omitted when they say nothing"`
	Extent           *DrawingExtent `json:"extent,omitempty" doc:"Where the visible layers lie, in drawing units, without stray far-off entities; omitted for an empty drawing"`
	CRS              *string        `json:"crs,omitempty" enum:"EPSG:5514" doc:"The coordinate system the drawing is drawn in, when it is one a plan can be placed by"`
	CRSMetresPerUnit *float64       `json:"crsMetresPerUnit,omitempty" doc:"Real metres per unit at which the drawing lies in its coordinate system; present with crs, and may differ from what the drawing's units say"`
}

type AssetDrawingOutput struct {
	Body AssetDrawingResponse
}

type AssetDrawingPreviewInput struct {
	ID     uuid.UUID `path:"id"`
	Layers []string  `query:"layers,explode" doc:"The layers to draw; defaults to the visible ones"`
}

type DrawingRoomsInput struct {
	ID            uuid.UUID `path:"id"`
	OutlineLayers []string  `query:"outlineLayers,explode" doc:"Layers whose closed shapes are room outlines"`
	WallLayers    []string  `query:"wallLayers,explode" doc:"Layers of the walls, doors and windows the rooms lie between, for a drawing without room outlines; instead of outlineLayers"`
	LabelLayers   []string  `query:"labelLayers,explode" doc:"Layers whose texts name and number the rooms they lie in; required with wallLayers"`
}

type DrawingRoom struct {
	Outline        apitypes.MultiPolygon `json:"outline" doc:"The shape of the room in [longitude, latitude], placed as the plan is"`
	Name           string                `json:"name" doc:"Empty when no label in the room names it"`
	Number         *string               `json:"number,omitempty"`
	Area           float64               `json:"area" doc:"Square metres"`
	StatedArea     *float64              `json:"statedArea,omitempty" doc:"The square metres a label of the room states"`
	OverlapsRoomID *uuid.UUID            `json:"overlapsRoomId,omitempty" doc:"A room already on the floor that covers more than half of this one"`
}

type DrawingRoomsOutput struct {
	Body []DrawingRoom
}

func RegisterFloorPlans(api huma.API, q *gen.Queries, pool *pgxpool.Pool, store *media.Store) {
	huma.Register(api, huma.Operation{
		OperationID: "get-asset-pages",
		Method:      http.MethodGet,
		Path:        "/api/assets/{id}/pages",
		Summary:     "Counts the pages a floor plan can be drawn from in the asset with the provided id",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *AssetPagesInput) (*AssetPagesOutput, error) {
		asset, err := q.GetAsset(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("asset not found")
			}

			return nil, huma.Error500InternalServerError("page count failed")
		}

		count, err := store.PageCount(ctx, asset.StoragePath, asset.ContentType)
		if err != nil {
			return nil, planRenderError(ctx, err, "page count failed")
		}

		return &AssetPagesOutput{Body: AssetPagesResponse{PageCount: count}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-asset-page",
		Method:      http.MethodGet,
		Path:        "/api/assets/{id}/pages/{page}",
		Summary:     "Returns a small PNG of one page of a PDF or SVG asset, to choose a floor plan from",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The page",
				Content: map[string]*huma.MediaType{
					"image/png": {Schema: &huma.Schema{Type: "string", Format: "binary"}},
				},
			},
		},
	}, func(ctx context.Context, in *AssetPageInput) (*huma.StreamResponse, error) {
		asset, err := q.GetAsset(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("asset not found")
			}

			return nil, huma.Error500InternalServerError("page render failed")
		}

		count, err := store.PageCount(ctx, asset.StoragePath, asset.ContentType)
		if err != nil {
			return nil, planRenderError(ctx, err, "page render failed")
		}
		if in.Page > count {
			return nil, huma.Error404NotFound(fmt.Sprintf("the file has %d pages", count))
		}

		png, err := store.PagePreview(ctx, asset.StoragePath, asset.ContentType, in.Page)
		if err != nil {
			return nil, planRenderError(ctx, err, "page render failed")
		}

		return &huma.StreamResponse{Body: func(hctx huma.Context) {
			_, w := humachi.Unwrap(hctx)

			w.Header().Set("Content-Type", media.RenderedPlanType)
			w.Header().Set("Content-Length", strconv.Itoa(len(png)))
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
			w.Write(png)
		}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-asset-drawing",
		Method:      http.MethodGet,
		Path:        "/api/assets/{id}/drawing",
		Summary:     "Describes the layers, units and extent of the DXF drawing with the provided id",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *AssetDrawingInput) (*AssetDrawingOutput, error) {
		asset, err := q.GetAsset(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("asset not found")
			}

			return nil, huma.Error500InternalServerError("drawing read failed")
		}
		if asset.ContentType != media.DrawingType {
			return nil, huma.Error422UnprocessableEntity("the file is not a DXF drawing")
		}

		drawing, err := store.ReadDrawing(ctx, asset.StoragePath)
		if err != nil {
			return nil, planRenderError(ctx, err, "drawing read failed")
		}

		layers := drawing.Layers()
		body := AssetDrawingResponse{
			Layers: make([]DrawingLayer, len(layers)),
			Units:  drawing.Units,
		}
		for i, layer := range layers {
			body.Layers[i] = DrawingLayer{
				Name:        layer.Name,
				Color:       layer.Color,
				Visible:     layer.Visible,
				EntityCount: layer.EntityCount,
				Shapes:      layer.Shapes,
				Texts:       layer.Texts,
			}
		}

		metresPerUnit := cad.MetresPerUnit(drawing.Units)
		if metresPerUnit > 0 {
			body.MetresPerUnit = &metresPerUnit
		} else {
			metresPerUnit = 1
		}

		if extent, ok := drawing.Extent(nil); ok {
			body.Extent = &DrawingExtent{MinX: extent.MinX, MinY: extent.MinY, MaxX: extent.MaxX, MaxY: extent.MaxY}
			for _, scale := range []float64{metresPerUnit, 1} {
				if cad.DetectCRS(extent, scale) != cad.CRSLocal {
					crs := "EPSG:5514"
					body.CRS = &crs
					body.CRSMetresPerUnit = &scale
					break
				}
			}
		}

		return &AssetDrawingOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-asset-drawing-preview",
		Method:      http.MethodGet,
		Path:        "/api/assets/{id}/drawing/preview",
		Summary:     "Returns a small PNG of the chosen layers of the DXF drawing with the provided id",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
		Responses: map[string]*huma.Response{
			"200": {
				Description: "The drawing",
				Content: map[string]*huma.MediaType{
					"image/png": {Schema: &huma.Schema{Type: "string", Format: "binary"}},
				},
			},
		},
	}, func(ctx context.Context, in *AssetDrawingPreviewInput) (*huma.StreamResponse, error) {
		asset, err := q.GetAsset(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("asset not found")
			}

			return nil, huma.Error500InternalServerError("drawing render failed")
		}
		if asset.ContentType != media.DrawingType {
			return nil, huma.Error422UnprocessableEntity("the file is not a DXF drawing")
		}

		png, err := store.DrawingPreview(ctx, asset.StoragePath, in.Layers)
		if err != nil {
			return nil, planRenderError(ctx, err, "drawing render failed")
		}

		return &huma.StreamResponse{Body: func(hctx huma.Context) {
			_, w := humachi.Unwrap(hctx)

			w.Header().Set("Content-Type", media.RenderedPlanType)
			w.Header().Set("Content-Length", strconv.Itoa(len(png)))
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
			w.Write(png)
		}}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-floor-plan-versions",
		Method:      http.MethodGet,
		Path:        "/api/floors/{id}/plan-versions",
		Summary:     "Returns the floor plan versions of the floor with the provided id, newest first",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *ListFloorPlanVersionsInput) (*ListFloorPlanVersionsOutput, error) {
		rows, err := q.ListFloorPlanVersions(ctx, in.FloorID)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan list failed")
		}

		body := make([]FloorPlanVersionResponse, len(rows))
		for i, row := range rows {
			body[i] = floorPlanVersionResponse(gen.GetFloorPlanVersionRow(row))
		}

		return &ListFloorPlanVersionsOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "get-floor-plan-version",
		Method:      http.MethodGet,
		Path:        "/api/plan-versions/{id}",
		Summary:     "Returns the floor plan version with the provided id",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *FloorPlanVersionInput) (*FloorPlanVersionOutput, error) {
		row, err := q.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor plan version not found")
			}

			return nil, huma.Error500InternalServerError("floor plan get failed")
		}

		return &FloorPlanVersionOutput{Body: floorPlanVersionResponse(row)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "create-floor-plan-version",
		Method:      http.MethodPost,
		Path:        "/api/floors/{id}/plan-versions",
		Summary:     "Draws a new draft floor plan version from an uploaded file",
		Description: "The draft starts where the active version lies, at the same real size, or " +
			"otherwise over the building. It becomes the floor's plan only once activated.",
		Tags:          []string{"floor-plans"},
		DefaultStatus: http.StatusCreated,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *CreateFloorPlanVersionInput) (*FloorPlanVersionOutput, error) {
		source, err := q.GetAsset(ctx, in.Body.SourceAssetID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error422UnprocessableEntity("source file not found",
					&huma.ErrorDetail{Location: "body.sourceAssetId", Message: "no such asset"})
			}

			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}

		extent, err := q.GetFloorBuildingExtent(ctx, in.FloorID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor not found")
			}

			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}

		pageCount, err := store.PageCount(ctx, source.StoragePath, source.ContentType)
		if err != nil {
			return nil, planRenderError(ctx, err, "floor plan creation failed")
		}

		var page *int16
		if source.ContentType == "application/pdf" {
			chosen := int16(1)
			if in.Body.Page != nil {
				chosen = *in.Body.Page
			}
			if int(chosen) > pageCount {
				return nil, huma.Error422UnprocessableEntity(
					fmt.Sprintf("the file has %d pages", pageCount),
					&huma.ErrorDetail{Location: "body.page", Message: "no such page"})
			}
			page = &chosen
		}

		opts := media.PlanOptions{Page: 1}
		if page != nil {
			opts.Page = int(*page)
		}

		var drawing *cad.Drawing
		var metresPerUnit float64
		if source.ContentType == media.DrawingType {
			drawing, err = store.ReadDrawing(ctx, source.StoragePath)
			if err != nil {
				return nil, planRenderError(ctx, err, "floor plan creation failed")
			}

			for _, name := range in.Body.Layers {
				if !slices.ContainsFunc(drawing.Layers(), func(layer cad.Layer) bool { return layer.Name == name }) {
					return nil, huma.Error422UnprocessableEntity(
						fmt.Sprintf("the drawing has no layer %q", name),
						&huma.ErrorDetail{Location: "body.layers", Message: "no such layer", Value: name})
				}
			}
			opts.Layers = in.Body.Layers
			opts.Drawing = drawing

			metresPerUnit = cad.MetresPerUnit(drawing.Units)
			if in.Body.MetresPerUnit != nil {
				metresPerUnit = *in.Body.MetresPerUnit
			}
			if !(metresPerUnit > 0) {
				return nil, huma.Error422UnprocessableEntity(
					"the drawing does not say what its units are",
					&huma.ErrorDetail{Location: "body.metresPerUnit", Message: "required for this drawing"})
			}
		} else if len(in.Body.Layers) > 0 || in.Body.MetresPerUnit != nil || in.Body.PlaceFromCoordinates {
			return nil, huma.Error422UnprocessableEntity(
				"layers, metresPerUnit and placeFromCoordinates only apply to a DXF drawing")
		}

		var crs cad.CRS
		if in.Body.PlaceFromCoordinates {
			if extent, ok := drawing.Extent(opts.Layers); ok {
				for _, scale := range []float64{metresPerUnit, 1} {
					if crs = cad.DetectCRS(extent, scale); crs != cad.CRSLocal {
						metresPerUnit = scale
						break
					}
				}
			}
			if crs == cad.CRSLocal {
				return nil, huma.Error422UnprocessableEntity(
					"the drawing is not drawn in S-JTSK coordinates",
					&huma.ErrorDetail{Location: "body.placeFromCoordinates", Message: "no known coordinate system"})
			}
		}

		raster, err := store.RenderPlan(ctx, source.StoragePath, source.ContentType, opts)
		if err != nil {
			return nil, planRenderError(ctx, err, "floor plan creation failed")
		}

		saved := false
		defer func() {
			if !saved && raster.New {
				store.Remove(raster.StoragePath)
			}
		}()

		var place placement
		if active, err := q.GetActiveFloorPlanVersion(ctx, in.FloorID); err == nil {
			place = placementOf(gen.GetFloorPlanVersionRow(active))
			if active.RasterWidth != nil && *active.RasterWidth > 0 {
				place.pixelSize *= float64(*active.RasterWidth) / float64(raster.Width)
			}
		} else if errors.Is(err, pgx.ErrNoRows) {
			scale := math.Cos(extent.CenterLat * math.Pi / 180)
			place = placement{
				lon: extent.CenterLon,
				lat: extent.CenterLat,
				pixelSize: max(
					extent.Width*scale/float64(raster.Width),
					extent.Height*scale/float64(raster.Height),
				),
			}
		} else {
			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}
		if raster.Drawing != nil {
			place.pixelSize = raster.Drawing.UnitsPerPixel * metresPerUnit
		}

		// Two points of the raster carried through S-JTSK give its centre, and
		// the bearing and length of its X axis on the map.
		if in.Body.PlaceFromCoordinates && raster.Drawing != nil {
			const offset = 1000.0
			cx, cy := float64(raster.Width)/2, float64(raster.Height)/2

			sign := 1.0
			if crs == cad.CRSKrovakPositive {
				sign = -1
			}
			var points [2]gen.TransformFromKrovakRow
			for i, px := range []float64{cx, cx + offset} {
				x := (raster.Drawing.OriginX + px*raster.Drawing.UnitsPerPixel) * metresPerUnit * sign
				y := (raster.Drawing.OriginY - cy*raster.Drawing.UnitsPerPixel) * metresPerUnit * sign
				points[i], err = q.TransformFromKrovak(ctx, gen.TransformFromKrovakParams{X: x, Y: y})
				if err != nil {
					return nil, huma.Error500InternalServerError("floor plan creation failed")
				}
			}

			fromX, fromY := toMercator(points[0].Lon, points[0].Lat)
			toX, toY := toMercator(points[1].Lon, points[1].Lat)
			east, north := toX-fromX, toY-fromY

			place = placement{
				lon:       points[0].Lon,
				lat:       points[0].Lat,
				rotation:  math.Mod(math.Atan2(-north, east)*180/math.Pi+360, 360),
				pixelSize: math.Hypot(east, north) / offset * math.Cos(points[0].Lat*math.Pi/180),
			}
		}

		if !(place.pixelSize > 0) {
			place.pixelSize = 0.01
		}

		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		rasterID := source.ID
		if raster.New {
			name := strings.TrimSuffix(source.OriginalFilename, filepath.Ext(source.OriginalFilename))
			if page != nil && pageCount > 1 {
				name += fmt.Sprintf(" (page %d)", *page)
			}
			name += ".png"

			width, height := int32(raster.Width), int32(raster.Height)
			asset, err := qtx.CreateAsset(ctx, gen.CreateAssetParams{
				StoragePath:      raster.StoragePath,
				Title:            name,
				OriginalFilename: name,
				ContentType:      media.RenderedPlanType,
				Type:             gen.AssetTypeImage,
				ByteSize:         raster.ByteSize,
				Checksum:         raster.Checksum,
				Width:            &width,
				Height:           &height,
			})
			if err != nil {
				return nil, huma.Error500InternalServerError("floor plan creation failed")
			}
			rasterID = asset.ID
		}

		params := gen.CreateFloorPlanVersionParams{
			FloorID:       in.FloorID,
			SourceAssetID: source.ID,
			SourcePage:    page,
			RasterAssetID: rasterID,
			AnchorLon:     place.lon,
			AnchorLat:     place.lat,
			Rotation:      place.rotation,
			PixelSize:     place.pixelSize,
			Description:   in.Body.Description,
		}
		if raster.Drawing != nil {
			params.DrawingLayers = opts.Layers
			if len(params.DrawingLayers) == 0 {
				for _, layer := range drawing.Layers() {
					if layer.Visible {
						params.DrawingLayers = append(params.DrawingLayers, layer.Name)
					}
				}
			}
			if params.DrawingLayers == nil {
				params.DrawingLayers = []string{}
			}
			params.DrawingOriginX = &raster.Drawing.OriginX
			params.DrawingOriginY = &raster.Drawing.OriginY
			params.DrawingUnitsPerPixel = &raster.Drawing.UnitsPerPixel
			params.DrawingMetresPerUnit = &metresPerUnit
		}

		id, err := qtx.CreateFloorPlanVersion(ctx, params)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}

		row, err := qtx.GetFloorPlanVersion(ctx, id)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("floor plan creation failed")
		}
		saved = true

		return &FloorPlanVersionOutput{Body: floorPlanVersionResponse(row)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "list-floor-plan-drawing-rooms",
		Method:      http.MethodGet,
		Path:        "/api/plan-versions/{id}/drawing-rooms",
		Summary:     "Finds the rooms drawn in the DXF drawing of the floor plan version with the provided id",
		Description: "The rooms are the closed shapes on the outline layers or, in a drawing without them, the spaces between the walls around each label. Each room is placed on the map as the plan is, ready to be imported onto the floor.",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.ReadRecords},
	}, func(ctx context.Context, in *DrawingRoomsInput) (*DrawingRoomsOutput, error) {
		switch {
		case len(in.OutlineLayers) > 0 && len(in.WallLayers) > 0:
			return nil, huma.Error422UnprocessableEntity("rooms come from either outline layers or wall layers",
				&huma.ErrorDetail{Location: "query.wallLayers", Message: "not allowed with outlineLayers"})
		case len(in.OutlineLayers) == 0 && len(in.WallLayers) == 0:
			return nil, huma.Error422UnprocessableEntity("choose the layers of the room outlines or of the walls",
				&huma.ErrorDetail{Location: "query.outlineLayers", Message: "required without wallLayers"})
		case len(in.WallLayers) > 0 && len(in.LabelLayers) == 0:
			return nil, huma.Error422UnprocessableEntity("rooms between walls are found from their labels",
				&huma.ErrorDetail{Location: "query.labelLayers", Message: "required with wallLayers"})
		}

		row, err := q.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor plan version not found")
			}

			return nil, huma.Error500InternalServerError("drawing rooms failed")
		}
		if row.DrawingOriginX == nil || row.DrawingOriginY == nil || row.DrawingUnitsPerPixel == nil {
			return nil, huma.Error422UnprocessableEntity("only a floor plan drawn from a DXF drawing has rooms to import")
		}

		source, err := q.GetAsset(ctx, row.SourceAssetID)
		if err != nil {
			return nil, huma.Error500InternalServerError("drawing rooms failed")
		}

		drawing, err := store.ReadDrawing(ctx, source.StoragePath)
		if err != nil {
			return nil, planRenderError(ctx, err, "drawing rooms failed")
		}

		originX, originY, unitsPerPixel := *row.DrawingOriginX, *row.DrawingOriginY, *row.DrawingUnitsPerPixel
		if !(unitsPerPixel > 0) {
			return nil, huma.Error500InternalServerError("drawing rooms failed")
		}
		place := placementOf(row)
		var width, height float64
		if row.RasterWidth != nil && row.RasterHeight != nil {
			width, height = float64(*row.RasterWidth), float64(*row.RasterHeight)
		}

		var rooms []cad.Room
		if len(in.WallLayers) > 0 {
			rooms, err = drawing.RoomsBetweenWalls(in.WallLayers, in.LabelLayers)
		} else {
			rooms, err = drawing.Rooms(in.OutlineLayers, in.LabelLayers)
		}
		if errors.Is(err, cad.ErrTooManyRooms) {
			return nil, huma.Error422UnprocessableEntity(fmt.Sprintf(
				"the chosen layers hold more than %d rooms; choose only the layers the rooms are drawn on",
				cad.MaxRooms))
		}
		if errors.Is(err, cad.ErrWallsTooDense) {
			return nil, huma.Error422UnprocessableEntity(
				"the wall layers hold too many lines; choose only the layers of the walls, doors and windows")
		}
		if err != nil {
			return nil, huma.Error500InternalServerError("drawing rooms failed")
		}
		kept := make([]cad.Room, 0, len(rooms))
		outlines := make([]string, 0, len(rooms))
		for _, room := range rooms {
			var polygon [][][]float64
			for i, points := range append([][]cad.Point{room.Outline}, room.Holes...) {
				ring := make([][]float64, 0, len(points)+1)
				for _, point := range points {
					px, py := (point.X-originX)/unitsPerPixel, (originY-point.Y)/unitsPerPixel
					at := place.project(px, py, width, height)
					if n := len(ring); n > 0 && ring[n-1][0] == at.Lon && ring[n-1][1] == at.Lat {
						continue
					}
					ring = append(ring, []float64{at.Lon, at.Lat})
				}
				if n := len(ring); n > 1 && ring[0][0] == ring[n-1][0] && ring[0][1] == ring[n-1][1] {
					ring = ring[:n-1]
				}
				if len(ring) < 3 {
					if i == 0 {
						break
					}
					continue
				}
				polygon = append(polygon, append(ring, ring[0]))
			}
			if len(polygon) == 0 {
				continue
			}

			raw, err := json.Marshal(apitypes.MultiPolygon{
				Type:        "MultiPolygon",
				Coordinates: [][][][]float64{polygon},
			})
			if err != nil {
				return nil, huma.Error500InternalServerError("drawing rooms failed")
			}

			kept = append(kept, room)
			outlines = append(outlines, string(raw))
		}

		prepared, err := q.PrepareRoomOutlines(ctx, gen.PrepareRoomOutlinesParams{
			FloorID:  row.FloorID,
			Outlines: outlines,
		})
		if err != nil {
			return nil, huma.Error500InternalServerError("drawing rooms failed")
		}

		body := make([]DrawingRoom, 0, len(prepared))
		for _, candidate := range prepared {
			outline, err := apitypes.DecodeGeoJSON[apitypes.MultiPolygon](candidate.Outline)
			if err != nil || outline == nil {
				return nil, huma.Error500InternalServerError("drawing rooms failed")
			}

			room := kept[candidate.Position-1]
			result := DrawingRoom{
				Outline: *outline,
				Name:    room.Name,
				Area:    candidate.Area,
			}
			if room.Number != "" {
				result.Number = &room.Number
			}
			if room.StatedArea > 0 {
				result.StatedArea = &room.StatedArea
			}
			if candidate.OverlapsRoomID != uuid.Nil {
				result.OverlapsRoomID = &candidate.OverlapsRoomID
			}
			body = append(body, result)
		}

		return &DrawingRoomsOutput{Body: body}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "update-floor-plan-georeference",
		Method:      http.MethodPut,
		Path:        "/api/plan-versions/{id}/georeference",
		Summary:     "Places the floor plan version with the provided id on the map",
		Description: "An archived version keeps where it was and is refused.",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *UpdateFloorPlanGeoreferenceInput) (*FloorPlanVersionOutput, error) {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan georeference failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		current, err := qtx.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor plan version not found")
			}

			return nil, huma.Error500InternalServerError("floor plan georeference failed")
		}
		if current.Status == gen.FloorPlanStatusArchived {
			return nil, huma.Error409Conflict("an archived floor plan version cannot be moved")
		}

		next := placement{
			lon:       in.Body.Anchor.Lon,
			lat:       in.Body.Anchor.Lat,
			rotation:  math.Mod(math.Mod(in.Body.Rotation, 360)+360, 360),
			pixelSize: in.Body.PixelSize,
		}
		if math.IsNaN(next.rotation) || math.IsInf(next.rotation, 0) {
			return nil, huma.Error422UnprocessableEntity("rotation must be a finite number")
		}

		if current.Status == gen.FloorPlanStatusActive && in.Body.MoveObjects {
			a, b, d, e, xOffset, yOffset := placementOf(current).shiftTo(next)

			_, err := qtx.MoveRoomsOnFloor(ctx, gen.MoveRoomsOnFloorParams{
				FloorID: current.FloorID,
				A:       a,
				B:       b,
				D:       d,
				E:       e,
				XOffset: xOffset,
				YOffset: yOffset,
			})
			if err != nil {
				return nil, huma.Error500InternalServerError("floor plan georeference failed")
			}

			_, err = qtx.MoveDevicesOnFloor(ctx, gen.MoveDevicesOnFloorParams{
				FloorID: current.FloorID,
				A:       a,
				B:       b,
				D:       d,
				E:       e,
				XOffset: xOffset,
				YOffset: yOffset,
			})
			if err != nil {
				return nil, huma.Error500InternalServerError("floor plan georeference failed")
			}
		}

		_, err = qtx.UpdateFloorPlanGeoreference(ctx, gen.UpdateFloorPlanGeoreferenceParams{
			ID:        in.ID,
			AnchorLon: next.lon,
			AnchorLat: next.lat,
			Rotation:  next.rotation,
			PixelSize: next.pixelSize,
		})
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan georeference failed")
		}

		row, err := qtx.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan georeference failed")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("floor plan georeference failed")
		}

		return &FloorPlanVersionOutput{Body: floorPlanVersionResponse(row)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID: "activate-floor-plan-version",
		Method:      http.MethodPost,
		Path:        "/api/plan-versions/{id}/activate",
		Summary:     "Makes the draft floor plan version with the provided id the floor's plan",
		Description: "The version that was active until now is archived.",
		Tags:        []string{"floor-plans"},
		Metadata:    map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *FloorPlanVersionInput) (*FloorPlanVersionOutput, error) {
		tx, err := pool.Begin(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}
		defer tx.Rollback(ctx)
		qtx := q.WithTx(tx)

		current, err := qtx.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor plan version not found")
			}

			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}
		if current.Status != gen.FloorPlanStatusDraft {
			return nil, huma.Error409Conflict("only a draft floor plan version can be activated")
		}

		if _, err := qtx.ArchiveActiveFloorPlanVersion(ctx, current.FloorID); err != nil {
			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}
		if _, err := qtx.ActivateFloorPlanVersion(ctx, in.ID); err != nil {
			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}

		row, err := qtx.GetFloorPlanVersion(ctx, in.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}

		if err := tx.Commit(ctx); err != nil {
			return nil, huma.Error500InternalServerError("floor plan activation failed")
		}

		return &FloorPlanVersionOutput{Body: floorPlanVersionResponse(row)}, nil
	})

	huma.Register(api, huma.Operation{
		OperationID:   "delete-floor-plan-version",
		Method:        http.MethodDelete,
		Path:          "/api/plan-versions/{id}",
		Summary:       "Deletes the floor plan version with the provided id",
		Description:   "Any version can go, the active one included; the floor then shows no plan until another is activated. The uploaded file and converted image are removed once nothing else uses them.",
		Tags:          []string{"floor-plans"},
		DefaultStatus: http.StatusNoContent,
		Metadata:      map[string]any{requirePermissionMetaKey: auth.WriteRecords},
	}, func(ctx context.Context, in *FloorPlanVersionInput) (*struct{}, error) {
		deleted, err := q.DeleteFloorPlanVersion(ctx, in.ID)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, huma.Error404NotFound("floor plan version not found")
			}

			return nil, huma.Error500InternalServerError("floor plan deletion failed")
		}

		if err := deleteAssetIfUnreferenced(ctx, q, store, deleted.RasterAssetID); err != nil {
			return nil, err
		}
		if deleted.SourceAssetID != deleted.RasterAssetID {
			if err := deleteAssetIfUnreferenced(ctx, q, store, deleted.SourceAssetID); err != nil {
				return nil, err
			}
		}

		return nil, nil
	})
}

// planRenderError turns a failure to read or draw a plan source into a
// readable 4xx, or a 500 for anything the file itself is not to blame for.
func planRenderError(ctx context.Context, err error, failure string) error {
	switch {
	case errors.Is(err, media.ErrNoRenderer):
		slog.WarnContext(ctx, "floor plan conversion needs mutool", "err", err)
		return huma.Error422UnprocessableEntity(
			"PDF, SVG and DXF floor plans cannot be converted here because mutool is not installed on the server")
	case errors.Is(err, cad.ErrNothingToDraw):
		return huma.Error422UnprocessableEntity("the chosen layers have nothing to draw")
	case errors.Is(err, cad.ErrUnreadable):
		slog.InfoContext(ctx, "floor plan drawing unreadable", "err", err)
		return huma.Error422UnprocessableEntity(
			"that DXF drawing cannot be read; export it again as an ASCII or binary DXF")
	case errors.Is(err, media.ErrNotAPlan),
		errors.Is(err, media.ErrBadPage),
		errors.Is(err, media.ErrNotAnImage),
		errors.Is(err, media.ErrImageTooLarge):
		slog.InfoContext(ctx, "floor plan source refused", "err", err)
		return huma.Error422UnprocessableEntity(
			"that file cannot be used as a floor plan; use a PDF, an SVG or DXF drawing or an image")
	default:
		slog.ErrorContext(ctx, "floor plan render failed", "err", err)
		return huma.Error500InternalServerError(failure)
	}
}

const earthRadius = 6378137.0

func toMercator(lon, lat float64) (float64, float64) {
	return earthRadius * lon * math.Pi / 180,
		earthRadius * math.Log(math.Tan(math.Pi/4+lat*math.Pi/360))
}

func fromMercator(x, y float64) (float64, float64) {
	return x / earthRadius * 180 / math.Pi,
		(2*math.Atan(math.Exp(y/earthRadius)) - math.Pi/2) * 180 / math.Pi
}

// placement is where a plan lies: its centre on the map, its rotation
// clockwise from north and the real metres one of its pixels covers.
type placement struct {
	lon, lat, rotation, pixelSize float64
}

func placementOf(row gen.GetFloorPlanVersionRow) placement {
	return placement{
		lon:       row.AnchorLon,
		lat:       row.AnchorLat,
		rotation:  row.Rotation,
		pixelSize: row.PixelSize,
	}
}

// mercatorPixel is the Web Mercator metres one pixel covers, which grow away
// from the equator.
func (p placement) mercatorPixel() float64 {
	return p.pixelSize / math.Cos(p.lat*math.Pi/180)
}

// project finds where a pixel of a width by height raster lies on the map.
func (p placement) project(px, py, width, height float64) LonLat {
	k := p.mercatorPixel()
	ax, ay := toMercator(p.lon, p.lat)
	dx, dy := k*(px-width/2), -k*(py-height/2)

	sin, cos := math.Sincos(p.rotation * math.Pi / 180)
	lon, lat := fromMercator(ax+dx*cos+dy*sin, ay-dx*sin+dy*cos)

	return LonLat{Lon: lon, Lat: lat}
}

// shiftTo is the Web Mercator affine transform, in ST_Affine's terms, that
// carries whatever lay on the plan at p to the same spot on it at next.
func (p placement) shiftTo(next placement) (a, b, d, e, xOffset, yOffset float64) {
	scale := next.mercatorPixel() / p.mercatorPixel()
	sin, cos := math.Sincos((next.rotation - p.rotation) * math.Pi / 180)

	a, b = scale*cos, scale*sin
	d, e = -scale*sin, scale*cos

	fromX, fromY := toMercator(p.lon, p.lat)
	toX, toY := toMercator(next.lon, next.lat)

	return a, b, d, e, toX - (a*fromX + b*fromY), toY - (d*fromX + e*fromY)
}

func floorPlanVersionResponse(row gen.GetFloorPlanVersionRow) FloorPlanVersionResponse {
	var width, height int32
	if row.RasterWidth != nil && row.RasterHeight != nil {
		width, height = *row.RasterWidth, *row.RasterHeight
	}

	place := placementOf(row)
	w, h := float64(width), float64(height)

	var drawing *FloorPlanDrawing
	if row.DrawingLayers != nil && row.DrawingMetresPerUnit != nil {
		drawing = &FloorPlanDrawing{Layers: row.DrawingLayers, MetresPerUnit: *row.DrawingMetresPerUnit}
	}

	return FloorPlanVersionResponse{
		ID:      row.ID,
		FloorID: row.FloorID,
		Source: FloorPlanSource{
			AssetID:     row.SourceAssetID,
			Filename:    row.SourceFilename,
			ContentType: row.SourceContentType,
			Page:        row.SourcePage,
		},
		Raster: FloorPlanRaster{
			AssetID: row.RasterAssetID,
			Width:   width,
			Height:  height,
		},
		Georeference: FloorPlanGeoreference{
			Anchor:    LonLat{Lon: row.AnchorLon, Lat: row.AnchorLat},
			Rotation:  row.Rotation,
			PixelSize: row.PixelSize,
			Corners: []LonLat{
				place.project(0, 0, w, h),
				place.project(w, 0, w, h),
				place.project(w, h, w, h),
				place.project(0, h, w, h),
			},
		},
		Drawing:     drawing,
		Description: row.Description,
		Status:      apitypes.FloorPlanStatus(row.Status),
		CreatedAt:   row.CreatedAt,
		UpdatedAt:   row.UpdatedAt,
		ActivatedAt: row.ActivatedAt,
	}
}
