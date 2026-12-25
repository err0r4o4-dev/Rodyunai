package main

import (
	"context"
	"log/slog"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/auth"
	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/platform/httpx"
	"rodyunai/backend/internal/vehicle"
)

// newHandler builds the whole API. lastFetch returns the zero time when the collector
// has never succeeded.
func newHandler(pool *pgxpool.Pool, logins *auth.Service, allowedOrigins []string, lastFetch func() time.Time) http.Handler {
	vehicles := vehicle.NewService(pool)
	locations := http.NewServeMux()
	location.NewService(pool, vehicles).Routes(locations)

	owner := http.NewServeMux()
	vehicles.Routes(owner)
	logins.OwnerRoutes(owner)
	owner.Handle("GET /api/vehicles/{id}/latest", locations)
	owner.Handle("GET /api/vehicles/{id}/history", locations)
	owner.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "no such endpoint")
	})

	// Only what is registered here works with the code of a vehicle.
	viewer := http.NewServeMux()
	viewer.Handle("GET /api/vehicles", listShared(vehicles))
	viewer.Handle("GET /api/vehicles/{id}/latest", sharedOnly(locations))
	viewer.Handle("GET /api/vehicles/{id}/history", sharedOnly(locations))
	viewer.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "only the owner may do this")
	})

	// Only what is registered here works without a code.
	public := http.NewServeMux()
	logins.Routes(public)
	public.Handle("GET /api/health", health(pool, logins, lastFetch))
	public.Handle("/", logins.Require(owner, viewer))
	return crossOrigin(allowedOrigins, public)
}

// listShared answers like GET /api/vehicles, with the viewer's vehicle only.
func listShared(vehicles *vehicle.Service) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		v, err := vehicles.Get(r.Context(), auth.VehicleID(r))
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, []vehicle.Vehicle{v})
	})
}

// sharedOnly answers for every other vehicle as if it did not exist.
func sharedOnly(next http.Handler) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		if id := auth.VehicleID(r); id == "" || r.PathValue("id") != id {
			return vehicle.ErrNotFound
		}
		next.ServeHTTP(w, r)
		return nil
	})
}

// health tells everyone but the owner only that the API works.
func health(pool *pgxpool.Pool, logins *auth.Service, lastFetch func() time.Time) http.HandlerFunc {
	type public struct {
		Status string `json:"status"`
	}
	type private struct {
		public
		CollectorLastSuccessAt *time.Time `json:"collectorLastSuccessAt"`
	}
	return func(w http.ResponseWriter, r *http.Request) {
		// Long enough for a database that has to wake up first.
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		if err := pool.Ping(ctx); err != nil {
			slog.Error("health check failed", "error", err)
			httpx.WriteError(w, http.StatusServiceUnavailable, "unavailable", "the service is not ready")
			return
		}
		if !logins.IsOwner(r) {
			_ = httpx.WriteJSON(w, http.StatusOK, public{"ok"})
			return
		}
		body := private{public: public{"ok"}}
		if at := lastFetch().UTC(); !at.IsZero() {
			body.CollectorLastSuccessAt = &at
		}
		_ = httpx.WriteJSON(w, http.StatusOK, body)
	}
}

// crossOrigin lets only the listed websites read responses or change data from a browser.
func crossOrigin(allowed []string, next http.Handler) http.Handler {
	protection := http.NewCrossOriginProtection()
	for _, origin := range allowed {
		if err := protection.AddTrustedOrigin(origin); err != nil {
			slog.Error("ignoring an invalid allowed origin", "origin", origin)
		}
	}
	protection.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusForbidden, "forbidden", "this website may not change data")
	}))
	protected := protection.Handler(next)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		header := w.Header()
		header.Set("Cache-Control", "no-store") // locations are personal data
		header.Set("X-Content-Type-Options", "nosniff")
		header.Set("Vary", "Origin")
		if origin := r.Header.Get("Origin"); slices.Contains(allowed, origin) {
			header.Set("Access-Control-Allow-Origin", origin)
			header.Set("Access-Control-Allow-Credentials", "true") // the session cookie
			if r.Method == http.MethodOptions {
				header.Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE")
				header.Set("Access-Control-Allow-Headers", "Content-Type")
				header.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		protected.ServeHTTP(w, r)
	})
}
