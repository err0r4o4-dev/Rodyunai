package config

import (
	"slices"
	"testing"
)

func TestLoad(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("DATABASE_PASSWORD", "made-up")
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("HAYSTACK_URL", "http://haystack.test:6176")
	t.Setenv("TAG_KEYS", "tag-1:made-up")
	t.Setenv("ALLOWED_ORIGINS", "https://a.test, http://127.0.0.1:5176")
	t.Setenv("PUBLIC_URL", "https://api.test/")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")

	got, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if got.DatabasePassword != "made-up" {
		t.Error("the database password was not read")
	}
	if got.HTTPAddr != "127.0.0.1:8080" {
		t.Errorf("HTTPAddr = %q, want the loopback default", got.HTTPAddr)
	}
	if got.HaystackURL != "http://haystack.test:6176" || got.TagKeys != "tag-1:made-up" {
		t.Errorf("collector settings: HaystackURL = %q, or TagKeys is wrong", got.HaystackURL)
	}
	if got.PublicURL != "https://api.test" || got.WebURL != "http://127.0.0.1:5176" {
		t.Errorf("PublicURL = %q, WebURL = %q", got.PublicURL, got.WebURL)
	}
	if !slices.Equal(got.AllowedOrigins, []string{"https://a.test", "http://127.0.0.1:5176"}) {
		t.Errorf("AllowedOrigins = %q", got.AllowedOrigins)
	}
}

func TestLoadRequiresDatabaseURL(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	if _, err := Load(); err == nil {
		t.Fatal("Load succeeded without DATABASE_URL")
	}
}

func TestCollectorSettings(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("ALLOWED_ORIGINS", "http://127.0.0.1:5176")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for _, test := range []struct {
		url, want string
		ok        bool
	}{
		{"", "", true},
		{"off", "", true},
		{"https://haystack.test", "https://haystack.test", true},
		{"haystack.test:6176", "", false},
		{"ftp://haystack.test", "", false},
		{"http://", "", false},
	} {
		t.Setenv("HAYSTACK_URL", test.url)
		if got, err := Load(); (err == nil) != test.ok || got.HaystackURL != test.want {
			t.Errorf("%q: HaystackURL = %q, err = %v", test.url, got.HaystackURL, err)
		}
	}
}

func TestPublicURL(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("HAYSTACK_URL", "off")
	t.Setenv("ALLOWED_ORIGINS", "http://localhost:5176")
	t.Setenv("WEB_URL", "http://localhost:5176")
	for value, ok := range map[string]bool{
		"https://home.test":      true,
		"http://127.0.0.1:8081":  true,
		"http://[::1]:8081":      true,
		"":                       false,
		"http://home.test":       false, // the session cookie would travel unencrypted
		"https://home.test/api":  false,
		"https://home.test?a=b":  false,
		"https://user@home.test": false,
		"ftp://127.0.0.1":        false,
	} {
		t.Setenv("PUBLIC_URL", value)
		if _, err := Load(); (err == nil) != ok {
			t.Errorf("%q: err = %v, want ok = %v", value, err, ok)
		}
	}
}

func TestAllowedOrigins(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("HAYSTACK_URL", "off")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for value, ok := range map[string]bool{
		"http://127.0.0.1:5176":     true,
		"":                          false, // the website itself is missing
		"https://a.test":            false,
		"null":                      false,
		"http://a.test":             false, // could be changed on the way
		"https://A.test":            false, // browsers send lowercase
		"*":                         false,
		"https://a.test/":           false, // browsers never send the slash
		"https://a.test, b.test":    false,
		"https://a.test/some/where": false,
	} {
		if !ok && value != "" && value != "https://a.test" {
			value = "http://127.0.0.1:5176," + value
		}
		t.Setenv("ALLOWED_ORIGINS", value)
		if _, err := Load(); (err == nil) != ok {
			t.Errorf("%q: err = %v, want ok = %v", value, err, ok)
		}
	}
}

func TestWebsiteOnTheSameOriginNeedsNoList(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("PUBLIC_URL", "https://home.test")
	t.Setenv("WEB_URL", "https://home.test")
	t.Setenv("ALLOWED_ORIGINS", "")
	if _, err := Load(); err != nil {
		t.Error(err)
	}
}

func TestGoogleLogin(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("HAYSTACK_URL", "off")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("ALLOWED_ORIGINS", "http://127.0.0.1:5176")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for name, test := range map[string]struct {
		id, secret, email string
		on                bool
	}{
		"complete":       {" id ", "s", "a.test@gmail.com", true},
		"nothing set":    {"", "", "", false},
		"no email":       {"id", "s", "", false},
		"blank secret":   {"id", " ", "a.test@gmail.com", false},
		"another domain": {"id", "s", "a@example.com", false},
		"two accounts":   {"id", "s", "a@gmail.com,b@gmail.com", false},
	} {
		t.Setenv("GOOGLE_CLIENT_ID", test.id)
		t.Setenv("GOOGLE_CLIENT_SECRET", test.secret)
		t.Setenv("GOOGLE_ALLOWED_EMAIL", test.email)
		got, err := Load()
		if err != nil {
			t.Fatal(err)
		}
		want := GoogleLogin{}
		if test.on {
			want = GoogleLogin{ClientID: "id", ClientSecret: "s", Email: "a.test@gmail.com"}
		}
		if got.Google != want {
			t.Errorf("%s: on = %v, want %v", name, got.Google != GoogleLogin{}, test.on)
		}
	}
}
