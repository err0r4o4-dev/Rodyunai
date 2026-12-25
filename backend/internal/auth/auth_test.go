package auth

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"rodyunai/backend/internal/platform/apperr"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
)

type site struct {
	t        *testing.T
	service  *Service
	vehicles *vehicle.Service
	handler  http.Handler
}

func newSite(t *testing.T, publicURL string) *site {
	t.Helper()
	pool := dbtest.New(t)
	s := &site{t: t, vehicles: vehicle.NewService(pool)}
	s.service = New(pool, publicURL, s.vehicles)
	answer := func(text string) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write([]byte(text + VehicleID(r)))
		})
	}
	mux := http.NewServeMux()
	s.service.Routes(mux)
	mux.Handle("/", s.service.Require(answer("owner"), answer("viewer ")))
	s.handler = mux
	return s
}

func (s *site) do(method, path, body string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
	s.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	for _, c := range cookies {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.handler.ServeHTTP(w, r)
	return w
}

func (s *site) login(code string) *httptest.ResponseRecorder {
	s.t.Helper()
	body, _ := json.Marshal(map[string]string{"code": code})
	return s.do("POST", "/api/login", string(body))
}

// enter logs in and returns the session cookie.
func (s *site) enter(code string) *http.Cookie {
	s.t.Helper()
	w := s.login(code)
	if w.Code != 204 {
		s.t.Fatalf("login = %d %s", w.Code, w.Body)
	}
	for _, c := range w.Result().Cookies() {
		if strings.HasSuffix(c.Name, "rodyunai_session") && c.Value != "" {
			return c
		}
	}
	s.t.Fatal("no session cookie was set")
	return nil
}

func (s *site) refused(code string) {
	s.t.Helper()
	if w := s.login(code); w.Code != 401 || !strings.Contains(w.Body.String(), "wrong_code") || len(w.Result().Cookies()) != 0 {
		s.t.Errorf("login = %d %s, want 401 wrong_code without a cookie", w.Code, w.Body)
	}
}

// sees returns who the server thinks this is, or "" for nobody.
func (s *site) sees(c *http.Cookie) string {
	s.t.Helper()
	w := s.do("GET", "/private", "", c)
	if w.Code == 401 {
		return ""
	}
	return w.Body.String()
}

func (s *site) ownerCode() string {
	s.t.Helper()
	code, err := s.service.NewOwnerCode(context.Background())
	if err != nil {
		s.t.Fatal(err)
	}
	return code
}

func (s *site) vehicle(name string) (id, code string) {
	s.t.Helper()
	ctx := context.Background()
	v, err := s.vehicles.Create(ctx, vehicle.Input{Name: name, Type: "car", Color: "#112233"})
	if err != nil {
		s.t.Fatal(err)
	}
	if code, err = s.service.newVehicleCode(ctx, v.ID); err != nil {
		s.t.Fatal(err)
	}
	return v.ID, code
}

func TestOwnerAndViewerCodes(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	if w := s.do("GET", "/private", ""); w.Code != 401 {
		t.Errorf("without a session = %d, want 401", w.Code)
	}
	owner := s.ownerCode()
	id, viewer := s.vehicle("a")
	for _, code := range []string{owner, viewer} {
		if !regexp.MustCompile(`^([0-9A-HJKMNP-TV-Z]{4}-){3}[0-9A-HJKMNP-TV-Z]{4}$`).MatchString(code) {
			t.Error("a code has the wrong form")
		}
	}
	c := s.enter(owner)
	if !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Secure || c.MaxAge != 30*24*60*60 || c.Path != "/" {
		t.Errorf("cookie attributes = %+v", c)
	}
	if got := s.sees(c); got != "owner" {
		t.Errorf("the owner is %q", got)
	}
	if got := s.sees(s.enter(viewer)); got != "viewer "+id {
		t.Errorf("the viewer is %q", got)
	}
	if got := s.sees(&http.Cookie{Name: c.Name, Value: c.Value + "x"}); got != "" {
		t.Errorf("a changed token is %q", got)
	}

	if w := s.do("POST", "/api/logout", "", c); w.Code != 204 || s.sees(c) != "" {
		t.Errorf("logout = %d, then the session is %q", w.Code, s.sees(c))
	}
	if w := s.do("POST", "/api/logout", ""); w.Code != 204 {
		t.Errorf("logout without a session = %d", w.Code)
	}
}

func TestTypedCodes(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	s.refused("0000-0000-0000-0000") // before any code exists
	// A known code, so that every letter people confuse is in it.
	hash := sha256.Sum256([]byte("0123456789ABCD01"))
	if _, err := s.service.pool.Exec(context.Background(),
		`INSERT INTO access_codes (code_hash) VALUES ($1)`, hash[:]); err != nil {
		t.Fatal(err)
	}
	for _, typed := range []string{
		"0123-4567-89AB-CD01", "0123456789abcd01", " 0123 4567 89ab cd01\n", "O123-4567-89AB-CDOI", "o1234567-89ABcdol",
	} {
		s.enter(typed)
	}
	for _, typed := range []string{
		"", "-", "0123-4567-89AB-CD02", "0123-4567-89AB-CD0", "0123-4567-89AB-CD011", "0123-4567-89AB-CDU1", "รหัส",
	} {
		s.refused(typed)
	}
	if w := s.do("POST", "/api/login", `{"password":"x"}`); w.Code != 400 {
		t.Errorf("an unknown field = %d, want 400", w.Code)
	}
}

func TestCodesAreStoredHashed(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	code := s.ownerCode()
	c := s.enter(code)
	var codes, sessions int
	codeHash := sha256.Sum256([]byte(strings.ReplaceAll(code, "-", "")))
	tokenHash := sha256.Sum256([]byte(c.Value))
	if err := s.service.pool.QueryRow(context.Background(), `SELECT
		(SELECT count(*) FROM access_codes WHERE code_hash = $1),
		(SELECT count(*) FROM sessions WHERE token_hash = $2)`, codeHash[:], tokenHash[:]).Scan(&codes, &sessions); err != nil {
		t.Fatal(err)
	}
	if codes != 1 || sessions != 1 {
		t.Errorf("hashed codes = %d, hashed sessions = %d, want 1 and 1", codes, sessions)
	}
}

func TestReplacingACodeEndsOnlyItsSessions(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	ctx := context.Background()
	oldOwner := s.ownerCode()
	a, oldA := s.vehicle("a")
	b, codeB := s.vehicle("b")
	owner, viewA, viewA2, viewB := s.enter(oldOwner), s.enter(oldA), s.enter(oldA), s.enter(codeB)

	newA, err := s.service.newVehicleCode(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	if s.sees(viewA) != "" || s.sees(viewA2) != "" {
		t.Error("a session of the replaced code still works")
	}
	if s.sees(viewB) != "viewer "+b || s.sees(owner) != "owner" {
		t.Error("another session ended too")
	}
	s.refused(oldA)
	viewA = s.enter(newA)

	newOwner := s.ownerCode()
	if s.sees(owner) != "" || s.sees(viewA) != "viewer "+a {
		t.Error("a new owner code must end the owner's sessions only")
	}
	s.refused(oldOwner)
	s.enter(newOwner)

	if err := s.service.deleteVehicleCode(ctx, a); err != nil {
		t.Fatal(err)
	}
	s.refused(newA)
	if err := s.vehicles.Delete(ctx, b); err != nil {
		t.Fatal(err)
	}
	s.refused(codeB)
	if s.sees(viewA) != "" || s.sees(viewB) != "" {
		t.Error("a session survived its code or its vehicle")
	}
}

// Whatever the order, a session never outlives the code it was opened with.
func TestReplacingACodeWhileSomeoneLogsIn(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	id, code := s.vehicle("a")
	for range 15 {
		var wg sync.WaitGroup
		responses := make([]*httptest.ResponseRecorder, 4)
		for i := range responses {
			wg.Go(func() { responses[i] = s.login(code) })
		}
		next := make([]string, 2)
		for i := range next {
			wg.Go(func() {
				var err error
				if next[i], err = s.service.newVehicleCode(context.Background(), id); err != nil {
					t.Error(err)
				}
			})
		}
		wg.Wait()
		for _, w := range responses {
			if w.Code != 204 && w.Code != 401 {
				t.Errorf("login = %d %s", w.Code, w.Body)
			}
			for _, c := range w.Result().Cookies() {
				if s.sees(c) != "" {
					t.Fatal("a session outlived its code")
				}
			}
		}
		// Exactly one of the two new codes is the current one.
		if s.login(next[0]).Code == 204 {
			code = next[0]
			s.refused(next[1])
		} else {
			code = next[1]
			s.enter(code)
		}
	}
}

func TestReplacingACodeWhileItsVehicleIsDeleted(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	ctx := context.Background()
	for range 40 {
		id, _ := s.vehicle("a")
		var wg sync.WaitGroup
		for range 3 {
			wg.Go(func() {
				if _, err := s.service.newVehicleCode(ctx, id); err != nil && !errors.Is(err, apperr.NotFound) {
					t.Errorf("new code: %v", err)
				}
			})
		}
		wg.Go(func() {
			if err := s.vehicles.Delete(ctx, id); err != nil {
				t.Errorf("delete: %v", err)
			}
		})
		wg.Wait()
	}
}

func TestSecureCookieOverHTTPS(t *testing.T) {
	s := newSite(t, "https://home.test")
	if c := s.enter(s.ownerCode()); !c.Secure || c.Name != "__Host-rodyunai_session" {
		t.Errorf("cookie = %s, Secure = %v", c.Name, c.Secure)
	}
}

func TestExpiredSession(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	c := s.enter(s.ownerCode())
	ctx := context.Background()
	if _, err := s.service.pool.Exec(ctx, `UPDATE sessions SET expires_at = now()`); err != nil {
		t.Fatal(err)
	}
	if s.sees(c) != "" {
		t.Error("an expired session works")
	}
	if deleted, err := s.service.DeleteExpired(ctx); err != nil || deleted != 1 {
		t.Errorf("deleted = %d, err = %v, want 1", deleted, err)
	}
}

func TestSessionRole(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	_, viewer := s.vehicle("a")
	for want, cookies := range map[string][]*http.Cookie{
		`{"role":null}`:     nil,
		`{"role":"owner"}`:  {s.enter(s.ownerCode())},
		`{"role":"viewer"}`: {s.enter(viewer)},
	} {
		if w := s.do("GET", "/api/session", "", cookies...); w.Code != 200 || w.Body.String() != want {
			t.Errorf("session = %d %s, want %s", w.Code, w.Body, want)
		}
	}
}

func TestACodeKeepsItsNewestSessions(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	_, code := s.vehicle("a")
	_, codeB := s.vehicle("b")
	other := s.enter(codeB)

	first, second := s.enter(code), s.enter(code)
	for range maxSessions - 2 {
		s.enter(code)
	}
	if s.sees(first) == "" {
		t.Fatal("a session ended before the limit")
	}
	newest := s.enter(code)
	if s.sees(first) != "" {
		t.Error("the oldest session still works above the limit")
	}
	if s.sees(second) == "" || s.sees(newest) == "" || s.sees(other) == "" {
		t.Error("the limit ended a session it should keep")
	}
}

func TestSessionLimitWithManyLoginsAtOnce(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	code := s.ownerCode()
	var wg sync.WaitGroup
	for range 2 * maxSessions {
		wg.Go(func() {
			if w := s.login(code); w.Code != 204 {
				t.Errorf("login = %d %s", w.Code, w.Body)
			}
		})
	}
	wg.Wait()
	var sessions int
	if err := s.service.pool.QueryRow(context.Background(), `SELECT count(*) FROM sessions`).Scan(&sessions); err != nil {
		t.Fatal(err)
	}
	if sessions != maxSessions {
		t.Errorf("sessions = %d, want %d", sessions, maxSessions)
	}
}

// Logins with one code wait for each other. They must not use up every connection.
func TestManyLoginsLeaveRoomForOthers(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081")
	ctx := context.Background()
	owner := s.enter(s.ownerCode())
	_, code := s.vehicle("a")

	// Hold the row of the code, so that every login with it has to wait.
	tx, err := s.service.pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `SELECT 1 FROM access_codes FOR UPDATE`); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 2 * s.service.pool.Config().MaxConns {
		wg.Go(func() { s.login(code) })
	}
	time.Sleep(300 * time.Millisecond) // until the logins wait

	done := make(chan string, 1)
	go func() { done <- s.sees(owner) }()
	select {
	case got := <-done:
		if got != "owner" {
			t.Errorf("the owner is %q", got)
		}
	case <-time.After(2 * time.Second):
		t.Error("the owner waits for logins with another code")
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Error(err)
	}
	wg.Wait()
}
