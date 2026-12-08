package httpapi

import (
	"encoding/binary"
	"math/bits"
	"net/netip"
	"slices"
)

type addressKind string

const (
	addressKindSubnet   addressKind = "subnet"
	addressKindDevice   addressKind = "device"
	addressKindGateway  addressKind = "gateway"
	addressKindReserved addressKind = "reserved"
	addressKindDHCP     addressKind = "dhcp"
	addressKindFree     addressKind = "free"
)

// addressSpan is an inclusive run of addresses. Spans of a higher priority
// kind win where they overlap, so an address inside the DHCP range that a
// device has counts once, as used.
type addressSpan struct {
	first netip.Addr
	last  netip.Addr
	kind  addressKind
}

type SubnetUsage struct {
	Total    float64 `json:"total" doc:"Usable addresses; an IPv4 subnet up to /30 leaves out its network and broadcast address. Very large IPv6 counts are approximate."`
	Used     float64 `json:"used" doc:"Addresses of devices and the gateway"`
	Reserved float64 `json:"reserved" doc:"Addresses in reserved ranges that nothing uses"`
	DHCP     float64 `json:"dhcp" doc:"Addresses in the DHCP range that nothing uses"`
	Subnets  float64 `json:"subnets" doc:"Addresses in smaller subnets inside this one"`
	Free     float64 `json:"free"`
	Percent  float64 `json:"percent" doc:"Share of usable addresses that are not free, 0–100"`
}

var addressKindPriority = []addressKind{
	addressKindSubnet,
	addressKindDevice,
	addressKindGateway,
	addressKindReserved,
	addressKindDHCP,
}

// prefixBounds returns the first and the last address of a prefix.
func prefixBounds(prefix netip.Prefix) (netip.Addr, netip.Addr) {
	first := prefix.Masked().Addr()

	raw := first.As16()
	hostBits := first.BitLen() - prefix.Bits()
	for i := range hostBits {
		raw[15-i/8] |= 1 << (i % 8)
	}

	last := netip.AddrFrom16(raw)
	if first.Is4() {
		last = last.Unmap()
	}

	return first, last
}

// usableRange is the part of a prefix that hosts can have.
func usableRange(prefix netip.Prefix) (netip.Addr, netip.Addr) {
	first, last := prefixBounds(prefix)
	if first.Is4() && prefix.Bits() <= 30 {
		return first.Next(), last.Prev()
	}

	return first, last
}

// spanSize counts the addresses from first to last, both included.
func spanSize(first, last netip.Addr) float64 {
	a, b := first.As16(), last.As16()
	low, borrow := bits.Sub64(binary.BigEndian.Uint64(b[8:]), binary.BigEndian.Uint64(a[8:]), 0)
	high, _ := bits.Sub64(binary.BigEndian.Uint64(b[:8]), binary.BigEndian.Uint64(a[:8]), borrow)
	low, carry := bits.Add64(low, 1, 0)

	return float64(high+carry)*0x1p64 + float64(low)
}

// layoutSubnet clips the spans to the usable part of the prefix, resolves
// overlaps by kind and fills the gaps with free spans, in address order.
func layoutSubnet(prefix netip.Prefix, spans []addressSpan) ([]addressSpan, SubnetUsage) {
	usableFirst, usableLast := usableRange(prefix)

	var covered []addressSpan
	usage := SubnetUsage{Total: spanSize(usableFirst, usableLast)}

	for _, kind := range addressKindPriority {
		for _, span := range spans {
			if span.kind != kind {
				continue
			}

			first, last := span.first, span.last
			if first.Less(usableFirst) {
				first = usableFirst
			}
			if usableLast.Less(last) {
				last = usableLast
			}
			if last.Less(first) {
				continue
			}

			for _, part := range uncovered(first, last, covered) {
				part.kind = kind
				size := spanSize(part.first, part.last)
				switch kind {
				case addressKindSubnet:
					usage.Subnets += size
				case addressKindDevice, addressKindGateway:
					usage.Used += size
				case addressKindReserved:
					usage.Reserved += size
				case addressKindDHCP:
					usage.DHCP += size
				}
				covered = append(covered, part)
			}

			slices.SortFunc(covered, func(a, b addressSpan) int { return a.first.Compare(b.first) })
		}
	}

	var layout []addressSpan
	for _, free := range uncovered(usableFirst, usableLast, covered) {
		free.kind = addressKindFree
		usage.Free += spanSize(free.first, free.last)
		layout = append(layout, free)
	}

	layout = append(layout, covered...)
	slices.SortFunc(layout, func(a, b addressSpan) int { return a.first.Compare(b.first) })

	if usage.Total > 0 {
		usage.Percent = (usage.Total - usage.Free) / usage.Total * 100
	}

	return layout, usage
}

// uncovered returns the parts of first..last that no span in covered, sorted
// by address and not overlapping, contains.
func uncovered(first, last netip.Addr, covered []addressSpan) []addressSpan {
	var parts []addressSpan

	current := first
	for _, span := range covered {
		if span.last.Less(current) {
			continue
		}
		if last.Less(span.first) {
			break
		}

		if current.Less(span.first) {
			parts = append(parts, addressSpan{first: current, last: span.first.Prev()})
		}

		if !span.last.Less(last) {
			return parts
		}

		current = span.last.Next()
	}

	return append(parts, addressSpan{first: current, last: last})
}
