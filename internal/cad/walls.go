package cad

import (
	"errors"
	"math"
	"math/bits"
)

const (
	maxWallCells     = 12_000_000
	wallCellsPerSide = 12_000
	// wallGap is how many cells a wall line grows by on each side, closing
	// gaps where lines do not quite meet.
	wallGap      = 2
	minHoleShare = 0.1
)

var ErrWallsTooDense = errors.New("too many lines on the wall layers")

// RoomsBetweenWalls finds the rooms of a drawing that draws only their
// walls: a room is the space around the texts on labelLayers up to the lines
// on wallLayers. A door swing, an arc of about a quarter turn with its centre
// and one end on a door leaf, closes the opening it swings across. The texts
// in one space name one room. A space that reaches outside the walls is left
// out, as is one that only an area label lies in. A hole smaller than 10 % of
// its room, such as a column, is counted as part of the room. More than
// MaxRooms rooms yield ErrTooManyRooms.
func (d *Drawing) RoomsBetweenWalls(wallLayers, labelLayers []string) ([]Room, error) {
	if len(wallLayers) == 0 || len(labelLayers) == 0 {
		return nil, nil
	}
	wallSet := map[string]bool{}
	for _, name := range wallLayers {
		wallSet[name] = true
	}
	labelSet := map[string]bool{}
	for _, name := range labelLayers {
		labelSet[name] = true
	}
	extent, ok := d.Extent(wallLayers)
	if !ok {
		return nil, nil
	}
	width, height := extent.MaxX-extent.MinX, extent.MaxY-extent.MinY
	cell := math.Max(math.Max(width, height)/wallCellsPerSide, math.Sqrt(width*height/maxWallCells))
	if !(cell > 0) || math.IsInf(cell, 0) {
		return nil, nil
	}
	margin := wallGap + 2
	gridW, gridH := int(width/cell)+2*margin+1, int(height/cell)+2*margin+1
	originX, originY := extent.MinX-float64(margin)*cell, extent.MaxY+float64(margin)*cell

	type segment struct{ a, b Point }
	var segments []segment
	var arcs []Polyline
	bucket := cell * 8
	vertices := map[[2]int][]int{}
	for i, polyline := range d.Polylines {
		if !wallSet[polyline.Layer] || polyline.Kind == Fill {
			continue
		}
		if polyline.arc {
			arcs = append(arcs, polyline)
			continue
		}
		points := polyline.Points
		for j, p := range points {
			key := [2]int{int(math.Floor(p.X / bucket)), int(math.Floor(p.Y / bucket))}
			vertices[key] = append(vertices[key], i)
			if j > 0 {
				segments = append(segments, segment{points[j-1], p})
			}
		}
		if polyline.Closed && len(points) > 2 {
			segments = append(segments, segment{points[len(points)-1], points[0]})
		}
	}
	near := func(at Point, tolerance float64) map[int]bool {
		reach := int(tolerance/bucket) + 1
		if reach > 50 {
			return nil
		}
		found := map[int]bool{}
		bx, by := int(math.Floor(at.X/bucket)), int(math.Floor(at.Y/bucket))
		for x := bx - reach; x <= bx+reach; x++ {
			for y := by - reach; y <= by+reach; y++ {
				for _, i := range vertices[[2]int{x, y}] {
					for _, p := range d.Polylines[i].Points {
						if math.Hypot(p.X-at.X, p.Y-at.Y) <= tolerance {
							found[i] = true
							break
						}
					}
				}
			}
		}
		return found
	}
	for _, arc := range arcs {
		points := arc.Points
		a, m, b := points[0], points[len(points)/2], points[len(points)-1]
		door := false
		if det := 2 * (a.X*(m.Y-b.Y) + m.X*(b.Y-a.Y) + b.X*(a.Y-m.Y)); det != 0 {
			centre := Point{
				((a.X*a.X+a.Y*a.Y)*(m.Y-b.Y) + (m.X*m.X+m.Y*m.Y)*(b.Y-a.Y) + (b.X*b.X+b.Y*b.Y)*(a.Y-m.Y)) / det,
				((a.X*a.X+a.Y*a.Y)*(b.X-m.X) + (m.X*m.X+m.Y*m.Y)*(a.X-b.X) + (b.X*b.X+b.Y*b.Y)*(m.X-a.X)) / det,
			}
			radius := math.Hypot(a.X-centre.X, a.Y-centre.Y)
			length := 0.0
			for i := 1; i < len(points); i++ {
				length += math.Hypot(points[i].X-points[i-1].X, points[i].Y-points[i-1].Y)
			}
			if sweep := length / radius; radius > 0 && sweep > math.Pi/3 && sweep < 2*math.Pi/3 {
				tolerance := radius * 0.15
				hinge := near(centre, tolerance)
				for _, end := range []Point{a, b} {
					for i := range near(end, tolerance) {
						door = door || hinge[i]
					}
				}
				if door {
					segments = append(segments, segment{centre, a}, segment{centre, b})
				}
			}
		}
		if !door {
			for i := 1; i < len(points); i++ {
				segments = append(segments, segment{points[i-1], points[i]})
			}
		}
	}

	total := 0.0
	for _, s := range segments {
		total += math.Hypot(s.b.X-s.a.X, s.b.Y-s.a.Y) / cell
	}
	if total > 64*float64(gridW*gridH) {
		return nil, ErrWallsTooDense
	}

	walls := make([]uint8, gridW*gridH)
	for _, s := range segments {
		ax, ay := (s.a.X-originX)/cell, (originY-s.a.Y)/cell
		bx, by := (s.b.X-originX)/cell, (originY-s.b.Y)/cell
		steps := int(math.Ceil(2*math.Max(math.Abs(bx-ax), math.Abs(by-ay)))) + 1
		for i := 0; i <= steps; i++ {
			t := float64(i) / float64(steps)
			x, y := int(math.Floor(ax+(bx-ax)*t)), int(math.Floor(ay+(by-ay)*t))
			if x >= 0 && y >= 0 && x < gridW && y < gridH {
				walls[y*gridW+x] = 1
			}
		}
	}
	grown := make([]uint8, len(walls))
	for y := range gridH {
		row := walls[y*gridW : (y+1)*gridW]
		for x := range gridW {
			if row[x] == 0 {
				continue
			}
			for i := max(x-wallGap, 0); i <= min(x+wallGap, gridW-1); i++ {
				grown[y*gridW+i] = 1
			}
		}
	}
	clear(walls)
	for y := range gridH {
		for x := range gridW {
			if grown[y*gridW+x] == 0 {
				continue
			}
			for i := max(y-wallGap, 0); i <= min(y+wallGap, gridH-1); i++ {
				walls[i*gridW+x] = 1
			}
		}
	}
	grown = nil

	const (
		free    = 0
		wall    = 1
		outside = 2
	)
	cells := make([]uint16, len(walls))
	for i, v := range walls {
		cells[i] = uint16(v)
	}
	walls = nil
	fill := func(x, y int, id uint16) [4]int {
		box := [4]int{x, y, x, y}
		stack := [][2]int{{x, y}}
		for len(stack) > 0 {
			p := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			x, y := p[0], p[1]
			if cells[y*gridW+x] != free {
				continue
			}
			left, right := x, x
			for left > 0 && cells[y*gridW+left-1] == free {
				left--
			}
			for right < gridW-1 && cells[y*gridW+right+1] == free {
				right++
			}
			for i := left; i <= right; i++ {
				cells[y*gridW+i] = id
			}
			box = [4]int{min(box[0], left), min(box[1], y), max(box[2], right), max(box[3], y)}
			for _, next := range [2]int{y - 1, y + 1} {
				if next < 0 || next >= gridH {
					continue
				}
				previous := false
				for i := left; i <= right; i++ {
					open := cells[next*gridW+i] == free
					if open && !previous {
						stack = append(stack, [2]int{i, next})
					}
					previous = open
				}
			}
		}
		return box
	}
	for x := range gridW {
		fill(x, 0, outside)
		fill(x, gridH-1, outside)
	}
	for y := range gridH {
		fill(0, y, outside)
		fill(gridW-1, y, outside)
	}

	type space struct {
		id     uint16
		box    [4]int
		labels []Text
	}
	var spaces []*space
	byID := map[uint16]*space{}
	for _, text := range d.Texts {
		if !labelSet[text.Layer] {
			continue
		}
		gx, gy := int(math.Floor((text.At.X-originX)/cell)), int(math.Floor((originY-text.At.Y)/cell))
		at := -1
		for reach := 0; reach <= wallGap+1 && at < 0; reach++ {
			for y := gy - reach; y <= gy+reach && at < 0; y++ {
				for x := gx - reach; x <= gx+reach; x++ {
					if x >= 0 && y >= 0 && x < gridW && y < gridH && cells[y*gridW+x] != wall {
						at = y*gridW + x
						break
					}
				}
			}
		}
		if at < 0 || cells[at] == outside {
			continue
		}
		if cells[at] == free {
			if len(spaces) >= 4*MaxRooms {
				return nil, ErrTooManyRooms
			}
			s := &space{id: uint16(len(spaces) + 3)}
			s.box = fill(at%gridW, at/gridW, s.id)
			spaces = append(spaces, s)
			byID[s.id] = s
		}
		s := byID[cells[at]]
		s.labels = append(s.labels, text)
	}

	var rooms []Room
	for _, s := range spaces {
		room := Room{}
		room.name(s.labels)
		if room.Number == "" && room.Name == "" {
			continue
		}

		x0, y0 := max(s.box[0]-wallGap-1, 0), max(s.box[1]-wallGap-1, 0)
		x1, y1 := min(s.box[2]+wallGap+1, gridW-1), min(s.box[3]+wallGap+1, gridH-1)
		w, h := x1-x0+1, y1-y0+1
		mask := make([]uint8, w*h)
		for y := range h {
			for x := range w {
				if cells[(y0+y)*gridW+x0+x] == s.id {
					mask[y*w+x] = 1
				}
			}
		}
		for range wallGap {
			next := make([]uint8, len(mask))
			copy(next, mask)
			for y := range h {
				for x := range w {
					if mask[y*w+x] != 0 || cells[(y0+y)*gridW+x0+x] != wall {
						continue
					}
				neighbours:
					for ny := max(y-1, 0); ny <= min(y+1, h-1); ny++ {
						for nx := max(x-1, 0); nx <= min(x+1, w-1); nx++ {
							if mask[ny*w+nx] != 0 {
								next[y*w+x] = 1
								break neighbours
							}
						}
					}
				}
			}
			mask = next
		}

		var outer []Point
		var outerArea float64
		var holes [][]Point
		var holeAreas []float64
		for _, ring := range traceRings(mask, w, h) {
			points := simplifyRing(ring, 0.75)
			if len(points) < 3 {
				continue
			}
			area := 0.0
			for i := range points {
				a, b := points[i], points[(i+1)%len(points)]
				area += a.X*b.Y - b.X*a.Y
			}
			area /= 2
			for i, p := range points {
				points[i] = Point{originX + float64(x0)*cell + p.X*cell, originY - float64(y0)*cell - p.Y*cell}
			}
			// Traced with the room on the right in cell rows that run down,
			// an outline turns clockwise there and a hole counterclockwise.
			if area > 0 {
				if area > outerArea {
					outer, outerArea = points, area
				}
				continue
			}
			holes = append(holes, points)
			holeAreas = append(holeAreas, -area)
		}
		if outer == nil {
			continue
		}
		room.Outline = outer
		for i, hole := range holes {
			if holeAreas[i] >= outerArea*minHoleShare && holeAreas[i] < outerArea {
				room.Holes = append(room.Holes, hole)
			}
		}
		rooms = append(rooms, room)
		if len(rooms) > MaxRooms {
			return nil, ErrTooManyRooms
		}
	}

	return rooms, nil
}

// traceRings follows the edges between the set and unset cells of mask, w
// cells wide, into rings of cell corners, keeping the set cells on the
// right. Cells that only touch at a corner stay apart.
func traceRings(mask []uint8, w, h int) [][]Point {
	set := func(x, y int) bool { return x >= 0 && y >= 0 && x < w && y < h && mask[y*w+x] != 0 }
	stride := w + 1
	edges := make([]uint8, stride*(h+1))
	for y := range h {
		for x := range w {
			if !set(x, y) {
				continue
			}
			if !set(x, y-1) {
				edges[y*stride+x] |= 1 << 0
			}
			if !set(x+1, y) {
				edges[y*stride+x+1] |= 1 << 1
			}
			if !set(x, y+1) {
				edges[(y+1)*stride+x+1] |= 1 << 2
			}
			if !set(x-1, y) {
				edges[(y+1)*stride+x] |= 1 << 3
			}
		}
	}
	dx, dy := [4]int{1, 0, -1, 0}, [4]int{0, 1, 0, -1}
	var rings [][]Point
	for start := range edges {
		for edges[start] != 0 {
			x, y := start%stride, start/stride
			direction := bits.TrailingZeros8(edges[start])
			heading := -1
			var ring []Point
			for {
				at := y*stride + x
				if heading >= 0 {
					direction = -1
					for _, turn := range [3]int{(heading + 1) % 4, heading, (heading + 3) % 4} {
						if edges[at]&(1<<turn) != 0 {
							direction = turn
							break
						}
					}
					if direction < 0 {
						break
					}
				}
				edges[at] &^= 1 << direction
				if direction != heading {
					ring = append(ring, Point{float64(x), float64(y)})
				}
				x, y, heading = x+dx[direction], y+dy[direction], direction
				if y*stride+x == start {
					break
				}
			}
			rings = append(rings, ring)
		}
	}
	return rings
}

// simplifyRing drops the corners of a closed ring that lie within tolerance
// of the line through their neighbours that are kept, turning the stairs of
// traced cells into straight edges.
func simplifyRing(ring []Point, tolerance float64) []Point {
	n := len(ring)
	if n < 4 {
		return ring
	}
	far := 0
	for i, p := range ring {
		if math.Hypot(p.X-ring[0].X, p.Y-ring[0].Y) > math.Hypot(ring[far].X-ring[0].X, ring[far].Y-ring[0].Y) {
			far = i
		}
	}
	keep := make([]bool, n)
	keep[0], keep[far] = true, true
	stack := [][2]int{{0, far}, {far, n}}
	for len(stack) > 0 {
		span := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		a, b := ring[span[0]], ring[span[1]%n]
		length := math.Hypot(b.X-a.X, b.Y-a.Y)
		worst, at := tolerance, -1
		for i := span[0] + 1; i < span[1]; i++ {
			p := ring[i]
			distance := math.Hypot(p.X-a.X, p.Y-a.Y)
			if length > 0 {
				distance = math.Abs((b.X-a.X)*(a.Y-p.Y)-(a.X-p.X)*(b.Y-a.Y)) / length
			}
			if distance > worst {
				worst, at = distance, i
			}
		}
		if at >= 0 {
			keep[at] = true
			stack = append(stack, [2]int{span[0], at}, [2]int{at, span[1]})
		}
	}
	var points []Point
	for i, p := range ring {
		if keep[i] {
			points = append(points, p)
		}
	}
	return points
}
