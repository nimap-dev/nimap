// Package labels renders QR labels as PDF, one per page for a label printer or
// laid out on a sheet of A4 labels.
package labels

import (
	"errors"
	"fmt"
	"io"
	"math"
	"strings"

	"github.com/signintech/gopdf"
	"github.com/skip2/go-qrcode"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/gomonobold"
)

// ErrTooSmall means the QR code would come out too fine to scan.
var ErrTooSmall = errors.New("label is too small for its QR code")

// Lengths are in millimeters, font sizes in points.
const (
	a4Width  = 210.0
	a4Height = 297.0

	textPadding = 1.5
	// sheetInset keeps the content off the cut edges, which printers miss by a
	// little when feeding a sheet.
	sheetInset = 1.5

	// A module is one square of the QR code. Below goodModule the code gives up
	// error correction for bigger modules.
	goodModule = 0.3
	minModule  = 0.25

	pointsPerMM = 72 / 25.4
	lineHeight  = 1.2
	minNameSize = 5.0
	maxNameSize = 14.0
	maxCodeSize = 18.0
	// inventoryRatio is the size of the inventory number relative to the code.
	inventoryRatio = 0.6
	nameSizeStep   = 0.5

	nameFont = "name"
	codeFont = "code"
)

type Label struct {
	URL             string
	Name            string
	Code            string
	InventoryNumber string
}

// Sheet is an A4 sheet of labels, centered on the page.
type Sheet struct {
	Columns, Rows int
	Width, Height float64
	ColumnGap     float64
}

var Sheets = map[string]Sheet{
	"3x8-70x37":      {Columns: 3, Rows: 8, Width: 70, Height: 37},
	"3x7-63.5x38.1":  {Columns: 3, Rows: 7, Width: 63.5, Height: 38.1, ColumnGap: 2.5},
	"2x7-99.1x38.1":  {Columns: 2, Rows: 7, Width: 99.1, Height: 38.1, ColumnGap: 2.5},
	"4x10-48.5x25.4": {Columns: 4, Rows: 10, Width: 48.5, Height: 25.4},
	"5x13-38.1x21.2": {Columns: 5, Rows: 13, Width: 38.1, Height: 21.2, ColumnGap: 2.5},
}

// WriteRoll writes one page of the given size per label.
func WriteRoll(w io.Writer, labels []Label, width, height float64) error {
	pdf, err := newPDF(width, height)
	if err != nil {
		return err
	}

	for _, label := range labels {
		pdf.AddPage()
		if err := draw(pdf, label, 0, 0, width, height); err != nil {
			return err
		}
	}

	_, err = pdf.WriteTo(w)
	return err
}

// WriteSheet fills A4 sheets row by row. The first label goes to position
// startAt, counted from 1, so a partly used sheet can be finished.
func WriteSheet(w io.Writer, labels []Label, sheet Sheet, startAt int) error {
	pdf, err := newPDF(a4Width, a4Height)
	if err != nil {
		return err
	}

	columns, rows := float64(sheet.Columns), float64(sheet.Rows)
	left := (a4Width - columns*sheet.Width - (columns-1)*sheet.ColumnGap) / 2
	top := (a4Height - rows*sheet.Height) / 2

	for i, label := range labels {
		position := (startAt - 1 + i) % (sheet.Columns * sheet.Rows)
		if i == 0 || position == 0 {
			pdf.AddPage()
		}

		x := left + float64(position%sheet.Columns)*(sheet.Width+sheet.ColumnGap)
		y := top + float64(position/sheet.Columns)*sheet.Height
		if err := draw(pdf, label, x+sheetInset, y+sheetInset,
			sheet.Width-2*sheetInset, sheet.Height-2*sheetInset); err != nil {
			return err
		}
	}

	_, err = pdf.WriteTo(w)
	return err
}

func newPDF(width, height float64) (*gopdf.GoPdf, error) {
	pdf := &gopdf.GoPdf{}
	pdf.Start(gopdf.Config{
		Unit:     gopdf.UnitMM,
		PageSize: gopdf.Rect{W: width, H: height},
	})

	if err := pdf.AddTTFFontData(nameFont, gobold.TTF); err != nil {
		return nil, fmt.Errorf("loading label font: %w", err)
	}
	if err := pdf.AddTTFFontData(codeFont, gomonobold.TTF); err != nil {
		return nil, fmt.Errorf("loading label font: %w", err)
	}

	return pdf, nil
}

// draw puts the QR code beside the text on a wide label and above it on a
// square or tall one. The code's own quiet zone separates the two.
func draw(pdf *gopdf.GoPdf, label Label, x, y, width, height float64) error {
	if width >= 1.3*height {
		side := math.Min(height, width*0.6)
		if err := drawQR(pdf, label.URL, x, y+(height-side)/2, side); err != nil {
			return err
		}
		return drawText(pdf, label, x+side, y+textPadding, width-side-textPadding, height-2*textPadding)
	}

	side := math.Min(width, height*0.65)
	if err := drawQR(pdf, label.URL, x+(width-side)/2, y, side); err != nil {
		return err
	}
	return drawText(pdf, label, x+textPadding, y+side, width-2*textPadding, height-side-textPadding)
}

func drawQR(pdf *gopdf.GoPdf, url string, x, y, side float64) error {
	var bitmap [][]bool
	var module float64
	for _, level := range []qrcode.RecoveryLevel{qrcode.Medium, qrcode.Low} {
		code, err := qrcode.New(url, level)
		if err != nil {
			return fmt.Errorf("encoding QR code: %w", err)
		}

		bitmap = code.Bitmap()
		module = side / float64(len(bitmap))
		if module >= goodModule {
			break
		}
	}
	if module < minModule {
		return ErrTooSmall
	}

	for row, modules := range bitmap {
		for start := 0; start < len(modules); start++ {
			if !modules[start] {
				continue
			}

			end := start
			for end < len(modules) && modules[end] {
				end++
			}
			// The slight overlap hides seams between rows.
			pdf.RectFromUpperLeftWithStyle(
				x+float64(start)*module, y+float64(row)*module,
				float64(end-start)*module, module*1.02, "F")
			start = end
		}
	}

	return nil
}

// drawText centers the name, the short code and the inventory number in the
// given area. The code and the number are what people type when the QR code
// cannot be read, so they only ever shrink; the name wraps, shrinks and is cut
// as a last resort.
func drawText(pdf *gopdf.GoPdf, label Label, x, y, width, height float64) error {
	maxSize := math.Min(maxCodeSize, height*pointsPerMM*0.4/lineHeight)
	codeSize, err := fitLine(pdf, label.Code, maxSize, width)
	if err != nil {
		return err
	}
	inventorySize, err := fitLine(pdf, label.InventoryNumber, maxSize*inventoryRatio, width)
	if err != nil {
		return err
	}
	codeHeight := codeSize * lineHeight / pointsPerMM
	inventoryHeight := inventorySize * lineHeight / pointsPerMM

	nameSize, lines, err := fitName(pdf, label.Name, width, height-codeHeight-inventoryHeight)
	if err != nil {
		return err
	}
	nameHeight := nameSize * lineHeight / pointsPerMM

	y += (height - codeHeight - inventoryHeight - float64(len(lines))*nameHeight) / 2
	for _, line := range lines {
		pdf.SetXY(x, y)
		if err := pdf.Cell(&gopdf.Rect{W: width, H: nameHeight}, line); err != nil {
			return err
		}
		y += nameHeight
	}

	if err := pdf.SetFont(codeFont, "", codeSize); err != nil {
		return err
	}
	pdf.SetXY(x, y)
	if err := pdf.Cell(&gopdf.Rect{W: width, H: codeHeight}, label.Code); err != nil {
		return err
	}

	if err := pdf.SetFont(codeFont, "", inventorySize); err != nil {
		return err
	}
	pdf.SetXY(x, y+codeHeight)
	return pdf.Cell(&gopdf.Rect{W: width, H: inventoryHeight}, label.InventoryNumber)
}

// fitLine returns the font size, at most maxSize, at which the text fits the
// width on one line in the code font.
func fitLine(pdf *gopdf.GoPdf, text string, maxSize, width float64) (float64, error) {
	if err := pdf.SetFont(codeFont, "", maxSize); err != nil {
		return 0, err
	}
	textWidth, err := pdf.MeasureTextWidth(text)
	if err != nil {
		return 0, err
	}

	return maxSize * math.Min(1, width/textWidth), nil
}

// fitName finds the largest font size at which the name fits without breaking
// a word, and leaves that size set.
func fitName(pdf *gopdf.GoPdf, name string, width, height float64) (float64, []string, error) {
	for size := maxNameSize; ; size -= nameSizeStep {
		if err := pdf.SetFont(nameFont, "", size); err != nil {
			return 0, nil, err
		}

		lines, wordsFit, err := wrapWords(pdf, name, width)
		if err != nil {
			return 0, nil, err
		}

		maxLines := max(1, int(height*pointsPerMM/(size*lineHeight)))
		if wordsFit && len(lines) <= maxLines {
			return size, lines, nil
		}
		if size > minNameSize {
			continue
		}

		if !wordsFit {
			lines, err = pdf.SplitTextWithWordWrap(name, width)
			if err != nil {
				return 0, nil, err
			}
		}
		if len(lines) <= maxLines {
			return size, lines, nil
		}

		last := []rune(lines[maxLines-1])
		for len(last) > 0 {
			lastWidth, err := pdf.MeasureTextWidth(string(last) + "…")
			if err != nil {
				return 0, nil, err
			}
			if lastWidth <= width {
				break
			}
			last = last[:len(last)-1]
		}
		lines[maxLines-1] = strings.TrimSpace(string(last)) + "…"
		return size, lines[:maxLines], nil
	}
}

// wrapWords breaks text into lines at spaces and reports whether every word
// fits on a line of the given width.
func wrapWords(pdf *gopdf.GoPdf, text string, width float64) ([]string, bool, error) {
	var lines []string
	fits := true
	for _, word := range strings.Fields(text) {
		if len(lines) > 0 {
			line := lines[len(lines)-1] + " " + word
			lineWidth, err := pdf.MeasureTextWidth(line)
			if err != nil {
				return nil, false, err
			}
			if lineWidth <= width {
				lines[len(lines)-1] = line
				continue
			}
		}

		wordWidth, err := pdf.MeasureTextWidth(word)
		if err != nil {
			return nil, false, err
		}
		fits = fits && wordWidth <= width
		lines = append(lines, word)
	}

	return lines, fits, nil
}
