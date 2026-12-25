// Package dbtest gives each test its own migrated PostgreSQL database.
package dbtest

import (
	"context"
	"crypto/rand"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/platform/database"
	"rodyunai/backend/migrations"
)

const defaultURL = "postgres://postgres@127.0.0.1:5434/postgres?sslmode=disable"

// NewEmpty returns a pool for a new database without any tables.
func NewEmpty(t *testing.T) *pgxpool.Pool {
	t.Helper()
	ctx := context.Background()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		url = defaultURL
	}

	admin, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatalf("connect to the test database (start it with "+
			"`docker compose -f backend/compose.test.yaml up -d --wait`): %v", err)
	}
	name := "test_" + strings.ToLower(rand.Text())
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatalf("create test database: %v", err)
	}
	t.Cleanup(func() {
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Errorf("drop test database: %v", err)
		}
		admin.Close(ctx)
	})

	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.Database = name
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// New returns a pool for a new database with every migration applied.
func New(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool := NewEmpty(t)
	if err := database.Migrate(context.Background(), pool, migrations.Files); err != nil {
		t.Fatalf("migrate test database: %v", err)
	}
	return pool
}
