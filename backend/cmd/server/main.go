// Command server runs the RodYuNai API.
//
//	server              run the API
//	server link-tag     attach a tag to a vehicle
//	server new-owner-code  replace the owner's code and show it once
//	server healthcheck  exit 0 when the API on this machine answers
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/auth"
	"rodyunai/backend/internal/collector"
	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/platform/config"
	"rodyunai/backend/internal/platform/database"
	"rodyunai/backend/internal/vehicle"
	"rodyunai/backend/migrations"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		slog.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) == 0 {
		return serve(ctx)
	}
	switch args[0] {
	case "link-tag":
		return linkTag(ctx, args[1:])
	case "new-owner-code":
		return newOwnerCode(ctx)
	case "healthcheck":
		return healthcheck(ctx)
	default:
		return fmt.Errorf("unknown command %q", args[0])
	}
}

func openDatabase(ctx context.Context) (config.Config, *pgxpool.Pool, error) {
	c, err := config.Load()
	if err != nil {
		return c, nil, err
	}
	pool, err := database.Open(ctx, c.DatabaseURL, c.DatabasePassword)
	return c, pool, err
}

func serve(ctx context.Context) error {
	c, pool, err := openDatabase(ctx)
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := database.Migrate(ctx, pool, migrations.Files); err != nil {
		return err
	}
	vehicles := vehicle.NewService(pool)
	locations := location.NewService(pool, vehicles)
	logins := auth.New(pool, c.PublicURL, vehicles)
	go deleteExpiredDaily(ctx, locations, logins)

	reports := collector.New(c.HaystackURL, c.TagKeys, vehicles, locations)
	if c.HaystackURL == "" {
		slog.Info("the collector is off")
	} else {
		go reports.Run(ctx)
	}
	server := &http.Server{
		Addr:              c.HTTPAddr,
		Handler:           newHandler(pool, logins, c.AllowedOrigins, reports.LastSuccess),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       time.Minute,
	}
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	slog.Info("API started", "address", c.HTTPAddr)

	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdown)
}

func deleteExpiredDaily(ctx context.Context, locations *location.Service, logins *auth.Service) {
	ticker := time.NewTicker(24 * time.Hour)
	defer ticker.Stop()
	for {
		if deleted, err := locations.DeleteExpired(ctx, time.Now()); err != nil {
			slog.Error("could not delete expired locations", "error", err)
		} else if deleted > 0 {
			slog.Info("deleted expired locations", "count", deleted)
		}
		if _, err := logins.DeleteExpired(ctx); err != nil {
			slog.Error("could not delete expired sessions", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func linkTag(ctx context.Context, args []string) error {
	flags := flag.NewFlagSet("link-tag", flag.ContinueOnError)
	vehicleID := flags.String("vehicle", "", "vehicle id from GET /api/vehicles")
	source := flags.String("source", "apple", "apple or google")
	keyRef := flags.String("key-ref", "", "name of the key, not the key itself")
	if err := flags.Parse(args); err != nil {
		return err
	}
	c, pool, err := openDatabase(ctx)
	if err != nil {
		return err
	}
	defer pool.Close()
	// Linking replaces the tag that works now, so a wrong name must stop here.
	if *source == "apple" {
		if err := collector.CheckKey(c.TagKeys, *keyRef); err != nil {
			return fmt.Errorf("nothing was changed: %w", err)
		}
	}
	if err := vehicle.NewService(pool).LinkTag(ctx, *vehicleID, *source, *keyRef); err != nil {
		return err
	}
	fmt.Println("tag linked")
	return nil
}

// newOwnerCode shows the code on standard output, which is not part of the server's log.
func newOwnerCode(ctx context.Context) error {
	c, pool, err := openDatabase(ctx)
	if err != nil {
		return err
	}
	defer pool.Close()
	code, err := auth.New(pool, c.PublicURL, vehicle.NewService(pool)).NewOwnerCode(ctx)
	if err != nil {
		return err
	}
	fmt.Println("Owner code: " + code)
	fmt.Println("It is shown only once. The previous owner code no longer works.")
	return nil
}

// healthcheck does not touch the database: it runs every few seconds, and a database that
// is billed by use would never sleep. GET /api/health is the check that includes it.
func healthcheck(ctx context.Context) error {
	_, port, err := net.SplitHostPort(config.HTTPAddr())
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/api/session", nil)
	if err != nil {
		return err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return errors.New("the API is not healthy")
	}
	return nil
}
