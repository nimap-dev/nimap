package media

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"image"
	"io"
)

const orientationTag = 0x0112

// jpegOrientation reads the EXIF orientation of a JPEG, 1 to 8. Phones store a
// portrait photo as a landscape one with a note on how to turn it, which
// image.Decode ignores. Anything without a readable note counts as upright.
func jpegOrientation(r io.Reader) int {
	reader := bufio.NewReader(r)

	var marker [2]byte
	if _, err := io.ReadFull(reader, marker[:]); err != nil || marker != [2]byte{0xFF, 0xD8} {
		return 1
	}

	for {
		var header [4]byte
		if _, err := io.ReadFull(reader, header[:]); err != nil || header[0] != 0xFF || header[1] == 0xDA {
			return 1
		}

		size := int(binary.BigEndian.Uint16(header[2:])) - 2
		if size < 0 {
			return 1
		}
		if header[1] != 0xE1 {
			if _, err := reader.Discard(size); err != nil {
				return 1
			}
			continue
		}

		segment := make([]byte, size)
		if _, err := io.ReadFull(reader, segment); err != nil {
			return 1
		}
		if tiff, ok := bytes.CutPrefix(segment, []byte("Exif\x00\x00")); ok {
			return tiffOrientation(tiff)
		}
	}
}

func tiffOrientation(tiff []byte) int {
	if len(tiff) < 8 {
		return 1
	}

	var order binary.ByteOrder
	switch string(tiff[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}

	start := int64(order.Uint32(tiff[4:]))
	if start+2 > int64(len(tiff)) {
		return 1
	}

	entries := tiff[start+2:]
	for range order.Uint16(tiff[start:]) {
		if len(entries) < 12 {
			return 1
		}
		if order.Uint16(entries) == orientationTag {
			if value := int(order.Uint16(entries[8:])); value >= 1 && value <= 8 {
				return value
			}
			return 1
		}
		entries = entries[12:]
	}

	return 1
}

// upright turns and mirrors an image the way its EXIF orientation says.
func upright(source image.Image, orientation int) image.Image {
	if orientation == 1 {
		return source
	}

	bounds := source.Bounds()
	width, height := bounds.Dx(), bounds.Dy()

	target := image.NewRGBA(image.Rect(0, 0, width, height))
	if orientation >= 5 {
		target = image.NewRGBA(image.Rect(0, 0, height, width))
	}

	for y := range height {
		for x := range width {
			var tx, ty int
			switch orientation {
			case 2:
				tx, ty = width-1-x, y
			case 3:
				tx, ty = width-1-x, height-1-y
			case 4:
				tx, ty = x, height-1-y
			case 5:
				tx, ty = y, x
			case 6:
				tx, ty = height-1-y, x
			case 7:
				tx, ty = height-1-y, width-1-x
			case 8:
				tx, ty = y, width-1-x
			}
			target.Set(tx, ty, source.At(bounds.Min.X+x, bounds.Min.Y+y))
		}
	}

	return target
}
