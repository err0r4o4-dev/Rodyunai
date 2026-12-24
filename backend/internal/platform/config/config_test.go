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
