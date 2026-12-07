package cad

import (
	"bytes"
	"encoding/binary"
	"slices"
	"strconv"

	"github.com/yofu/dxf/format"
)

// countsHold reports whether the counts in data that the DXF library loops
// or allocates by are matched by the pairs that follow: every item of an
// LWPOLYLINE, HATCH, MPOLYGON, MLINE or MESH takes at least one pair, so the
// counts of one object cannot add up to more pairs than it has. A damaged
// file could otherwise make the library loop or allocate without end.
func countsHold(data []byte) bool {
	counts := map[string][]int{
		"LWPOLYLINE": {90},
		"HATCH":      {91, 93, 78, 79, 98, 453, 95, 96, 97},
		"MPOLYGON":   {91, 93, 78, 79, 98, 453, 95, 96, 97},
		"MLINE":      {74, 75},
		"MESH":       {92, 93, 94, 95},
	}

	object := ""
	var pairs, total, vertices, largest int64
	held := true
	pair := func(code int, value []byte) {
		if code == 0 {
			if total > pairs || largest > pairs || (object == "LWPOLYLINE" && total > vertices) {
				held = false
			}
			object = string(bytes.TrimSpace(value))
			pairs, total, vertices, largest = 0, 0, 0, 0
			return
		}
		codes, ok := counts[object]
		if !ok {
			return
		}
		pairs++
		if code == 10 {
			vertices++
		}
		isCount := slices.Contains(codes, code)
		if !isCount && (object != "MESH" || code != 90) {
			return
		}
		v, err := strconv.ParseInt(string(bytes.TrimSpace(value)), 10, 64)
		switch {
		case err != nil || v < 0:
		case v > int64(len(data)):
			held = false
		case isCount:
			total += v
		default:
			largest = max(largest, v)
		}
	}

	sentinel := []byte(format.BinarySentinel)
	if !bytes.HasPrefix(data, sentinel) {
		for len(data) > 0 && held {
			end := bytes.IndexByte(data, '\n')
			if end < 0 {
				break
			}
			codeLine := data[:end]
			data = data[end+1:]
			end = bytes.IndexByte(data, '\n')
			if end < 0 {
				end = len(data)
			}
			value := bytes.TrimRight(data[:end], "\r")
			data = data[min(end+1, len(data)):]
			code, err := strconv.Atoi(string(bytes.TrimSpace(bytes.TrimPrefix(codeLine, []byte("\ufeff")))))
			if err == nil {
				pair(code, value)
			}
		}
		pair(0, nil)
		return held
	}

	data = data[len(sentinel):]
	twoByte := len(data) < 2 || data[1] == 0
	for len(data) > 0 && held {
		var code int
		switch {
		case twoByte && len(data) >= 2:
			code, data = int(binary.LittleEndian.Uint16(data)), data[2:]
		case twoByte:
			return held
		case data[0] == 255 && len(data) >= 3:
			code, data = int(int16(binary.LittleEndian.Uint16(data[1:]))), data[3:]
		case data[0] == 255:
			return held
		default:
			code, data = int(data[0]), data[1:]
		}
		size := 0
		var value []byte
		switch format.GroupCodeType(code) {
		case format.TypeDouble, format.TypeInt64:
			size = 8
		case format.TypeInt16:
			size = 2
			if len(data) >= 2 {
				value = strconv.AppendInt(nil, int64(int16(binary.LittleEndian.Uint16(data))), 10)
			}
		case format.TypeInt32:
			size = 4
			if len(data) >= 4 {
				value = strconv.AppendInt(nil, int64(int32(binary.LittleEndian.Uint32(data))), 10)
			}
		case format.TypeBool:
			size = 1
		case format.TypeBinary:
			if len(data) > 0 {
				size = 1 + int(data[0])
			}
		default:
			size = bytes.IndexByte(data, 0) + 1
			if size == 0 {
				size = len(data)
			}
			value = data[:max(size-1, 0)]
		}
		if size > len(data) {
			break
		}
		pair(code, value)
		data = data[size:]
	}
	pair(0, nil)
	return held
}
