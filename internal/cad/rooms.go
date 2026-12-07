package cad

import (
	"errors"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type Room struct {
	Outline []Point
	// Holes are the parts inside the outline that are not the room, such as
	// a column or a shaft its hatch leaves out.
	Holes  [][]Point
	Name   string
	Number string
	// StatedArea is the area in square metres a label of the room states, 0
	// when none does.
	StatedArea float64
}

// MaxRooms is the most rooms one drawing yields.
const MaxRooms = 2000

var ErrTooManyRooms = errors.New("too many closed shapes on the outline layers")

var (
	roomNumbers = []*regexp.Regexp{
		regexp.MustCompile(`^\d+([.\-/]\d+)*[a-zA-Z]?$`),
		regexp.MustCompile(`^[A-Za-z]{0,3}[-.]?\d+([.\-/]\d+)*$`),
		regexp.MustCompile(`^\d[0-9A-Za-z]{0,3}[.\-/]\d+([.\-/]\d+)*[a-zA-Z]?$`),
	}
	roomArea   = regexp.MustCompile(`(?i)^(?:[\p{L}.]{0,8}\s*[:=]\s*)?\d+(?:[.,]\d+)?\s*(?:m2|m²|m\^2)$|^\d+,\d+$`)
	areaNumber = regexp.MustCompile(`\d+(?:[.,]\d+)?`)
)

// Rooms finds the closed outlines on outlineLayers and names and numbers
// each by the texts on labelLayers that lie inside it, the smallest outline
// when they nest. Without labelLayers the outline layers' own texts are used.
// The loops of one hatch make one room: the largest is its outline and those
// inside it its holes. An outline around three or more others with no label
// of its own, such as a whole flat, is left out. Outlines and holes are open
// rings: the last point is not repeated. More than MaxRooms rooms yield
// ErrTooManyRooms.
func (d *Drawing) Rooms(outlineLayers, labelLayers []string) ([]Room, error) {
	if len(outlineLayers) == 0 {
		return nil, nil
	}
	outlineSet := map[string]bool{}
	for _, name := range outlineLayers {
		outlineSet[name] = true
	}
	labelSet := outlineSet
	if len(labelLayers) > 0 {
		labelSet = map[string]bool{}
		for _, name := range labelLayers {
			labelSet[name] = true
		}
	}

	type ring struct {
		points []Point
		box    Rect
		area   float64
	}
	shape := func(points []Point) (ring, bool) {
		points = slices.Clone(points)
		if n := len(points); n > 1 && points[0] == points[n-1] {
			points = points[:n-1]
		}
		if len(points) < 3 {
			return ring{}, false
		}
		box := Rect{math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)}
		for _, p := range points {
			box.MinX, box.MinY = math.Min(box.MinX, p.X), math.Min(box.MinY, p.Y)
			box.MaxX, box.MaxY = math.Max(box.MaxX, p.X), math.Max(box.MaxY, p.Y)
		}
		area := 0.0
		origin := points[0]
		for i := range points {
			a, b := points[i], points[(i+1)%len(points)]
			area += (a.X-origin.X)*(b.Y-origin.Y) - (b.X-origin.X)*(a.Y-origin.Y)
		}
		area = math.Abs(area) / 2
		size := math.Max(box.MaxX-box.MinX, box.MaxY-box.MinY)
		if !(area > size*size*1e-9) {
			return ring{}, false
		}
		return ring{points, box, area}, true
	}
	inside := func(r ring, at Point) bool {
		if at.X < r.box.MinX || at.X > r.box.MaxX || at.Y < r.box.MinY || at.Y > r.box.MaxY {
			return false
		}
		in := false
		for i, j := 0, len(r.points)-1; i < len(r.points); j, i = i, i+1 {
			a, b := r.points[i], r.points[j]
			if (a.Y > at.Y) != (b.Y > at.Y) && at.X < (b.X-a.X)*(at.Y-a.Y)/(b.Y-a.Y)+a.X {
				in = !in
			}
		}
		return in
	}
	centre := func(r ring) Point {
		var c Point
		for _, p := range r.points {
			c.X += p.X
			c.Y += p.Y
		}
		return Point{c.X / float64(len(r.points)), c.Y / float64(len(r.points))}
	}
	within := func(inner, outer Rect) bool {
		tolerance := math.Max(outer.MaxX-outer.MinX, outer.MaxY-outer.MinY) * 1e-6
		return inner.MinX >= outer.MinX-tolerance && inner.MinY >= outer.MinY-tolerance &&
			inner.MaxX <= outer.MaxX+tolerance && inner.MaxY <= outer.MaxY+tolerance
	}

	type candidate struct {
		ring
		order  int
		group  int
		holes  []ring
		labels []Text
		gone   bool
	}
	var candidates []*candidate
	hatches := map[int]bool{}
	loops := map[int][]ring{}
	for _, polyline := range d.Polylines {
		if !polyline.Closed || polyline.Kind == Fill || !outlineSet[polyline.Layer] {
			continue
		}
		r, ok := shape(polyline.Points)
		if !ok {
			continue
		}
		if polyline.Kind == HatchBoundary && polyline.group != 0 {
			if !hatches[polyline.group] {
				hatches[polyline.group] = true
				candidates = append(candidates, &candidate{order: len(candidates), group: polyline.group})
			}
			loops[polyline.group] = append(loops[polyline.group], r)
			continue
		}
		candidates = append(candidates, &candidate{ring: r, order: len(candidates)})
		if len(candidates) > 4*MaxRooms {
			return nil, ErrTooManyRooms
		}
	}
	for _, c := range candidates {
		if c.group == 0 {
			continue
		}
		rings := loops[c.group]
		largest := 0
		for i, r := range rings {
			if r.area > rings[largest].area {
				largest = i
			}
		}
		c.ring = rings[largest]
		for i, r := range rings {
			switch {
			case i == largest:
			case within(r.box, c.box) && inside(c.ring, centre(r)):
				c.holes = append(c.holes, r)
			default:
				candidates = append(candidates, &candidate{ring: r, order: len(candidates)})
			}
		}
	}
	if len(candidates) > 4*MaxRooms {
		return nil, ErrTooManyRooms
	}

	slices.SortFunc(candidates, func(a, b *candidate) int {
		if a.area != b.area {
			if a.area < b.area {
				return -1
			}
			return 1
		}
		return a.order - b.order
	})
	for i, a := range candidates {
		if a.gone {
			continue
		}
		tolerance := math.Max(a.box.MaxX-a.box.MinX, a.box.MaxY-a.box.MinY) * 1e-3
		for _, b := range candidates[i+1:] {
			if b.area > a.area*1.01 {
				break
			}
			if !b.gone &&
				math.Abs(a.box.MinX-b.box.MinX) <= tolerance && math.Abs(a.box.MinY-b.box.MinY) <= tolerance &&
				math.Abs(a.box.MaxX-b.box.MaxX) <= tolerance && math.Abs(a.box.MaxY-b.box.MaxY) <= tolerance {
				b.gone = true
				if len(a.holes) == 0 {
					a.holes = b.holes
				}
			}
		}
	}
	candidates = slices.DeleteFunc(candidates, func(c *candidate) bool { return c.gone })

	for _, text := range d.Texts {
		if !labelSet[text.Layer] {
			continue
		}
		var smallest *candidate
		for _, c := range candidates {
			if smallest != nil && c.area >= smallest.area {
				continue
			}
			if !inside(c.ring, text.At) || slices.ContainsFunc(c.holes, func(hole ring) bool { return inside(hole, text.At) }) {
				continue
			}
			smallest = c
		}
		if smallest != nil {
			smallest.labels = append(smallest.labels, text)
		}
	}

	for i, c := range candidates {
		if len(c.labels) > 0 {
			continue
		}
		contained := 0
		for _, other := range candidates[:i] {
			if within(other.box, c.box) && inside(c.ring, centre(other.ring)) {
				contained++
			}
			if contained >= 3 {
				c.gone = true
				break
			}
		}
	}
	candidates = slices.DeleteFunc(candidates, func(c *candidate) bool { return c.gone })
	if len(candidates) > MaxRooms {
		return nil, ErrTooManyRooms
	}

	slices.SortFunc(candidates, func(a, b *candidate) int { return a.order - b.order })
	rooms := make([]Room, 0, len(candidates))
	for _, c := range candidates {
		room := Room{Outline: c.points}
		for _, hole := range c.holes {
			room.Holes = append(room.Holes, hole.points)
		}
		room.name(c.labels)
		rooms = append(rooms, room)
	}

	return rooms, nil
}

// name sets the room's number, name and stated area from its labels. Block
// attributes are read by their tag (CISLO or NUMBER, NAZEV or NAME, PLOCHA or
// AREA), other texts by how they look.
func (room *Room) name(labels []Text) {
	var names, tagged, numbers []string
	for _, label := range labels {
		value := strings.Join(strings.Fields(label.Value), " ")
		tag := strings.ToUpper(label.tag)
		switch {
		case value == "":
		case strings.Contains(tag, "CISLO") || strings.Contains(tag, "NUMBER") || tag == "NO" || tag == "NUM":
			room.Number = value
		case strings.Contains(tag, "NAZEV") || strings.Contains(tag, "NAME"):
			tagged = append(tagged, value)
		case strings.Contains(tag, "PLOCHA") || strings.Contains(tag, "AREA") || strings.Contains(tag, "VYMERA") ||
			roomArea.MatchString(value):
			if area, err := strconv.ParseFloat(strings.ReplaceAll(areaNumber.FindString(value), ",", "."), 64); err == nil && area > 0 {
				room.StatedArea = area
			}
		case slices.ContainsFunc(roomNumbers, func(pattern *regexp.Regexp) bool { return pattern.MatchString(value) }):
			numbers = append(numbers, value)
		default:
			names = append(names, value)
		}
	}
	if room.Number == "" && len(numbers) > 0 {
		room.Number, numbers = numbers[0], numbers[1:]
	}
	if len(tagged) > 0 {
		names = tagged
	} else {
		names = append(numbers, names...)
	}
	room.Name = strings.Join(names, " ")
}
