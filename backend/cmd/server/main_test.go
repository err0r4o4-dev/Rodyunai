package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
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

// A wrong name must not replace a tag that works.
func TestLinkTagNeedsAKnownKey(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.New(t)
	db := pool.Config().ConnConfig
	t.Setenv("DATABASE_URL", fmt.Sprintf("postgres://%s@%s:%d/%s?sslmode=disable", db.User, db.Host, db.Port, db.Database))
	t.Setenv("PUBLIC_URL", "http://127.0.0.1:8081")
	secret := base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{1}, 28)) // made up
	t.Setenv("TAG_KEYS", "car-1:"+secret+",broken:not-a-key")

	vehicles := vehicle.NewService(pool)
	v, err := vehicles.Create(ctx, vehicle.Input{Name: "car", Type: "car", Color: "#112233"})
	if err != nil {
		t.Fatal(err)
	}
	link := func(source, keyRef string) error {
		return linkTag(ctx, []string{"-vehicle", v.ID, "-source", source, "-key-ref", keyRef})
	}
	if err := link("apple", "car-1"); err != nil {
		t.Fatalf("a known key: %v", err)
	}
	before, err := vehicles.Tags(ctx, "apple")
	if err != nil || len(before) != 1 {
		t.Fatalf("tags = %v, err = %v, want 1", before, err)
	}
	for _, keyRef := range []string{"car1", "broken"} {
		err := link("apple", keyRef)
		if err == nil {
			t.Errorf("%s was linked without a usable key", keyRef)
		} else if strings.Contains(err.Error(), keyRef) || strings.Contains(err.Error(), "not-a-key") {
			t.Error("the error repeats a value that could be a key")
		}
		after, err := vehicles.Tags(ctx, "apple")
		if err != nil || len(after) != 1 || after[0] != before[0] {
			t.Errorf("after %s: the working tag changed, err = %v", keyRef, err)
		}
	}
	// The collector reads only Apple keys.
	if err := link("google", "car-2"); err != nil {
		t.Errorf("a google tag: %v", err)
	}
}
