#!/bin/sh
# Prints the licenses of Go and of every module compiled into the binary.
set -eu

section() {
  printf '\n%s\n%s\n%s\n' "$separator" "$1" "$separator"
}

separator=$(printf '%080d' 0 | tr 0 =)

section "Go $(go env GOVERSION)"
echo
cat "$(go env GOROOT)/LICENSE"

modules=$(go list -deps -f '{{with .Module}}{{if not .Main}}{{.Path}} {{.Version}} {{.Dir}}{{end}}{{end}}' ./cmd/nimap | sort -u)

echo "$modules" | while read -r path version dir; do
  files=$(find "$dir" -type f \( -iname 'licen[cs]e*' -o -iname 'copying*' -o -iname 'notice*' \) ! -name '*.go' | sort)
  if [ -z "$files" ]; then
    echo "$path has no license file" >&2
    exit 1
  fi
  section "$path $version"
  echo "$files" | while read -r file; do
    echo
    cat "$file"
  done
done
