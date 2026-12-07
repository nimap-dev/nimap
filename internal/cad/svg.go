package cad

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"math"
	"slices"
	"strconv"
)

const (
	svgEdge       = 8192
	strokeColor   = "#1f2937"
	minTrimmed    = 20
	trimFraction  = 0.005
	trimMargin    = 0.1
	paddingFactor = 0.02
	subpathsPerEl = 5000
)

// chosen is the set of layers to use: the given ones, or every visible one.
func (d *Drawing) chosen(layers []string) map[string]bool {
	set := map[string]bool{}
	if len(layers) > 0 {
		for _, name := range layers {
			set[name] = true
		}
		return set
	}
	for _, layer := range d.layers {
		if layer.Visible {
			set[layer.Name] = true
		}
	}
	return set
}

// Extent is the bounding box of the chosen layers, all visible ones when
// none are given. Stray entities far from the rest of the drawing are left
// out: an entity counts when its centre lies near the box of the central
// 99 % of all centres, or when it reaches into that box and is not much
// larger than it.
func (d *Drawing) Extent(layers []string) (Rect, bool) {
	chosen := d.chosen(layers)
	var boxes []Rect
	for _, polyline := range d.Polylines {
		if !chosen[polyline.Layer] || len(polyline.Points) == 0 {
			continue
		}
		box := Rect{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}
		for _, p := range polyline.Points {
			box.MinX, box.MinY = math.Min(box.MinX, p.X), math.Min(box.MinY, p.Y)
			box.MaxX, box.MaxY = math.Max(box.MaxX, p.X), math.Max(box.MaxY, p.Y)
		}
		boxes = append(boxes, box)
	}
	for _, text := range d.Texts {
		if chosen[text.Layer] {
			boxes = append(boxes, Rect{text.At.X, text.At.Y, text.At.X, text.At.Y})
		}
	}
	if len(boxes) == 0 {
		return Rect{}, false
	}

	if len(boxes) >= minTrimmed {
		xs := make([]float64, len(boxes))
		ys := make([]float64, len(boxes))
		for i, box := range boxes {
			xs[i], ys[i] = (box.MinX+box.MaxX)/2, (box.MinY+box.MaxY)/2
		}
		slices.Sort(xs)
		slices.Sort(ys)
		low := max(int(float64(len(boxes))*trimFraction), 1)
		high := len(boxes) - 1 - low
		size := math.Max(xs[high]-xs[low], ys[high]-ys[low])
		margin := size * trimMargin
		near := Rect{xs[low] - margin, ys[low] - margin, xs[high] + margin, ys[high] + margin}
		boxes = slices.DeleteFunc(boxes, func(box Rect) bool {
			x, y := (box.MinX+box.MaxX)/2, (box.MinY+box.MaxY)/2
			if x >= near.MinX && x <= near.MaxX && y >= near.MinY && y <= near.MaxY {
				return false
			}
			crosses := box.MinX <= near.MaxX && box.MaxX >= near.MinX && box.MinY <= near.MaxY && box.MaxY >= near.MinY
			return !crosses || math.Max(box.MaxX-box.MinX, box.MaxY-box.MinY) > 2*(size+2*margin)
		})
	}

	extent := boxes[0]
	for _, box := range boxes[1:] {
		extent.MinX, extent.MinY = math.Min(extent.MinX, box.MinX), math.Min(extent.MinY, box.MinY)
		extent.MaxX, extent.MaxY = math.Max(extent.MaxX, box.MaxX), math.Max(extent.MaxY, box.MaxY)
	}

	return extent, true
}

// SVG draws the chosen layers, all visible ones when none are given, dark on
// a transparent background. The returned viewBox is in drawing units: the
// SVG's top left corner is its MinX and MaxY.
func (d *Drawing) SVG(layers []string) ([]byte, Rect, error) {
	extent, ok := d.Extent(layers)
	if !ok {
		return nil, Rect{}, ErrNothingToDraw
	}
	pad := math.Max(extent.MaxX-extent.MinX, extent.MaxY-extent.MinY) * paddingFactor
	if !(pad > 0) {
		pad = 1
	}
	view := Rect{extent.MinX - pad, extent.MinY - pad, extent.MaxX + pad, extent.MaxY + pad}
	width, height := view.MaxX-view.MinX, view.MaxY-view.MinY
	size := math.Max(width, height)
	decimals := min(max(int(math.Ceil(-math.Log10(size/1e5))), 0), 9)

	var out bytes.Buffer
	number := func(v float64) {
		b := strconv.AppendFloat(nil, v, 'f', decimals, 64)
		if decimals > 0 {
			b = bytes.TrimRight(b, "0")
			b = bytes.TrimSuffix(b, []byte("."))
		}
		if len(b) == 0 || string(b) == "-" || string(b) == "-0" {
			b = []byte("0")
		}
		out.Write(b)
	}
	point := func(p Point) {
		number(p.X - view.MinX)
		out.WriteByte(' ')
		number(view.MaxY - p.Y)
	}
	visible := func(polyline Polyline) bool {
		for _, p := range polyline.Points {
			if p.X >= view.MinX && p.X <= view.MaxX && p.Y >= view.MinY && p.Y <= view.MaxY {
				return true
			}
		}
		box := Rect{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}
		for _, p := range polyline.Points {
			box.MinX, box.MinY = math.Min(box.MinX, p.X), math.Min(box.MinY, p.Y)
			box.MaxX, box.MaxY = math.Max(box.MaxX, p.X), math.Max(box.MaxY, p.Y)
		}
		return box.MinX <= view.MaxX && box.MaxX >= view.MinX && box.MinY <= view.MaxY && box.MaxY >= view.MinY
	}
	subpath := func(polyline Polyline) {
		for i, p := range polyline.Points {
			if i == 0 {
				out.WriteByte('M')
			} else {
				out.WriteByte('L')
			}
			point(p)
		}
		if polyline.Closed {
			out.WriteByte('Z')
		}
	}

	scale := svgEdge / size
	fmt.Fprintf(&out, `<?xml version="1.0" encoding="UTF-8"?>`+"\n"+
		`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 `,
		max(int(math.Round(width*scale)), 1), max(int(math.Round(height*scale)), 1))
	number(width)
	out.WriteByte(' ')
	number(height)
	out.WriteString("\">\n")

	chosen := d.chosen(layers)

	out.WriteString(`<g fill="` + strokeColor + `" fill-opacity="0.35" fill-rule="evenodd" stroke="none">` + "\n")
	for i := 0; i < len(d.Polylines); {
		polyline := d.Polylines[i]
		if polyline.Kind != Fill || !chosen[polyline.Layer] {
			i++
			continue
		}
		j := i
		started := false
		for ; j < len(d.Polylines) && d.Polylines[j].Kind == Fill && d.Polylines[j].group == polyline.group && d.Polylines[j].Layer == polyline.Layer; j++ {
			if !visible(d.Polylines[j]) {
				continue
			}
			if !started {
				out.WriteString(`<path d="`)
				started = true
			}
			subpath(d.Polylines[j])
		}
		if started {
			out.WriteString("\"/>\n")
		}
		i = j
	}
	out.WriteString("</g>\n")

	out.WriteString(`<g fill="none" stroke="` + strokeColor + `" stroke-linecap="round" stroke-linejoin="round" stroke-width="`)
	number(size / 4000)
	out.WriteString("\">\n")
	count := 0
	for _, polyline := range d.Polylines {
		if polyline.Kind != Stroke || !chosen[polyline.Layer] || !visible(polyline) {
			continue
		}
		if count%subpathsPerEl == 0 {
			if count > 0 {
				out.WriteString("\"/>\n")
			}
			out.WriteString(`<path d="`)
		}
		subpath(polyline)
		count++
	}
	if count > 0 {
		out.WriteString("\"/>\n")
	}
	out.WriteString("</g>\n")

	out.WriteString(`<g fill="` + strokeColor + `" stroke="none" font-family="sans-serif">` + "\n")
	for _, text := range d.Texts {
		if !chosen[text.Layer] || !(text.Height > 0) {
			continue
		}
		if text.base.X < view.MinX || text.base.X > view.MaxX || text.base.Y < view.MinY || text.base.Y > view.MaxY {
			continue
		}
		out.WriteString(`<text x="`)
		number(text.base.X - view.MinX)
		out.WriteString(`" y="`)
		number(view.MaxY - text.base.Y)
		out.WriteString(`" font-size="`)
		number(text.Height * 1.4)
		out.WriteByte('"')
		switch text.anchor {
		case 1:
			out.WriteString(` text-anchor="middle"`)
		case 2:
			out.WriteString(` text-anchor="end"`)
		}
		if math.Abs(text.rotation) > 1e-6 {
			out.WriteString(` transform="rotate(`)
			out.WriteString(strconv.FormatFloat(-text.rotation, 'f', 3, 64))
			out.WriteByte(' ')
			number(text.base.X - view.MinX)
			out.WriteByte(' ')
			number(view.MaxY - text.base.Y)
			out.WriteString(`)"`)
		}
		out.WriteByte('>')
		_ = xml.EscapeText(&out, []byte(text.Value))
		out.WriteString("</text>\n")
	}
	out.WriteString("</g>\n</svg>\n")

	return out.Bytes(), view, nil
}
