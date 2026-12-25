package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// Neon sleeps only while nobody asks it anything, and this check runs all day.
func TestHealthcheckDoesNotUseTheDatabase(t *testing.T) {
	a := newAPI(t)
	a.pool.Close()
	server := httptest.NewServer(a.handler)
	defer server.Close()
	t.Setenv("HTTP_ADDR", strings.TrimPrefix(server.URL, "http://"))
	if err := healthcheck(context.Background()); err != nil {
		t.Errorf("healthcheck = %v while only the database is down", err)
	}
}

func TestHealthcheckFindsABrokenServer(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	t.Setenv("HTTP_ADDR", strings.TrimPrefix(server.URL, "http://"))
	if healthcheck(context.Background()) == nil {
		t.Error("a server that answers 500 is healthy")
	}
	server.Close()
	if healthcheck(context.Background()) == nil {
		t.Error("a stopped server is healthy")
	}
}
