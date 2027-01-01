# nimap

[![ci](https://github.com/nimap-dev/nimap/actions/workflows/ci.yml/badge.svg)](https://github.com/nimap-dev/nimap/actions/workflows/ci.yml)
[![go](https://img.shields.io/github/go-mod/go-version/nimap-dev/nimap)](go.mod)
[![license](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![docs](https://img.shields.io/badge/docs-nimap--dev.github.io%2Fnimap-blue)](https://nimap-dev.github.io/nimap/)

nimap is a map-oriented system for documenting physical network and technical
infrastructure. The goal is to answer two questions: where a device physically
is, and which route the cable to it takes.

## Documentation

User and administrator documentation is at
**[nimap-dev.github.io/nimap](https://nimap-dev.github.io/nimap/)**:

- [Installation](https://nimap-dev.github.io/nimap/admin/installation/): running
  nimap with Docker Compose and creating the first administrator
- [Configuration](https://nimap-dev.github.io/nimap/reference/configuration/):
  all `SERVICE_*` environment variables

## Status

> Early development. The data model still changes between releases, so pin the
> image to a specific version and back up before updating.

Implemented so far:

- geographic map as the entry screen with locations and buildings, address search
- floors and rooms, floor plans from images, PDF, SVG and DXF drawings placed on
  the map, rooms imported from DXF
- manufacturers, device models and devices with generated codes and inventory
  numbers, tags, file attachments and lifecycle statuses
- device placement on floors, in rooms and in logical locations such as storage,
  with its history
- new devices from photos: codes and label text are read in the browser
- QR labels for devices and a scanner in the app
- VLANs and IPv4/IPv6 subnets with their usage
- search across all records, map and floor layers and filters
- history of every change, and a security audit of logins and accounts
- user accounts with viewer, editor and admin roles, single sign-on through
  OpenID Connect
- REST API with a generated OpenAPI document and personal API keys, optionally
  read-only

Ports, cables and their routes, and import and export are not there yet.

## Stack

Go backend (huma, pgx, sqlc, goose, ridge-sh/kit) on PostgreSQL with PostGIS.
React frontend (Vite, TanStack Router and Query, MapLibre, Tailwind) built into
the binary as embedded assets, so the deployment is a single container.

## Layout

| Path               | Contains                                            |
| ------------------ | --------------------------------------------------- |
| `cmd/nimap`        | binary: server, `new-user`, `migrate` and `openapi` |
| `internal/httpapi` | HTTP handlers, one file per resource                |
| `internal/db`      | migrations, sqlc queries and generated code         |
| `internal/auth`    | sessions, single sign-on, roles and permissions     |
| `internal/config`  | configuration struct                                |
| `internal/cad`     | DXF drawings: floor plans and rooms                 |
| `internal/labels`  | QR label PDFs                                       |
| `internal/media`   | uploaded files, thumbnails and plan conversion      |
| `docs`             | user and administrator documentation                |
| `static`           | embedded frontend build                             |
| `web/src`          | frontend: routes, components, generated API client  |

## Requirements

PostgreSQL 18 with PostGIS. 18 is a hard minimum: the schema uses the built-in
`uuidv7()` function, which older versions do not have. The compose file uses
`postgis/postgis:18-3.6-alpine`.

Building from source additionally needs Go 1.27 and Node 26 with pnpm.
Converting PDF, SVG and DXF floor plans needs `mutool` from MuPDF on the `PATH`
(`mupdf-tools`); the Docker image includes it.

## Development

See [Requirements](#requirements) for versions. `goose` and `sqlc` are only
needed when working on migrations or queries.

```bash
cp .env.example .env
docker compose up -d db
make run
```

`static/dist` holds a committed placeholder page, which the binary embeds, so
the backend runs without building the frontend first. The Docker build replaces
it with the real one.

The frontend runs on its own with hot reload and proxies `/api` to port 8080:

```bash
pnpm --dir web install
pnpm --dir web dev
```

The dev frontend is on http://localhost:3000.

## Migrations

Migrations are embedded in the binary and run on startup unless
`SERVICE_AUTO_MIGRATE=false`. To drive them by hand, in a container as well as
locally:

```bash
nimap migrate up
nimap migrate status
nimap migrate down      # rolls back one migration
```

`migrate down` asks for confirmation when `SERVICE_ENV=production`; `--yes`
skips the prompt for non-interactive use.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for checks, generated code and
conventions. Report security vulnerabilities as described in
[SECURITY.md](SECURITY.md).

## License

AGPL-3.0. See [LICENSE](LICENSE).

Licenses of the bundled third-party software are collected during the build and
served by nimap at `/third-party-licenses.txt`, linked from the user menu. The
Docker image also contains MuPDF, licensed under AGPL-3.0, as a package of Alpine
Linux.
