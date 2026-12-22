package utils

import "github.com/ridge-sh/kit/slicex"

// EnumFilter turns an optional list query parameter into the array argument the
// list queries take: nil, which filters nothing, when no value was given.
func EnumFilter[T ~string](values []T) []string {
	if len(values) == 0 {
		return nil
	}

	return slicex.Map(values, func(value T) string { return string(value) })
}
