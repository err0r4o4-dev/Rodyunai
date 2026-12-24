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
	private := http.NewServeMux()
	vehicles.Routes(private)
	location.NewService(pool, vehicles).Routes(private)
	private.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "no such endpoint")
	})

	// Only what is registered here works without login.
	public := http.NewServeMux()
	logins.Routes(public)
	public.Handle("GET /api/health", health(pool, logins, lastFetch))
	public.Handle("/", logins.Require(private))
	return crossOrigin(allowedOrigins, public)
}

// health tells visitors who have not signed in only that the API works.
func health(pool *pgxpool.Pool, logins *auth.Service, lastFetch func() time.Time) http.HandlerFunc {
	type public struct {
		Status string `json:"status"`
	}
	type private struct {
		public
		CollectorLastSuccessAt *time.Time `json:"collectorLastSuccessAt"`
	}
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := pool.Ping(ctx); err != nil {
			slog.Error("health check failed", "error", err)
			httpx.WriteError(w, http.StatusServiceUnavailable, "unavailable", "the service is not ready")
			return
		}
		if signedIn, err := logins.SignedIn(r); err != nil || !signedIn {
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
