package config

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestLoad(t *testing.T) {
	passwordFile := filepath.Join(t.TempDir(), "password")
	if err := os.WriteFile(passwordFile, []byte("made-up\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("DATABASE_PASSWORD_FILE", passwordFile)
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("HAYSTACK_URL", "http://haystack.test:6176")
	t.Setenv("TAG_KEYS_DIR", "/keys")
	t.Setenv("ALLOWED_ORIGINS", "http://a.test, http://b.test")
	t.Setenv("PUBLIC_URL", "https://api.test/")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	t.Setenv("GOOGLE_LOGIN_DIR", "")

	got, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if got.DatabasePassword != "made-up" {
		t.Error("the trailing newline was not removed from the password")
	}
	if got.HTTPAddr != "127.0.0.1:8080" {
		t.Errorf("HTTPAddr = %q, want the loopback default", got.HTTPAddr)
	}
	if got.HaystackURL != "http://haystack.test:6176" || got.TagKeysDir != "/keys" {
		t.Errorf("collector settings = %q, %q", got.HaystackURL, got.TagKeysDir)
	}
	if got.PublicURL != "https://api.test" || got.WebURL != "http://127.0.0.1:5176" {
		t.Errorf("PublicURL = %q, WebURL = %q", got.PublicURL, got.WebURL)
	}
	if !slices.Equal(got.AllowedOrigins, []string{"http://a.test", "http://b.test"}) {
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
	t.Setenv("DATABASE_PASSWORD_FILE", "")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for _, test := range []struct {
		url, dir, want string
		ok             bool
	}{
		{"", "", "", true},
		{"off", "", "", true},
		{"https://haystack.test", "/keys", "https://haystack.test", true},
		{"http://haystack.test", "", "", false},
		{"haystack.test:6176", "/keys", "", false},
		{"ftp://haystack.test", "/keys", "", false},
		{"http://", "/keys", "", false},
	} {
		t.Setenv("HAYSTACK_URL", test.url)
		t.Setenv("TAG_KEYS_DIR", test.dir)
		if got, err := Load(); (err == nil) != test.ok || got.HaystackURL != test.want {
			t.Errorf("%q: HaystackURL = %q, err = %v", test.url, got.HaystackURL, err)
		}
	}
}

func TestPublicURL(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("DATABASE_PASSWORD_FILE", "")
	t.Setenv("HAYSTACK_URL", "off")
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
	t.Setenv("DATABASE_PASSWORD_FILE", "")
	t.Setenv("HAYSTACK_URL", "off")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for value, ok := range map[string]bool{
		"":                          true,
		"https://a.test":            true,
		"null":                      false,
		"*":                         false,
		"https://a.test/":           false, // browsers never send the slash
		"https://a.test, b.test":    false,
		"https://a.test/some/where": false,
	} {
		t.Setenv("ALLOWED_ORIGINS", value)
		if _, err := Load(); (err == nil) != ok {
			t.Errorf("%q: err = %v, want ok = %v", value, err, ok)
		}
	}
}

func TestGoogleLogin(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@db/name")
	t.Setenv("DATABASE_PASSWORD_FILE", "")
	t.Setenv("HAYSTACK_URL", "off")
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	t.Setenv("WEB_URL", "http://127.0.0.1:5176")
	for name, test := range map[string]struct {
		files map[string]string
		on    bool
	}{
		"complete":       {map[string]string{"client_id": "id\r\n", "client_secret": "s\n", "allowed_email": "a.test@gmail.com\n"}, true},
		"empty folder":   {nil, false},
		"missing file":   {map[string]string{"client_id": "id", "client_secret": "s"}, false},
		"empty file":     {map[string]string{"client_id": "id", "client_secret": "\n", "allowed_email": "a.test@gmail.com"}, false},
		"another domain": {map[string]string{"client_id": "id", "client_secret": "s", "allowed_email": "a@example.com"}, false},
		"two accounts":   {map[string]string{"client_id": "id", "client_secret": "s", "allowed_email": "a@gmail.com\nb@gmail.com"}, false},
	} {
		dir := t.TempDir()
		for file, content := range test.files {
			if err := os.WriteFile(filepath.Join(dir, file), []byte(content), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		t.Setenv("GOOGLE_LOGIN_DIR", dir)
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
