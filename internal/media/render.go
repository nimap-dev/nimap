package media

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/nimap-dev/nimap/internal/cad"
)

var (
	ErrNoRenderer = errors.New("mutool is not installed")
	ErrNotAPlan   = errors.New("file cannot be used as a floor plan")
	ErrBadPage    = errors.New("page does not exist")
)

const (
	PlanMaxEdge      = 8192
	planSmallEdge    = 4096
	pagePreviewEdge  = 400
	maxPlanPages     = 200
	renderTimeout    = 60 * time.Second
	RenderedPlanType = "image/png"
	DrawingType      = "application/dxf"
	maxDrawingParses = 2
)

// PlanOptions choose what of a source a plan is drawn from: the page of a PDF
// and the layers of a DXF drawing, all visible ones when empty.
type PlanOptions struct {
	Page   int
	Layers []string
	// Drawing is the DXF source when the caller has already read it.
	Drawing *cad.Drawing
}

// PlanRaster is the image a floor plan is drawn from. A plain image small
// enough to use as it is stays its own raster, so New is false and the path is
// the source's.
type PlanRaster struct {
	StoragePath string
	Width       int
	Height      int
	ByteSize    int64
	Checksum    []byte
	New         bool
	// Drawing maps the raster's pixels to the units of a DXF source.
	Drawing *cad.Transform
}

// RendererAvailable reports whether PDF, SVG and DXF plans can be converted.
func RendererAvailable() bool {
	_, err := exec.LookPath("mutool")
	return err == nil
}

func IsVector(contentType string) bool {
	return contentType == "application/pdf" || contentType == "image/svg+xml" || contentType == DrawingType
}

func isRasterImage(contentType string) bool {
	switch contentType {
	case "image/png", "image/jpeg", "image/webp", "image/gif":
		return true
	default:
		return false
	}
}

// PageCount is the number of pages a plan source has. Only a PDF can have
// more than one.
func (s *Store) PageCount(ctx context.Context, storagePath, contentType string) (int, error) {
	if contentType != "application/pdf" {
		if IsVector(contentType) || isRasterImage(contentType) {
			return 1, nil
		}
		return 0, ErrNotAPlan
	}

	src, err := s.resolve(storagePath, VariantOriginal)
	if err != nil {
		return 0, err
	}

	out, err := mutool(ctx, "show", src, "trailer/Root/Pages/Count")
	if err != nil {
		return 0, err
	}

	count, err := strconv.Atoi(strings.TrimSpace(string(out)))
	if err != nil || count < 1 {
		return 0, fmt.Errorf("%w: unreadable page count %q", ErrNotAPlan, out)
	}

	return min(count, maxPlanPages), nil
}

// PagePreview renders one page of a PDF or SVG, or the visible layers of a
// DXF drawing, small enough to pick it from a list.
func (s *Store) PagePreview(ctx context.Context, storagePath, contentType string, page int) ([]byte, error) {
	if contentType == DrawingType {
		return s.DrawingPreview(ctx, storagePath, nil)
	}
	if !IsVector(contentType) {
		return nil, ErrNotAPlan
	}

	src, err := s.resolve(storagePath, VariantOriginal)
	if err != nil {
		return nil, err
	}

	dir, err := os.MkdirTemp("", "nimap-page-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)

	out := filepath.Join(dir, "page.png")
	if err := renderPage(ctx, src, contentType, page, pagePreviewEdge, out); err != nil {
		return nil, err
	}

	return os.ReadFile(out)
}

// ReadDrawing reads a stored DXF drawing. Only a couple are read at a time.
func (s *Store) ReadDrawing(ctx context.Context, storagePath string) (*cad.Drawing, error) {
	select {
	case s.parses <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-s.parses }()

	file, _, err := s.Open(storagePath, VariantOriginal)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	return cad.Read(ctx, bufio.NewReader(file))
}

// DrawingPreview renders the chosen layers of a stored DXF drawing small
// enough to judge the choice by.
func (s *Store) DrawingPreview(ctx context.Context, storagePath string, layers []string) ([]byte, error) {
	drawing, err := s.ReadDrawing(ctx, storagePath)
	if err != nil {
		return nil, err
	}

	svg, _, err := drawing.SVG(layers)
	if err != nil {
		return nil, err
	}

	dir, err := os.MkdirTemp("", "nimap-drawing-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)

	src := filepath.Join(dir, "drawing.svg")
	if err := os.WriteFile(src, svg, 0600); err != nil {
		return nil, err
	}

	out := filepath.Join(dir, "drawing.png")
	if err := renderPage(ctx, src, "image/svg+xml", 1, pagePreviewEdge, out); err != nil {
		return nil, err
	}

	return os.ReadFile(out)
}

// RenderPlan turns a plan source into the raster the map draws, with the
// smaller variant for devices that cannot hold a large texture and the usual
// preview and thumbnail.
func (s *Store) RenderPlan(ctx context.Context, storagePath, contentType string, opts PlanOptions) (PlanRaster, error) {
	switch {
	case contentType == DrawingType:
		return s.renderDrawingPlan(ctx, storagePath, opts)
	case IsVector(contentType):
		src, err := s.resolve(storagePath, VariantOriginal)
		if err != nil {
			return PlanRaster{}, err
		}
		return s.renderVectorPlan(ctx, src, contentType, max(opts.Page, 1))
	case isRasterImage(contentType):
		return s.renderImagePlan(storagePath)
	default:
		return PlanRaster{}, ErrNotAPlan
	}
}

func (s *Store) renderDrawingPlan(ctx context.Context, storagePath string, opts PlanOptions) (PlanRaster, error) {
	drawing := opts.Drawing
	if drawing == nil {
		var err error
		drawing, err = s.ReadDrawing(ctx, storagePath)
		if err != nil {
			return PlanRaster{}, err
		}
	}

	svg, viewBox, err := drawing.SVG(opts.Layers)
	if err != nil {
		return PlanRaster{}, err
	}

	dir, err := os.MkdirTemp("", "nimap-drawing-")
	if err != nil {
		return PlanRaster{}, err
	}
	defer os.RemoveAll(dir)

	src := filepath.Join(dir, "drawing.svg")
	if err := os.WriteFile(src, svg, 0600); err != nil {
		return PlanRaster{}, err
	}

	raster, err := s.renderVectorPlan(ctx, src, "image/svg+xml", 1)
	if err != nil {
		return PlanRaster{}, err
	}

	raster.Drawing = &cad.Transform{
		OriginX:       viewBox.MinX,
		OriginY:       viewBox.MaxY,
		UnitsPerPixel: max(viewBox.MaxX-viewBox.MinX, viewBox.MaxY-viewBox.MinY) / float64(max(raster.Width, raster.Height, 1)),
	}

	return raster, nil
}

// renderVectorPlan draws a plan from src, a PDF or SVG file on disk.
func (s *Store) renderVectorPlan(ctx context.Context, src, contentType string, page int) (PlanRaster, error) {
	dir, err := os.MkdirTemp("", "nimap-plan-")
	if err != nil {
		return PlanRaster{}, err
	}
	defer os.RemoveAll(dir)

	large := filepath.Join(dir, "large.png")
	if err := renderPage(ctx, src, contentType, page, PlanMaxEdge, large); err != nil {
		return PlanRaster{}, err
	}
	small := filepath.Join(dir, "small.png")
	if err := renderPage(ctx, src, contentType, page, planSmallEdge, small); err != nil {
		return PlanRaster{}, err
	}

	raster := PlanRaster{StoragePath: NewPath(".png"), New: true}

	file, err := os.Open(large)
	if err != nil {
		return PlanRaster{}, err
	}
	config, err := png.DecodeConfig(file)
	if err == nil {
		_, err = file.Seek(0, io.SeekStart)
	}
	if err == nil {
		raster.ByteSize, raster.Checksum, err = s.Save(raster.StoragePath, file, 1<<31)
	}
	file.Close()
	if err != nil {
		return PlanRaster{}, err
	}
	raster.Width, raster.Height = config.Width, config.Height

	if err := s.writeSmallerVariants(raster.StoragePath, small); err != nil {
		s.Remove(raster.StoragePath)
		return PlanRaster{}, err
	}

	return raster, nil
}

func (s *Store) writeSmallerVariants(storagePath, smallFile string) error {
	file, err := os.Open(smallFile)
	if err != nil {
		return err
	}
	defer file.Close()

	small, err := png.Decode(file)
	if err != nil {
		return err
	}

	return s.writeDownscaled(storagePath, small)
}

// writeDownscaled writes the plan-small, preview and thumbnail variants, each
// scaled from the one before.
func (s *Store) writeDownscaled(storagePath string, source image.Image) error {
	for _, spec := range []struct {
		variant Variant
		maxEdge int
	}{
		{VariantPlanSmall, planSmallEdge},
		{VariantPreview, 1600},
		{VariantThumb, 400},
	} {
		source = downscale(source, spec.maxEdge)
		if err := s.writeVariant(storagePath, spec.variant, source); err != nil {
			return err
		}
	}

	return nil
}

func (s *Store) renderImagePlan(storagePath string) (PlanRaster, error) {
	file, _, err := s.Open(storagePath, VariantOriginal)
	if err != nil {
		return PlanRaster{}, err
	}
	defer file.Close()

	config, _, err := image.DecodeConfig(file)
	if err != nil {
		return PlanRaster{}, fmt.Errorf("%w: %w", ErrNotAnImage, err)
	}
	if int64(config.Width)*int64(config.Height) > maxDecodePixels {
		return PlanRaster{}, fmt.Errorf("%w: %dx%d", ErrImageTooLarge, config.Width, config.Height)
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		return PlanRaster{}, err
	}

	source, _, err := image.Decode(file)
	if err != nil {
		return PlanRaster{}, fmt.Errorf("%w: %w", ErrNotAnImage, err)
	}

	if max(config.Width, config.Height) <= PlanMaxEdge {
		if err := s.writeDownscaled(storagePath, source); err != nil {
			return PlanRaster{}, err
		}

		return PlanRaster{StoragePath: storagePath, Width: config.Width, Height: config.Height}, nil
	}

	scaled := downscale(source, PlanMaxEdge)
	var encoded bytes.Buffer
	if err := png.Encode(&encoded, scaled); err != nil {
		return PlanRaster{}, err
	}

	raster := PlanRaster{
		StoragePath: NewPath(".png"),
		Width:       scaled.Bounds().Dx(),
		Height:      scaled.Bounds().Dy(),
		New:         true,
	}
	raster.ByteSize, raster.Checksum, err = s.Save(raster.StoragePath, &encoded, int64(encoded.Len()))
	if err != nil {
		return PlanRaster{}, err
	}

	if err := s.writeDownscaled(raster.StoragePath, scaled); err != nil {
		s.Remove(raster.StoragePath)
		return PlanRaster{}, err
	}

	return raster, nil
}

func renderPage(ctx context.Context, src, contentType string, page, maxEdge int, out string) error {
	edge := strconv.Itoa(maxEdge)
	args := []string{"draw", "-q", "-w", edge, "-h", edge, "-F", "png", "-o", out, src}
	if contentType == "application/pdf" {
		args = append(args, strconv.Itoa(page))
	}

	if _, err := mutool(ctx, args...); err != nil {
		return err
	}

	if _, err := os.Stat(out); err != nil {
		return fmt.Errorf("%w: nothing rendered", ErrBadPage)
	}

	return nil
}

func mutool(ctx context.Context, args ...string) ([]byte, error) {
	bin, err := exec.LookPath("mutool")
	if err != nil {
		return nil, ErrNoRenderer
	}

	ctx, cancel := context.WithTimeout(ctx, renderTimeout)
	defer cancel()

	var stderr bytes.Buffer
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Stderr = &stderr

	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("%w: mutool %s: %w: %s",
			ErrNotAPlan, args[0], err, strings.TrimSpace(stderr.String()))
	}

	return out, nil
}
