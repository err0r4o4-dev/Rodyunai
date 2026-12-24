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
	"slices"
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
	TagKeys          string // name:key pairs, read by the collector
}

// GoogleLogin is empty when signing in with Google is off.
type GoogleLogin struct{ ClientID, ClientSecret, Email string }

func Load() (Config, error) {
	c := Config{
		HTTPAddr:    HTTPAddr(),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		HaystackURL: os.Getenv("HAYSTACK_URL"),
		TagKeys:     os.Getenv("TAG_KEYS"),
		Google:      googleLogin(),

		DatabasePassword: os.Getenv("DATABASE_PASSWORD"),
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
	}
	for origin := range strings.SplitSeq(os.Getenv("ALLOWED_ORIGINS"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			if !isSite(origin) || origin != strings.ToLower(origin) {
				return Config{}, errors.New("ALLOWED_ORIGINS must list lowercase origins like https://example.com, without a trailing slash")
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
	if c.WebURL != c.PublicURL && !slices.Contains(c.AllowedOrigins, c.WebURL) {
		return Config{}, errors.New("ALLOWED_ORIGINS must contain WEB_URL, or the website cannot read the API")
	}
	return c, nil
}

// HTTPAddr defaults to loopback so that nothing is exposed by accident.
func HTTPAddr() string { return cmp.Or(os.Getenv("HTTP_ADDR"), "127.0.0.1:8080") }

func siteURL(name string) (string, error) {
	if site := strings.TrimSuffix(os.Getenv(name), "/"); isSite(site) {
		return site, nil
	}
	return "", fmt.Errorf("%s must look like https://example.com, or http://127.0.0.1:8081 on this machine", name)
}

// isSite accepts a URL without a path. Plain HTTP is only for this machine, because
// passwords and session cookies travel over it.
func isSite(text string) bool {
	u, err := url.Parse(text)
	if err != nil || u.Host == "" || u.Scheme+"://"+u.Host != text {
		return false
	}
	host := u.Hostname()
	return u.Scheme == "https" || u.Scheme == "http" && (host == "localhost" || net.ParseIP(host).IsLoopback())
}

// googleLogin reads the three values. A mistake here turns Google login off instead of
// stopping the API, because the password still works.
func googleLogin() GoogleLogin {
	var values [3]string
	found := 0
	for i, name := range []string{"GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ALLOWED_EMAIL"} {
		if values[i] = strings.TrimSpace(os.Getenv(name)); values[i] != "" {
			found++
		}
	}
	if found == 0 {
		return GoogleLogin{}
	}
	if found < len(values) {
		slog.Warn("Google login is off: it needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_ALLOWED_EMAIL")
		return GoogleLogin{}
	}
	// Google vouches only for addresses it runs itself.
	name, ok := strings.CutSuffix(strings.ToLower(values[2]), "@gmail.com")
	if !ok || name == "" || strings.ContainsAny(name, "@ \t\r\n,;") {
		slog.Warn("Google login is off: GOOGLE_ALLOWED_EMAIL must be one @gmail.com address")
		return GoogleLogin{}
	}
	return GoogleLogin{ClientID: values[0], ClientSecret: values[1], Email: values[2]}
}
