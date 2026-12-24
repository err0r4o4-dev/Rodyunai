package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"rodyunai/backend/internal/platform/httpx"
)

const sessionCookie = "rodyunai_session"

// Routes registers the endpoints that work without a session.
func (s *Service) Routes(mux *http.ServeMux) {
	mux.Handle("GET /api/session", httpx.Handler(s.handleSession))
	mux.Handle("POST /api/login", httpx.Handler(s.handleLogin))
	mux.Handle("POST /api/logout", httpx.Handler(s.handleLogout))
}

// OwnerRoutes registers the endpoints that manage the codes of vehicles.
func (s *Service) OwnerRoutes(mux *http.ServeMux) {
	const path = " /api/vehicles/{id}/access-code"
	mux.Handle("GET"+path, httpx.Handler(s.handleReadCode))
	mux.Handle("POST"+path, httpx.Handler(s.handleNewCode))
	mux.Handle("DELETE"+path, httpx.Handler(s.handleDeleteCode))
}

type contextKey struct{}

// Require sends the owner and viewers to their own handler and answers 401 to others.
func (s *Service) Require(owner, viewer http.Handler) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		a, err := s.current(r)
		switch {
		case err != nil:
			return err
		case a == nil:
			httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "a code is required")
		case a.owner():
			owner.ServeHTTP(w, r)
		default:
			viewer.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), contextKey{}, a.vehicleID)))
		}
		return nil
	})
}

// VehicleID is the only vehicle a viewer may see. It is empty outside the viewer handler.
func VehicleID(r *http.Request) string {
	id, _ := r.Context().Value(contextKey{}).(string)
	return id
}

// IsOwner tells whether the request has a valid session of the owner.
func (s *Service) IsOwner(r *http.Request) bool {
	a, err := s.current(r)
	return err == nil && a != nil && a.owner()
}

func (s *Service) current(r *http.Request) (*access, error) {
	return s.session(r.Context(), s.readCookie(r))
}

func (s *Service) handleSession(w http.ResponseWriter, r *http.Request) error {
	a, err := s.current(r)
	if err != nil {
		return err
	}
	var role *string
	if a != nil {
		name := "viewer"
		if a.owner() {
			name = "owner"
		}
		role = &name
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]*string{"role": role})
}

func (s *Service) handleLogin(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Code string `json:"code"`
	}
	if err := httpx.ReadJSON(w, r, &body); err != nil {
		return err
	}
	token, err := s.login(r.Context(), body.Code)
	if errors.Is(err, errWrongCode) {
		httpx.WriteError(w, http.StatusUnauthorized, "wrong_code", "the code is wrong or no longer valid")
		return nil
	}
	if err != nil {
		return err
	}
	s.setCookie(w, token, int(sessionLifetime.Seconds()))
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) handleLogout(w http.ResponseWriter, r *http.Request) error {
	if token := s.readCookie(r); token != "" {
		if err := s.endSession(r.Context(), token); err != nil {
			return err
		}
	}
	s.setCookie(w, "", -1)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) handleReadCode(w http.ResponseWriter, r *http.Request) error {
	at, err := s.vehicleCodeCreatedAt(r.Context(), r.PathValue("id"))
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]*time.Time{"createdAt": at})
}

func (s *Service) handleNewCode(w http.ResponseWriter, r *http.Request) error {
	code, err := s.newVehicleCode(r.Context(), r.PathValue("id"))
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, map[string]string{"code": code})
}

func (s *Service) handleDeleteCode(w http.ResponseWriter, r *http.Request) error {
	if err := s.deleteVehicleCode(r.Context(), r.PathValue("id")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) secure() bool { return strings.HasPrefix(s.publicURL, "https://") }

// cookieName has a prefix that stops other hosts from setting the cookie. It needs HTTPS.
func (s *Service) cookieName() string {
	if s.secure() {
		return "__Host-" + sessionCookie
	}
	return sessionCookie
}

func (s *Service) readCookie(r *http.Request) string {
	c, err := r.Cookie(s.cookieName())
	if err != nil {
		return ""
	}
	return c.Value
}

// setCookie deletes the cookie when maxAge is negative.
func (s *Service) setCookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(), Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: s.secure(), SameSite: http.SameSiteLaxMode,
	})
}
