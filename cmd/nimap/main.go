package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"time"

	"github.com/danielgtaylor/huma/v2/humacli"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/ridge-sh/kit/dotenv"
	"github.com/ridge-sh/kit/httpx"
	"github.com/ridge-sh/kit/logx"

	"github.com/nimap-dev/nimap/internal/auth"
	"github.com/nimap-dev/nimap/internal/config"
	"github.com/nimap-dev/nimap/internal/db"
	"github.com/nimap-dev/nimap/internal/db/gen"
	"github.com/nimap-dev/nimap/internal/httpapi"
	"github.com/nimap-dev/nimap/internal/media"
)

func main() {
	if err := dotenv.Load(); err != nil {
		fmt.Fprintf(os.Stderr, "reading .env: %v\n", err)
		os.Exit(1)
	}

	cli := humacli.New(func(hooks humacli.Hooks, cfg *config.Config) {
		logger, err := logx.New(os.Stdout, cfg.LogLevel, cfg.LogFormat)
		if err != nil {
			fmt.Fprintf(os.Stderr, "configuration: %v\n", err)
			os.Exit(1)
		}
		slog.SetDefault(logger)

		var (
			pool *pgxpool.Pool
			srv  *http.Server
		)
		background, stopBackground := context.WithCancel(context.Background())

		hooks.OnStart(func() {
			if err := cfg.Validate(); err != nil {
				fmt.Fprintf(os.Stderr, "configuration: %v\n", err)
				os.Exit(1)
			}

			store, err := media.NewStore(cfg.MediaDir)
			if err != nil {
				fatal("media directory unusable", err)
			}
			if !media.RendererAvailable() {
				slog.Warn("mutool not found; PDF, SVG and DXF floor plans cannot be converted")
			}

			ctx := context.Background()

			if cfg.AutoMigrate {
				slog.Info("running migrations")
				migrator, err := db.NewMigrator(cfg.DatabaseURL)
				if err != nil {
					fatal("migrations failed", err)
				}
				err = migrator.Up(ctx)
				migrator.Close()
				if err != nil {
					fatal("migrations failed", err)
				}
			}

			pool, err = db.NewPool(ctx, cfg.DatabaseURL)
			if err != nil {
				fatal("database connection failed", err)
			}

			if cfg.SecurityAuditDays > 0 {
				go auth.PruneSecurityEvents(background, gen.New(pool), cfg.SecurityAuditDays)
			}

			trustedProxies, err := cfg.TrustedProxyList()
			if err != nil {
				fatal("configuration", err)
			}

			sessions := auth.NewSessionManager(pool, cfg.Env == "production")

			router := http.NewServeMux()
			api := http.NewServeMux()
			router.Handle("/api/", auth.ClientMiddleware(trustedProxies)(sessions.LoadAndSave(api)))

			httpx.NewHealth(logger, 5*time.Second, httpx.Check{
				Name: "database",
				Fn: func(ctx context.Context) error {
					_, err := pool.Exec(ctx, "SELECT postgis_lib_version()")
					return err
				},
			}).Register(router)

			// Single sign-on is optional: if discovery fails, nimap still starts
			// and offers only password login.
			var oidcProvider *auth.OIDCProvider
			if cfg.OIDCEnabled() {
				oidcProvider, err = auth.NewOIDCProvider(ctx, auth.OIDCOptions{
					Issuer:         cfg.OIDCIssuer,
					ClientID:       cfg.OIDCClientID,
					ClientSecret:   cfg.OIDCClientSecret,
					RedirectURL:    cfg.OIDCRedirectURL(),
					Name:           cfg.OIDCName,
					Scopes:         cfg.OIDCScopeList(),
					AllowedDomains: cfg.OIDCAllowedDomainList(),
					LinkByEmail:    cfg.OIDCLinkByEmail,
				})
				if err != nil {
					slog.Error("single sign-on disabled", "issuer", cfg.OIDCIssuer, "error", err)
					oidcProvider = nil
				} else {
					slog.Info("single sign-on enabled", "issuer", cfg.OIDCIssuer, "redirect_url", cfg.OIDCRedirectURL())
				}
			}

			httpapi.RegisterOIDC(api, oidcProvider, pool, sessions)
			httpapi.NewAPI(api, config.Version, cfg.ExposeAPIDocs, pool, sessions, store, oidcProvider, cfg.BaseURL, cfg.InventoryPrefix)

			httpapi.RegisterQRLinks(router, cfg.BaseURL)

			httpapi.RegisterFrontend(router)

			srv = &http.Server{
				Addr:              fmt.Sprintf(":%d", cfg.Port),
				Handler:           httpx.Recover(logger)(httpx.Logger(logger, httpx.OnlyPrefix("/api/"))(router)),
				ReadHeaderTimeout: 10 * time.Second,
			}

			slog.Info("listening", "addr", srv.Addr, "version", config.Version)
			if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
				fatal("http server failed", err)
			}
		})

		hooks.OnStop(func() {
			slog.Info("shutting down")

			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()

			stopBackground()
			if srv != nil {
				if err := srv.Shutdown(ctx); err != nil {
					slog.Error("graceful shutdown failed", "err", err)
				}
			}
			if pool != nil {
				pool.Close()
			}

			slog.Info("stopped")
		})
	})

	registerNewUserCommand(cli)
	registerMigrateCommand(cli)
	registerMediaCommand(cli)
	registerOpenAPICommand(cli)

	cli.Run()
}

func fatal(msg string, err error) {
	slog.Error(msg, "err", err)
	os.Exit(1)
}
