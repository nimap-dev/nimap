// Package cad reads DXF drawings into plain polylines and texts that a floor
// plan can be drawn from and rooms can be found in.
package cad

import (
	"bytes"
	"context"
	"errors"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"

	"github.com/yofu/dxf"
	"github.com/yofu/dxf/drawing"
	"github.com/yofu/dxf/entity"
	"github.com/yofu/dxf/geometry"
	"github.com/yofu/dxf/path"
)

var (
	ErrUnreadable    = errors.New("not a readable DXF drawing")
	ErrNothingToDraw = errors.New("nothing to draw on the chosen layers")
)

type Point struct {
	X, Y float64
}

type Rect struct {
	MinX, MinY, MaxX, MaxY float64
}

type PolylineKind int

const (
	Stroke PolylineKind = iota
	Fill
	HatchBoundary
)

// Polyline is a run of straight segments in drawing units; arcs, bulges,
// ellipses and splines arrive already flattened and blocks already exploded.
type Polyline struct {
	Layer  string
	Kind   PolylineKind
	Points []Point
	Closed bool
	// group ties the loops of one hatch together, so holes stay holes.
	group int
	// arc marks the flattened circular arc of an ARC entity.
	arc bool
}

type Text struct {
	Layer  string
	At     Point
	Height float64
	Value  string
	// rotation is in degrees counterclockwise, anchor 0, 1 or 2 aligns the
	// text's start, middle or end with base, the point on its baseline.
	rotation float64
	anchor   int
	base     Point
	// tag is the attribute tag when the text is a block attribute.
	tag string
}

type Layer struct {
	Name        string
	Color       int
	Visible     bool
	EntityCount int
	// Shapes counts the closed outlines and hatches, Texts the texts.
	Shapes int
	Texts  int
}

type Drawing struct {
	Units     int
	Polylines []Polyline
	Texts     []Text
	layers    []Layer
}

const (
	maxBlockDepth = 16
	maxPoints     = 2_000_000
	curveFlatness = 5e-4
)

type reader struct {
	ctx    context.Context
	err    error
	source *drawing.Drawing
	out    *Drawing
	budget int
	groups int
	seen   int
	tags   map[*entity.Text]string
}

var textCodes = strings.NewReplacer(
	"%%d", "°", "%%D", "°", "%%c", "⌀", "%%C", "⌀", "%%p", "±", "%%P", "±",
	"%%%", "%", "%%u", "", "%%U", "", "%%o", "", "%%O", "",
)

// Read reads an ASCII or binary DXF drawing, flattening its model space.
// Anything that is not a DXF drawing yields ErrUnreadable.
func Read(ctx context.Context, r io.Reader) (result *Drawing, err error) {
	defer func() {
		if recover() != nil {
			result, err = nil, ErrUnreadable
		}
	}()

	data, err := io.ReadAll(r)
	if err != nil || !countsHold(data) {
		return nil, ErrUnreadable
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	source, problems, err := dxf.Recover(bytes.NewReader(data))
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if err != nil || source == nil {
		return nil, ErrUnreadable
	}
	model := source.ModelSpaceEntities()
	if len(source.Entities()) == 0 || (len(problems) > 0 && len(model) == 0) {
		return nil, ErrUnreadable
	}

	rd := &reader{
		ctx:    ctx,
		source: source,
		out:    &Drawing{Units: int(source.Header().InsUnit)},
		budget: maxPoints,
		tags:   map[*entity.Text]string{},
	}
	rd.add(model, 0)
	if rd.err != nil {
		return nil, rd.err
	}
	if len(problems) > 0 && len(rd.out.Polylines) == 0 && len(rd.out.Texts) == 0 {
		return nil, ErrUnreadable
	}

	counts, shapes, texts := map[string]int{}, map[string]int{}, map[string]int{}
	for _, polyline := range rd.out.Polylines {
		counts[polyline.Layer]++
		if polyline.Closed && polyline.Kind != Fill {
			shapes[polyline.Layer]++
		}
	}
	for _, text := range rd.out.Texts {
		counts[text.Layer]++
		texts[text.Layer]++
	}
	seen := map[string]bool{}
	for _, layer := range source.Layers {
		if layer == nil || seen[layer.Name()] {
			continue
		}
		seen[layer.Name()] = true
		flag := 0
		lines := strings.Split(layer.String(), "\n")
		for i := 0; i+1 < len(lines); i += 2 {
			if strings.TrimSpace(lines[i]) == "70" {
				flag, _ = strconv.Atoi(strings.TrimSpace(lines[i+1]))
				break
			}
		}
		rd.out.layers = append(rd.out.layers, Layer{
			Name:        layer.Name(),
			Color:       int(layer.Color),
			Visible:     layer.IsOn() && flag&1 == 0,
			EntityCount: counts[layer.Name()],
			Shapes:      shapes[layer.Name()],
			Texts:       texts[layer.Name()],
		})
	}
	for name, count := range counts {
		if !seen[name] {
			rd.out.layers = append(rd.out.layers, Layer{Name: name, Color: 7, Visible: true, EntityCount: count, Shapes: shapes[name], Texts: texts[name]})
		}
	}
	slices.SortFunc(rd.out.layers, func(a, b Layer) int {
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.Name, b.Name)
	})

	return rd.out, nil
}

func (rd *reader) add(entities entity.Entities, depth int) {
	for _, e := range entities {
		if rd.budget <= 0 || rd.err != nil {
			return
		}
		if rd.seen++; rd.seen%256 == 0 {
			if rd.err = rd.ctx.Err(); rd.err != nil {
				return
			}
		}
		func() {
			defer func() {
				_ = recover()
			}()
			rd.addEntity(e, depth)
		}()
	}
}

func (rd *reader) addEntity(e entity.Entity, depth int) {
	layer := "0"
	if l := e.Layer(); l != nil && l.Name() != "" {
		layer = l.Name()
	}

	switch x := e.(type) {
	case *entity.Insert:
		if depth >= maxBlockDepth {
			return
		}
		block, err := rd.source.Block(x.BlockName)
		if err != nil {
			return
		}
		copies := float64(len(block.Entities)) * float64(max(x.Columns, 1)) * float64(max(x.Rows, 1))
		if copies > float64(rd.budget) {
			return
		}
		insert := x
		if len(x.Direction) >= 3 && x.Direction[0] == 0 && x.Direction[1] == 0 && x.Direction[2] < 0 {
			// An extrusion of -Z mirrors the block about the Y axis.
			flipped := *x
			flipped.Direction = nil
			flipped.Coord = []float64{-coord(x.Coord, 0), coord(x.Coord, 1), coord(x.Coord, 2)}
			flipped.Rotation = -x.Rotation
			scale := []float64{1, 1, 1}
			copy(scale, x.Scale)
			flipped.Scale = []float64{-scale[0], scale[1], scale[2]}
			flipped.ColumnSpacing = -x.ColumnSpacing
			insert = &flipped
		}
		parts, err := dxf.VirtualEntities(rd.source, insert)
		if err != nil {
			return
		}
		var attributes []*entity.Attribute
		for _, a := range x.Attributes {
			if a.Flags&entity.ATTRIBUTE_INVISIBLE == 0 {
				attributes = append(attributes, a)
			}
		}
		if len(attributes) <= len(parts) {
			for i, a := range attributes {
				text, ok := parts[len(parts)-len(attributes)+i].(*entity.Text)
				if !ok {
					continue
				}
				rd.tags[text] = a.Tag
				if l := text.Layer(); (l == nil || l.Name() == "0") && x.Layer() != nil {
					text.SetLayer(x.Layer())
				}
			}
		}
		rd.budget -= 2 * len(parts)
		rd.add(parts, depth+1)

	case *entity.Dimension, *entity.Leader, *entity.MultiLeader, *entity.AcadTable:
		if depth >= maxBlockDepth {
			return
		}
		parts, err := dxf.VirtualEntities(rd.source, e)
		if err != nil {
			return
		}
		rd.budget -= 2 * len(parts)
		rd.add(parts, depth+1)

	case *entity.Text:
		value := strings.TrimSpace(textCodes.Replace(x.Value))
		if value == "" || len(x.Coord1) < 2 {
			return
		}
		at := x.Coord1
		h, v := x.HorizontalFlag, x.VerticalFlag
		if (h != 0 || v != 0) && len(x.Coord2) >= 2 {
			at = x.Coord2
			if h == 3 || h == 5 {
				at = []float64{(x.Coord1[0] + x.Coord2[0]) / 2, (x.Coord1[1] + x.Coord2[1]) / 2}
			}
		}
		anchor := 0
		switch h {
		case 1, 3, 4, 5:
			anchor = 1
		case 2:
			anchor = 2
		}
		lift := 0.0
		switch {
		case h == 4 || v == 2:
			lift = x.Height / 2
		case v == 3:
			lift = x.Height
		}

		axisX, axisY := []float64{1, 0, 0}, []float64{0, 1, 0}
		if n := x.Extrusion; len(n) >= 3 && (n[0] != 0 || n[1] != 0 || n[2] <= 0) {
			length := math.Sqrt(n[0]*n[0] + n[1]*n[1] + n[2]*n[2])
			if length == 0 {
				return
			}
			var err error
			axisX, axisY, err = geometry.ArbitraryAxis([]float64{n[0] / length, n[1] / length, n[2] / length})
			if err != nil {
				return
			}
		}
		rad := x.Rotation * math.Pi / 180
		point := Point{at[0]*axisX[0] + at[1]*axisY[0], at[0]*axisX[1] + at[1]*axisY[1]}
		dirX, dirY := math.Cos(rad)*axisX[0]+math.Sin(rad)*axisY[0], math.Cos(rad)*axisX[1]+math.Sin(rad)*axisY[1]
		upX, upY := -math.Sin(rad)*axisX[0]+math.Cos(rad)*axisY[0], -math.Sin(rad)*axisX[1]+math.Cos(rad)*axisY[1]
		text := Text{
			Layer:    layer,
			At:       point,
			Height:   x.Height,
			Value:    value,
			rotation: math.Atan2(dirY, dirX) * 180 / math.Pi,
			anchor:   anchor,
			base:     Point{point.X - upX*lift, point.Y - upY*lift},
			tag:      rd.tags[x],
		}
		if finite(text.At.X, text.At.Y, text.base.X, text.base.Y, text.Height, text.rotation) {
			rd.out.Texts = append(rd.out.Texts, text)
			rd.budget--
		}

	case *entity.MText:
		if len(x.Coord) < 2 {
			return
		}
		lines := strings.Split(x.PlainText(), "\n")
		factor := x.LineSpacingFactor
		if factor <= 0 {
			factor = 1
		}
		advance := x.Height * 5 / 3 * factor
		attachment := x.Attachment
		if attachment < 1 || attachment > 9 {
			attachment = 1
		}
		column, row := (attachment-1)%3, (attachment-1)/3
		rad := x.Rotation * math.Pi / 180
		dirX, dirY := math.Cos(rad), math.Sin(rad)
		n := float64(len(lines))
		for i, line := range lines {
			value := strings.TrimSpace(line)
			if value == "" {
				continue
			}
			var baseline float64
			switch row {
			case 0:
				baseline = -x.Height - float64(i)*advance
			case 1:
				baseline = (x.Height+(n-1)*advance)/2 - x.Height - float64(i)*advance
			default:
				baseline = (n - 1 - float64(i)) * advance
			}
			base := Point{x.Coord[0] - dirY*baseline, x.Coord[1] + dirX*baseline}
			text := Text{
				Layer:    layer,
				At:       Point{base.X - dirY*x.Height/2, base.Y + dirX*x.Height/2},
				Height:   x.Height,
				Value:    value,
				rotation: x.Rotation,
				anchor:   column,
				base:     base,
			}
			if finite(text.At.X, text.At.Y, text.base.X, text.base.Y, text.Height, text.rotation) {
				rd.out.Texts = append(rd.out.Texts, text)
				rd.budget--
			}
		}

	case *entity.Hatch:
		hatch := *x
		hatch.Boundaries = make([]*entity.HatchBoundary, 0, len(x.Boundaries))
		for _, boundary := range x.Boundaries {
			if boundary == nil {
				continue
			}
			clean := *boundary
			clean.Edges = nil
			for _, edge := range boundary.Edges {
				if arc, ok := edge.(*entity.HatchArc); ok {
					start, end, ok := sweep(arc.Start, arc.End, 360)
					if !ok {
						continue
					}
					clean.Edges = append(clean.Edges, &entity.HatchArc{Center: arc.Center, Radius: arc.Radius, Start: start, End: end, CCW: arc.CCW})
					continue
				}
				if spline, ok := edge.(*entity.HatchSpline); ok && !validSpline(spline.Degree, spline.Knots, spline.Controls, spline.Weights) {
					for i := 0; i+1 < len(spline.Controls); i++ {
						clean.Edges = append(clean.Edges, &entity.HatchLine{Start: spline.Controls[i], End: spline.Controls[i+1]})
					}
					continue
				}
				clean.Edges = append(clean.Edges, edge)
			}
			hatch.Boundaries = append(hatch.Boundaries, &clean)
		}
		paths, err := path.FromEntity(&hatch)
		if err != nil {
			return
		}
		rd.groups++
		solid := x.Solid || strings.EqualFold(x.PatternName, "SOLID")
		var loops [][]Point
		for _, p := range paths {
			if points, _ := rd.flatten(p); len(points) >= 3 {
				loops = append(loops, points)
				rd.out.Polylines = append(rd.out.Polylines, Polyline{Layer: layer, Kind: HatchBoundary, Points: points, Closed: true, group: rd.groups})
			}
		}
		if solid {
			for _, points := range loops {
				rd.out.Polylines = append(rd.out.Polylines, Polyline{Layer: layer, Kind: Fill, Points: points, Closed: true, group: rd.groups})
			}
		}

	case *entity.Solid:
		paths, err := path.FromEntity(x)
		if err != nil {
			return
		}
		rd.groups++
		for _, p := range paths {
			if points, _ := rd.flatten(p); len(points) >= 3 {
				rd.out.Polylines = append(rd.out.Polylines, Polyline{Layer: layer, Kind: Fill, Points: points, Closed: true, group: rd.groups})
			}
		}

	case *entity.Line, *entity.Arc, *entity.Circle, *entity.Ellipse, *entity.LwPolyline,
		*entity.Polyline, *entity.Spline, *entity.MLine:
		switch x := e.(type) {
		case *entity.Arc:
			if len(x.Angle) < 2 {
				return
			}
			start, end, ok := sweep(x.Angle[0], x.Angle[1], 360)
			if !ok {
				return
			}
			arc := *x
			arc.Angle = []float64{start, end}
			e = &arc
		case *entity.Ellipse:
			start, end, ok := sweep(x.Start, x.End, 2*math.Pi)
			if !ok {
				return
			}
			ellipse := *x
			ellipse.Start, ellipse.End = start, end
			e = &ellipse
		}
		_, isArc := e.(*entity.Arc)
		var paths []*path.Path
		spline, isSpline := e.(*entity.Spline)
		switch {
		case isSpline && !validSpline(spline.Degree, spline.Knots, spline.Controls, spline.Weights) && len(spline.Fits) >= 2:
			// Only fit points: pass a Catmull-Rom curve through them.
			fits := spline.Fits
			p := path.New(fits[0])
			for i := 0; i+1 < len(fits); i++ {
				p0, p1, p2, p3 := fits[max(i-1, 0)], fits[i], fits[i+1], fits[min(i+2, len(fits)-1)]
				for k := 1; k <= 8; k++ {
					t := float64(k) / 8
					q := make([]float64, 2)
					for axis := range q {
						a, b, c, d := coord(p0, axis), coord(p1, axis), coord(p2, axis), coord(p3, axis)
						q[axis] = 0.5 * (2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (3*b-a-3*c+d)*t*t*t)
					}
					p.LineTo(q)
				}
			}
			paths = []*path.Path{p}
		case isSpline && !validSpline(spline.Degree, spline.Knots, spline.Controls, spline.Weights):
			if len(spline.Controls) < 2 {
				return
			}
			p := path.New(spline.Controls[0])
			for _, q := range spline.Controls[1:] {
				p.LineTo(q)
			}
			paths = []*path.Path{p}
		default:
			var err error
			paths, err = path.FromEntity(e)
			if err != nil {
				return
			}
		}
		for _, p := range paths {
			if points, closed := rd.flatten(p); len(points) >= 2 {
				rd.out.Polylines = append(rd.out.Polylines, Polyline{Layer: layer, Kind: Stroke, Points: points, Closed: closed, arc: isArc && !closed})
			}
		}
	}
}

// flatten turns a path into points, approximating each curve within a
// fraction of its own size, and reports whether it ends where it started.
// A path with a point that is not finite yields nothing.
func (rd *reader) flatten(p *path.Path) ([]Point, bool) {
	if p == nil || len(p.Start) < 2 {
		return nil, false
	}
	points := []Point{{p.Start[0], p.Start[1]}}
	current := p.Start
	for _, segment := range p.Segments {
		if len(segment.End) < 2 {
			return nil, false
		}
		if segment.IsCurve() {
			minX, minY, maxX, maxY := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
			for _, q := range [][]float64{current, segment.Ctrl1, segment.Ctrl2, segment.End} {
				minX, minY = math.Min(minX, coord(q, 0)), math.Min(minY, coord(q, 1))
				maxX, maxY = math.Max(maxX, coord(q, 0)), math.Max(maxY, coord(q, 1))
			}
			size := math.Max(maxX-minX, maxY-minY)
			if !finite(size) {
				return nil, false
			}
			if size > 0 {
				curve := &path.Path{Start: current, Segments: []path.Segment{segment}}
				for _, q := range curve.Flatten(size * curveFlatness)[1:] {
					points = append(points, Point{q[0], q[1]})
				}
			}
		} else {
			points = append(points, Point{segment.End[0], segment.End[1]})
		}
		current = segment.End
		if len(points) > rd.budget {
			return nil, false
		}
	}

	kept := points[:1]
	for _, q := range points[1:] {
		if !finite(q.X, q.Y) {
			return nil, false
		}
		if q != kept[len(kept)-1] {
			kept = append(kept, q)
		}
	}
	if !finite(kept[0].X, kept[0].Y) {
		return nil, false
	}
	closed := false
	if n := len(kept); n > 2 {
		first, last := kept[0], kept[n-1]
		scale := 0.0
		for _, q := range kept {
			scale = math.Max(scale, math.Max(math.Abs(q.X-first.X), math.Abs(q.Y-first.Y)))
		}
		if math.Abs(first.X-last.X) <= scale*1e-9 && math.Abs(first.Y-last.Y) <= scale*1e-9 {
			kept = kept[:n-1]
			closed = true
		}
	}
	rd.budget -= len(kept)

	return kept, closed
}

// sweep moves an arc's start angle into the first turn and limits its
// sweep to one turn, so a damaged angle cannot spin the flattening forever.
func sweep(start, end, turn float64) (float64, float64, bool) {
	if !finite(start, end) {
		return 0, 0, false
	}
	angle := min(max(end-start, -turn), turn)
	start = math.Mod(start, turn)
	if start < 0 {
		start += turn
	}
	return start, start + angle, true
}

// validSpline reports whether a B-spline can be evaluated: enough control
// points, one knot more than control points and degree, ascending finite
// knots and finite control points and weights.
func validSpline(degree int, knots []float64, controls [][]float64, weights []float64) bool {
	if degree < 1 || len(controls) <= degree || len(controls) > 10_000 || degree > 25 || len(knots) != len(controls)+degree+1 {
		return false
	}
	for i, k := range knots {
		if !finite(k) || (i > 0 && k < knots[i-1]) {
			return false
		}
	}
	if !(knots[degree] < knots[len(controls)]) {
		return false
	}
	for _, q := range controls {
		if len(q) < 2 || !finite(q...) {
			return false
		}
	}
	if len(weights) != 0 && len(weights) != len(controls) {
		return false
	}
	for _, w := range weights {
		if !finite(w) || w <= 0 {
			return false
		}
	}
	return true
}

func coord(v []float64, i int) float64 {
	if i < len(v) {
		return v[i]
	}
	return 0
}

// finite reports whether every value is a number no drawing is too large
// for; anything larger is a damaged file.
func finite(values ...float64) bool {
	for _, v := range values {
		if math.IsNaN(v) || math.Abs(v) > 1e15 {
			return false
		}
	}
	return true
}

func (d *Drawing) Layers() []Layer {
	return slices.Clone(d.layers)
}

// MetresPerUnit is the length of one drawing unit by the $INSUNITS code, 0
// when the drawing does not say.
func MetresPerUnit(insunits int) float64 {
	switch insunits {
	case 1:
		return 0.0254
	case 2:
		return 0.3048
	case 3:
		return 1609.344
	case 4:
		return 0.001
	case 5:
		return 0.01
	case 6:
		return 1
	case 7:
		return 1000
	case 8:
		return 0.0254e-6
	case 9:
		return 0.0254e-3
	case 10:
		return 0.9144
	case 11:
		return 1e-10
	case 12:
		return 1e-9
	case 13:
		return 1e-6
	case 14:
		return 0.1
	case 15:
		return 10
	case 16:
		return 100
	case 17:
		return 1e9
	case 18:
		return 149597870700
	case 19:
		return 9460730472580800
	case 20:
		return 3.0856775814913673e16
	case 21:
		return 1200.0 / 3937
	case 22:
		return 100.0 / 3937
	case 23:
		return 3600.0 / 3937
	case 24:
		return 6336000.0 / 3937
	}
	return 0
}
