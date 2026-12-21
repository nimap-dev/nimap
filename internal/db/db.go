package db

import (
	"context"
	"embed"
	"io/fs"
	"time"

	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ridge-sh/kit/dbx"
)

// Actor is who a request writes as. The audit triggers read it from the
// connection, where the pool puts it before lending the connection out.
type Actor struct {
	RequestID uuid.UUID
	UserID    uuid.UUID
	APIKeyID  uuid.UUID
}

type actorKey struct{}

// WithActor returns ctx carrying actor, so queries run with it are recorded in
// the audit log as its changes.
func WithActor(ctx context.Context, actor Actor) context.Context {
	return context.WithValue(ctx, actorKey{}, actor)
}

func NewPool(ctx context.Context, url string) (*pgxpool.Pool, error) {
	config, err := dbx.ParseURL(url)
	if err != nil {
		return nil, err
	}

	config.MaxConns = 25
	config.MinConns = 5
	config.MaxConnIdleTime = 15 * time.Minute
	config.MaxConnLifetime = 1 * time.Hour
	config.Configure = func(pool *pgxpool.Config) {
		pool.HealthCheckPeriod = 30 * time.Second

		pool.PrepareConn = func(ctx context.Context, conn *pgx.Conn) (bool, error) {
			actor, _ := ctx.Value(actorKey{}).(Actor)
			data := conn.PgConn().CustomData()
			if current, _ := data["actor"].(Actor); current == actor {
				return true, nil
			}

			setting := func(id uuid.UUID) string {
				if id == uuid.Nil() {
					return ""
				}
				return id.String()
			}

			_, err := conn.Exec(ctx,
				`SELECT set_config('nimap.request_id', $1, false),
				        set_config('nimap.user_id', $2, false),
				        set_config('nimap.api_key_id', $3, false)`,
				setting(actor.RequestID), setting(actor.UserID), setting(actor.APIKeyID),
			)
			if err != nil {
				return false, err
			}

			data["actor"] = actor
			return true, nil
		}
	}

	return dbx.Connect(ctx, config)
}

//go:embed migrations/*.sql
var migrationsFS embed.FS

// NewMigrator opens a migrator for the migrations embedded in this binary.
// The caller must Close it.
func NewMigrator(url string) (*dbx.Migrator, error) {
	cfg, err := dbx.ParseURL(url)
	if err != nil {
		return nil, err
	}

	migrations, err := fs.Sub(migrationsFS, "migrations")
	if err != nil {
		return nil, err
	}

	return dbx.NewMigrator(cfg, migrations, nil)
}
