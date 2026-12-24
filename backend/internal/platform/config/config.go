// Package config reads the server settings from the environment.
package config

import (
	"cmp"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"strings"
)

type Config struct {
	HTTPAddr         string
	AllowedOrigins   []string
	PublicURL        string // where browsers reach this API
	DatabaseURL      string
	DatabasePassword string
	HaystackURL      string // empty turns the collector off
	TagKeys          string // name:key pairs, read by the collector
}

func Load() (Config, error) {
	c := Config{
		HTTPAddr:    HTTPAddr(),
		DatabaseURL: os.Getenv("DATABASE_URL"),
		HaystackURL: os.Getenv("HAYSTACK_URL"),
		TagKeys:     os.Getenv("TAG_KEYS"),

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
// codes and session cookies travel over it.
func isSite(text string) bool {
	u, err := url.Parse(text)
	if err != nil || u.Host == "" || u.Scheme+"://"+u.Host != text {
		return false
	}
	host := u.Hostname()
	return u.Scheme == "https" || u.Scheme == "http" && (host == "localhost" || net.ParseIP(host).IsLoopback())
}
