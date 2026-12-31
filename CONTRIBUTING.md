# Contributing

Bug reports, ideas and pull requests are welcome.

nimap is in early development and the data model still changes. Open an issue
before starting on a new feature, a schema change or a larger refactoring, so
that the direction is agreed on first. Small fixes can go straight to a pull
request.

Report security vulnerabilities privately, as described in
[SECURITY.md](SECURITY.md), not in a public issue.

## Setup

[Requirements](README.md#requirements) and [Development](README.md#development)
in the README describe how to run the backend and the frontend locally.

Installing the frontend dependencies also installs a pre-commit hook that runs
the checks below:

```bash
pnpm --dir web install
```

## Checks

```bash
make fmt          # format Go and frontend code
make check        # gofmt, vet, build and tests of the backend
make web-check    # lint, formatting, types and build of the frontend
```

CI runs the same checks on every pull request.

## Generated code

Generated code is committed, and CI fails if it is out of date. Do not edit it
by hand. After changing an API handler, an SQL query, a migration or a route,
run:

```bash
make generate
```

It runs three generators, which can also be run separately:

```bash
sqlc generate                     # internal/db/gen from queries and migrations
pnpm --dir web api-generate       # OpenAPI document and the typed API client
pnpm --dir web generate-routes    # web/src/routeTree.gen.ts
```

## Conventions

### Backend

- Migrations in `internal/db/migrations` are numbered in sequence and named by
  what they change. Add a new migration instead of editing a released one.
- Files in `internal/db/queries` contain only the `-- name:` headers sqlc needs,
  no other comments.
- Every API operation has an entry in `internal/httpapi/access_policy_test.go`
  stating who may call it.

### Frontend

- `web/src/components/ui` holds shadcn/ui components. Leave them as they are and
  adjust the styling where they are used.
- Interface texts live in `web/src/locales` and need both an English and a Czech
  version.

### Documentation

A change users or administrators will notice belongs in `docs` as well. English
pages are in `docs/src/content/docs`, their Czech versions in the `cs` folder
next to them. If you do not speak Czech, say so in the pull request.

## Commits and pull requests

- Write the commit message as a single lowercase line saying what the change
  does, without a prefix such as `feat:`.
- Keep a pull request to one topic and describe why the change is needed.
- Add screenshots when the interface changes.

## License

Contributions are accepted under the license of the project,
[AGPL-3.0](LICENSE).
