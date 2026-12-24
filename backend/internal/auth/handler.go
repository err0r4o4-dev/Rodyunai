package auth

import (
	"errors"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"rodyunai/backend/internal/platform/httpx"
)

const (
	sessionCookie = "rodyunai_session"
	attemptCookie = "rodyunai_google"
)

// Routes registers the endpoints that work without a session.
func (s *Service) Routes(mux *http.ServeMux) {
	mux.Handle("GET /api/session", httpx.Handler(s.handleSession))
	mux.Handle("POST /api/login", httpx.Handler(s.handleLogin))
	mux.Handle("POST /api/logout", httpx.Handler(s.handleLogout))
	mux.HandleFunc("GET /api/auth/google", s.handleGoogle)
	mux.HandleFunc("GET "+callbackPath, s.handleGoogleCallback)
}

// Require answers 401 unless the request has a valid session.
func (s *Service) Require(next http.Handler) http.Handler {
	return httpx.Handler(func(w http.ResponseWriter, r *http.Request) error {
		signedIn, err := s.SignedIn(r)
		if err != nil {
			return err
		}
		if !signedIn {
			httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "login is required")
			return nil
		}
		next.ServeHTTP(w, r)
		return nil
	})
}

// SignedIn tells whether the request has a valid session.
func (s *Service) SignedIn(r *http.Request) (bool, error) {
	return s.validSession(r.Context(), s.readCookie(r, sessionCookie))
}

func (s *Service) handleSession(w http.ResponseWriter, r *http.Request) error {
	signedIn, err := s.SignedIn(r)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, map[string]bool{
		"authenticated": signedIn, "googleEnabled": s.google.enabled(),
	})
}

func (s *Service) handleLogin(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Password string `json:"password"`
	}
	if err := httpx.ReadJSON(w, r, &body); err != nil {
		return err
	}
	token, err := s.login(r.Context(), body.Password)
	var blocked blockedError
	switch {
	case errors.As(err, &blocked):
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(blocked.wait.Seconds()))))
		httpx.WriteError(w, http.StatusTooManyRequests, "too_many_attempts", "wait before the next attempt")
		return nil
	case errors.Is(err, errWrongPassword):
		httpx.WriteError(w, http.StatusUnauthorized, "wrong_password", "the password is wrong")
		return nil
	case err != nil:
		return err
	}
	s.setCookie(w, sessionCookie, token, sessionLifetime)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) handleLogout(w http.ResponseWriter, r *http.Request) error {
	if token := s.readCookie(r, sessionCookie); token != "" {
		if err := s.endSession(r.Context(), token); err != nil {
			return err
		}
	}
	s.setCookie(w, sessionCookie, "", -1)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Service) handleGoogle(w http.ResponseWriter, r *http.Request) {
	if !s.google.enabled() {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "Google login is off")
		return
	}
	a := newAttempt()
	s.setCookie(w, attemptCookie, a.String(), attemptLifetime)
	http.Redirect(w, r, s.googleURL(a), http.StatusFound)
}

func (s *Service) handleGoogleCallback(w http.ResponseWriter, r *http.Request) {
	if !s.google.enabled() {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "Google login is off")
		return
	}
	s.setCookie(w, attemptCookie, "", -1) // an attempt works once
	token, err := "", errors.New("the browser did not start this login")
	if a, ok := parseAttempt(s.readCookie(r, attemptCookie)); ok {
		token, err = s.googleLogin(r.Context(), a, r.URL.Query())
	}
	if err != nil {
		slog.Warn("Google login failed", "error", err)
		http.Redirect(w, r, s.webURL+"/?login=failed", http.StatusFound)
		return
	}
	s.setCookie(w, sessionCookie, token, sessionLifetime)
	http.Redirect(w, r, s.webURL+"/", http.StatusFound)
}

func (s *Service) secure() bool { return strings.HasPrefix(s.publicURL, "https://") }

// cookieName adds a prefix that stops other hosts from setting the cookie. It needs HTTPS.
func (s *Service) cookieName(name string) string {
	if s.secure() {
		return "__Host-" + name
	}
	return name
}

func (s *Service) readCookie(r *http.Request, name string) string {
	c, err := r.Cookie(s.cookieName(name))
	if err != nil {
		return ""
	}
	return c.Value
}

// setCookie deletes the cookie when the lifetime is negative.
func (s *Service) setCookie(w http.ResponseWriter, name, value string, lifetime time.Duration) {
	maxAge := int(lifetime.Seconds())
	if lifetime < 0 {
		maxAge = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: s.cookieName(name), Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: s.secure(),
		// Lax, because the browser arrives at the callback from Google.
		SameSite: http.SameSiteLaxMode,
	})
}
