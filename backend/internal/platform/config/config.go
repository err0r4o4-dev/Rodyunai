// Package config reads the server settings from the environment.
package config

import (
	"cmp"
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
)

type Config struct {
	HTTPAddr         string
	AllowedOrigins   []string
	DatabaseURL      string
	DatabasePassword string
	HaystackURL      string // empty turns the collector off
	TagKeysDir       string
}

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
			c.AllowedOrigins = append(c.AllowedOrigins, origin)
		}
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
