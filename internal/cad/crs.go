package cad

type CRS int

const (
	CRSLocal CRS = iota
	// CRSKrovak is S-JTSK / Krovak East North (EPSG:5514) as it is.
	CRSKrovak
	// CRSKrovakPositive is S-JTSK with the signs of both axes dropped.
	CRSKrovakPositive
)

// DetectCRS tells by the extent in metres whether a drawing lies in the
// Czech Republic in S-JTSK coordinates.
func DetectCRS(extent Rect, metresPerUnit float64) CRS {
	minX, minY := extent.MinX*metresPerUnit, extent.MinY*metresPerUnit
	maxX, maxY := extent.MaxX*metresPerUnit, extent.MaxY*metresPerUnit
	if metresPerUnit < 0 {
		minX, maxX = maxX, minX
		minY, maxY = maxY, minY
	}
	switch {
	case minX >= -905000 && maxX <= -430000 && minY >= -1230000 && maxY <= -935000:
		return CRSKrovak
	case minX >= 430000 && maxX <= 905000 && minY >= 935000 && maxY <= 1230000:
		return CRSKrovakPositive
	}
	return CRSLocal
}

// Transform maps pixels of a raster drawn from a viewBox to drawing units,
// with the origin at the raster's top left corner: x grows by UnitsPerPixel
// to the right and y shrinks by it downwards.
type Transform struct {
	OriginX, OriginY, UnitsPerPixel float64
}
