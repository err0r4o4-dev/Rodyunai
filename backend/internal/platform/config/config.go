// Package config reads the server settings from the environment.
package config

import (
	"cmp"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
)

type Config struct {
	HTTPAddr         string
	AllowedOrigins   []string
	PublicURL        string // where browsers reach this API
	WebURL           string // where the website is
	Google           GoogleLogin
	DatabaseURL      string
	DatabasePassword string
	HaystackURL      string // empty turns the collector off
	TagKeysDir       string
}

// GoogleLogin is empty when signing in with Google is off.
type GoogleLogin struct{ ClientID, ClientSecret, Email string }

func Load() (Config, error) {
	c := Config{
		HTTPAddr:    HTTPAddr(),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		HaystackURL: os.Getenv("HAYSTACK_URL"),
		TagKeysDir:  os.Getenv("TAG_KEYS_DIR"),
	}
	if c.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL is not set")
	}
	if c.HaystackURL == "off" { // unlike an empty value, this survives every shell
		c.HaystackURL = ""
	}
	if c.HaystackURL != "" {
		u, err := url.Parse(c.HaystackURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			return Config{}, errors.New("HAYSTACK_URL must be an http or https URL, or off")
		}
		if c.TagKeysDir == "" {
			return Config{}, errors.New("TAG_KEYS_DIR is not set")
		}
	}
	for origin := range strings.SplitSeq(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			u, err := url.Parse(origin)
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.Scheme+"://"+u.Host != origin {
				return Config{}, errors.New("ALLOWED_ORIGINS must list origins like https://example.com, without a trailing slash")
			}
			c.AllowedOrigins = append(c.AllowedOrigins, origin)
		}
	}
	var err error
	if c.PublicURL, err = siteURL("PUBLIC_URL"); err != nil {
		return Config{}, err
	}
	if c.WebURL, err = siteURL("WEB_URL"); err != nil {
		return Config{}, err
	}
	if dir := os.Getenv("GOOGLE_LOGIN_DIR"); dir != "" {
		c.Google = googleLogin(dir)
	}
	if path := os.Getenv("DATABASE_PASSWORD_FILE"); path != "" {
		password, err := os.ReadFile(path)
		if err != nil {
			return Config{}, fmt.Errorf("read DATABASE_PASSWORD_FILE: %w", err)
		}
		c.DatabasePassword = strings.TrimRight(string(password), "\r\n")
	}
	return c, nil
}

// HTTPAddr defaults to loopback so that nothing is exposed by accident.
func HTTPAddr() string { return cmp.Or(os.Getenv("HTTP_ADDR"), "127.0.0.1:8080") }

// siteURL reads a URL without a path. Plain HTTP is only for this machine, because
// passwords and session cookies travel over it.
func siteURL(name string) (string, error) {
	u, err := url.Parse(strings.TrimSuffix(os.Getenv(name), "/"))
	if err == nil && u.Host != "" && *u == (url.URL{Scheme: u.Scheme, Host: u.Host}) {
		host := u.Hostname()
		local := host == "localhost" || net.ParseIP(host).IsLoopback()
		if u.Scheme == "https" || u.Scheme == "http" && local {
			return u.String(), nil
		}
	}
	return "", fmt.Errorf("%s must look like https://example.com, or http://127.0.0.1:8081 on this machine", name)
}

// googleLogin reads one value per file. A mistake here turns Google login off instead of
// stopping the API, because the password still works.
func googleLogin(dir string) GoogleLogin {
	var values [3]string
	found := 0
	for i, name := range []string{"client_id", "client_secret", "allowed_email"} {
		content, err := os.ReadFile(filepath.Join(dir, name))
		values[i] = strings.TrimSpace(string(content))
		if err == nil && values[i] != "" {
			found++
		} else if err != nil && !errors.Is(err, os.ErrNotExist) {
			slog.Warn("could not read a Google login file", "file", name)
		}
	}
	if found == 0 {
		return GoogleLogin{}
	}
	if found < len(values) {
		slog.Warn("Google login is off: it needs client_id, client_secret, and allowed_email")
		return GoogleLogin{}
	}
	// Google vouches only for addresses it runs itself.
	name, ok := strings.CutSuffix(strings.ToLower(values[2]), "@gmail.com")
	if !ok || name == "" || strings.ContainsAny(name, "@ \t\r\n,;") {
		slog.Warn("Google login is off: allowed_email must be one @gmail.com address")
		return GoogleLogin{}
	}
	return GoogleLogin{ClientID: values[0], ClientSecret: values[1], Email: values[2]}
}
