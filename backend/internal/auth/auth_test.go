package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"rodyunai/backend/internal/platform/database/dbtest"
)

const (
	password = "made-up-password"
	owner    = "owner.test@gmail.com"
	clientID = "client-id"
	secret   = "made-up-secret"
)

type site struct {
	t       *testing.T
	service *Service
	handler http.Handler
	now     time.Time
}

func newSite(t *testing.T, publicURL string, google Google) *site {
	t.Helper()
	s := &site{t: t, now: time.Now()}
	s.service = New(dbtest.New(t), publicURL, "http://web.test", google)
	s.service.now = func() time.Time { return s.now }
	mux := http.NewServeMux()
	s.service.Routes(mux)
	mux.Handle("/", s.service.Require(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	})))
	s.handler = mux
	return s
}

func (s *site) do(method, path, body string, cookies ...*http.Cookie) *http.Response {
	s.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	for _, c := range cookies {
		r.AddCookie(c)
	}
	w := httptest.NewRecorder()
	s.handler.ServeHTTP(w, r)
	return w.Result()
}

func (s *site) setPassword(value string) {
	s.t.Helper()
	if err := s.service.SetPassword(context.Background(), value); err != nil {
		s.t.Fatal(err)
	}
}

func (s *site) login(value string) *http.Response {
	s.t.Helper()
	return s.do("POST", "/api/login", `{"password":"`+value+`"}`)
}

func (s *site) wantStatus(r *http.Response, status int) {
	s.t.Helper()
	if r.StatusCode != status {
		s.t.Fatalf("status = %d, want %d", r.StatusCode, status)
	}
}

func (s *site) signedIn(c *http.Cookie) bool {
	s.t.Helper()
	return s.do("GET", "/private", "", c).StatusCode == http.StatusTeapot
}

func cookie(t *testing.T, r *http.Response) *http.Cookie {
	t.Helper()
	for _, c := range r.Cookies() {
		if strings.HasSuffix(c.Name, "rodyunai_session") && c.Value != "" {
			return c
		}
	}
	t.Fatal("no session cookie was set")
	return nil
}

func TestPasswordLoginAndLogout(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	s.wantStatus(s.do("GET", "/private", ""), 401)
	s.wantStatus(s.login(password), 401) // no password has been set yet
	s.setPassword(password)
	s.wantStatus(s.login("wrong-password"), 401)

	r := s.login(password)
	s.wantStatus(r, 204)
	c := cookie(t, r)
	if !c.HttpOnly || c.SameSite != http.SameSiteLaxMode || c.Secure || c.MaxAge != 30*24*60*60 || c.Path != "/" {
		t.Errorf("cookie attributes = %+v", c)
	}
	if !s.signedIn(c) {
		t.Fatal("the session does not work")
	}
	var stored int
	hash := sha256.Sum256([]byte(c.Value))
	if err := s.service.pool.QueryRow(context.Background(),
		`SELECT count(*) FROM sessions WHERE token_hash = $1`, hash[:]).Scan(&stored); err != nil || stored != 1 {
		t.Errorf("stored hashes = %d, err = %v", stored, err)
	}
	if s.signedIn(&http.Cookie{Name: c.Name, Value: c.Value + "x"}) {
		t.Error("a changed token was accepted")
	}

	s.wantStatus(s.do("POST", "/api/logout", "", c), 204)
	if s.signedIn(c) {
		t.Error("the session works after logout")
	}
	s.wantStatus(s.do("POST", "/api/logout", ""), 204)
}

func TestSecureCookieOverHTTPS(t *testing.T) {
	s := newSite(t, "https://home.test", Google{})
	s.setPassword(password)
	c := cookie(t, s.login(password))
	if !c.Secure || c.Name != "__Host-rodyunai_session" {
		t.Errorf("cookie = %s, Secure = %v", c.Name, c.Secure)
	}
}

func TestExpiredSession(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	s.setPassword(password)
	c := cookie(t, s.login(password))
	ctx := context.Background()
	if _, err := s.service.pool.Exec(ctx, `UPDATE sessions SET expires_at = now()`); err != nil {
		t.Fatal(err)
	}
	if s.signedIn(c) {
		t.Error("an expired session works")
	}
	if deleted, err := s.service.DeleteExpired(ctx); err != nil || deleted != 1 {
		t.Errorf("deleted = %d, err = %v, want 1", deleted, err)
	}
}

func TestSetPassword(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	for _, bad := range []string{"", "short", strings.Repeat("ก", 11), strings.Repeat("a", 1025)} {
		if err := s.service.SetPassword(context.Background(), bad); err == nil {
			t.Errorf("a password of %d bytes was accepted", len(bad))
		}
	}
	s.setPassword(password)
	c := cookie(t, s.login(password))
	s.setPassword("another-password")
	if s.signedIn(c) {
		t.Error("an old session survived the new password")
	}
	s.wantStatus(s.login(password), 401)
	s.wantStatus(s.login("another-password"), 204)
}

func TestLoginThrottle(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	s.setPassword(password)
	for range 5 {
		s.wantStatus(s.login("wrong-password"), 401)
	}
	// Even the right password must wait, or guessing could go on.
	r := s.login(password)
	s.wantStatus(r, 429)
	if r.Header.Get("Retry-After") != "60" {
		t.Errorf("Retry-After = %q, want 60", r.Header.Get("Retry-After"))
	}
	for _, wait := range []time.Duration{time.Minute, 2 * time.Minute, 4 * time.Minute, 8 * time.Minute, 15 * time.Minute, 15 * time.Minute} {
		s.now = s.now.Add(wait - time.Second)
		s.wantStatus(s.login(password), 429)
		s.now = s.now.Add(time.Second)
		s.wantStatus(s.login("wrong-password"), 401)
	}
	s.now = s.now.Add(15 * time.Minute)
	s.wantStatus(s.login(password), 204)
	s.wantStatus(s.login("wrong-password"), 401) // the count started again
	s.wantStatus(s.login(password), 204)
}

func TestParallelGuessesDoNotGetMoreAttempts(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	s.setPassword(password)
	var wg sync.WaitGroup
	var checked, refused atomic.Int32
	for range 12 {
		wg.Go(func() {
			switch s.login("wrong-password").StatusCode {
			case 401:
				checked.Add(1)
			case 429:
				refused.Add(1)
			}
		})
	}
	wg.Wait()
	if checked.Load() != 5 || refused.Load() != 7 {
		t.Errorf("checked = %d, refused = %d, want 5 and 7", checked.Load(), refused.Load())
	}
}

func TestSession(t *testing.T) {
	read := func(s *site, cookies ...*http.Cookie) map[string]any {
		t.Helper()
		r := s.do("GET", "/api/session", "", cookies...)
		s.wantStatus(r, 200)
		var got map[string]any
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	if got := read(s); len(got) != 2 || got["authenticated"] != false || got["googleEnabled"] != false {
		t.Errorf("signed out = %v", got)
	}
	s.setPassword(password)
	if got := read(s, cookie(t, s.login(password))); got["authenticated"] != true {
		t.Errorf("signed in = %v", got)
	}
	if got := read(newSite(t, "http://127.0.0.1:8081", Google{clientID, secret, owner})); got["googleEnabled"] != true {
		t.Errorf("with Google = %v", got)
	}
}

func TestGoogleOff(t *testing.T) {
	s := newSite(t, "http://127.0.0.1:8081", Google{})
	s.wantStatus(s.do("GET", "/api/auth/google", ""), 404)
	s.wantStatus(s.do("GET", "/api/auth/google/callback?code=x&state=y", ""), 404)
}

func TestGoogleLogin(t *testing.T) {
	type flow struct {
		claims      map[string]any
		tokenStatus int
		query       url.Values
		cookies     []*http.Cookie
	}
	for _, test := range []struct {
		name   string
		change func(*flow)
		ok     bool
	}{
		{"owner", func(*flow) {}, true},
		{"owner in another case", func(f *flow) { f.claims["email"] = "Owner.Test@Gmail.com" }, true},
		{"another account", func(f *flow) { f.claims["email"] = "someone.test@gmail.com" }, false},
		{"unverified email", func(f *flow) { f.claims["email_verified"] = false }, false},
		{"missing email", func(f *flow) { delete(f.claims, "email") }, false},
		{"another app", func(f *flow) { f.claims["aud"] = "other" }, false},
		{"another issuer", func(f *flow) { f.claims["iss"] = "https://evil.test" }, false},
		{"expired", func(f *flow) { f.claims["exp"] = time.Now().Add(-time.Hour).Unix() }, false},
		{"wrong nonce", func(f *flow) { f.claims["nonce"] = "other" }, false},
		{"missing nonce", func(f *flow) { delete(f.claims, "nonce") }, false},
		{"wrong state", func(f *flow) { f.query.Set("state", "other") }, false},
		{"missing state", func(f *flow) { f.query.Del("state") }, false},
		{"missing cookie", func(f *flow) { f.cookies = nil }, false},
		{"empty cookie", func(f *flow) { f.cookies[0].Value = ".."; f.query.Set("state", "") }, false},
		{"refused by the user", func(f *flow) { f.query.Del("code"); f.query.Set("error", "access_denied") }, false},
		{"code refused by Google", func(f *flow) { f.tokenStatus = 400 }, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			s := newSite(t, "http://127.0.0.1:8081", Google{clientID, secret, owner})
			f := &flow{tokenStatus: 200, query: url.Values{"code": {"made-up-code"}}}

			start := s.do("GET", "/api/auth/google", "")
			s.wantStatus(start, 302)
			target, err := start.Location()
			if err != nil {
				t.Fatal(err)
			}
			sent := target.Query()
			if target.Host != "accounts.google.com" || sent.Get("scope") != "openid email" ||
				sent.Get("redirect_uri") != "http://127.0.0.1:8081/api/auth/google/callback" ||
				sent.Get("code_challenge_method") != "S256" || strings.Contains(target.String(), "owner.test") {
				t.Fatalf("Google URL = %s", target)
			}
			f.cookies = start.Cookies()
			f.query.Set("state", sent.Get("state"))
			f.claims = map[string]any{
				"iss": "https://accounts.google.com", "aud": clientID, "exp": time.Now().Add(time.Hour).Unix(),
				"nonce": sent.Get("nonce"), "email": owner, "email_verified": true,
			}
			test.change(f)

			google := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				challenge := sha256.Sum256([]byte(r.FormValue("code_verifier")))
				if r.Method != "POST" || r.FormValue("code") != "made-up-code" || r.FormValue("client_secret") != secret ||
					r.FormValue("client_id") != clientID || r.FormValue("grant_type") != "authorization_code" ||
					r.FormValue("redirect_uri") != sent.Get("redirect_uri") ||
					base64.RawURLEncoding.EncodeToString(challenge[:]) != sent.Get("code_challenge") {
					t.Errorf("token request = %v", r.Form)
				}
				payload, _ := json.Marshal(f.claims)
				w.WriteHeader(f.tokenStatus)
				_ = json.NewEncoder(w).Encode(map[string]string{
					"id_token": "e30." + base64.RawURLEncoding.EncodeToString(payload) + ".sig",
				})
			}))
			defer google.Close()
			s.service.tokenURL = google.URL

			r := s.do("GET", "/api/auth/google/callback?"+f.query.Encode(), "", f.cookies...)
			s.wantStatus(r, 302)
			if test.ok {
				if got := r.Header.Get("Location"); got != "http://web.test/" {
					t.Errorf("Location = %q", got)
				}
				if !s.signedIn(cookie(t, r)) {
					t.Error("the session does not work")
				}
				return
			}
			if got := r.Header.Get("Location"); got != "http://web.test/?login=failed" {
				t.Errorf("Location = %q", got)
			}
			for _, c := range r.Cookies() {
				if c.Value != "" {
					t.Errorf("cookie %s was set", c.Name)
				}
			}
		})
	}
}
