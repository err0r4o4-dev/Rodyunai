package database_test

import (
	"context"
	"sync"
	"testing"
	"testing/fstest"

	"rodyunai/backend/internal/platform/database"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/migrations"
)

func TestMigrateFromEmptyDatabaseIsRepeatable(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.NewEmpty(t)

	// Two servers starting together must not apply a migration twice.
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			if err := database.Migrate(ctx, pool, migrations.Files); err != nil {
				t.Errorf("Migrate: %v", err)
			}
		})
	}
	wg.Wait()
	if err := database.Migrate(ctx, pool, migrations.Files); err != nil {
		t.Fatalf("second Migrate: %v", err)
	}

	var tables int
	err := pool.QueryRow(ctx, `SELECT count(*) FROM information_schema.tables
		WHERE table_schema = 'public' AND table_name IN ('vehicles', 'tags', 'locations', 'owner_password', 'sessions')`).Scan(&tables)
	if err != nil || tables != 5 {
		t.Fatalf("tables = %d, err = %v, want 5", tables, err)
	}
}

func TestFailedMigrationLeavesNothingBehind(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.NewEmpty(t)
	broken := fstest.MapFS{
		"0001_ok.sql":     {Data: []byte("CREATE TABLE first (id int);")},
		"0002_broken.sql": {Data: []byte("CREATE TABLE second (id int); SELECT nope;")},
	}
	if err := database.Migrate(ctx, pool, broken); err == nil {
		t.Fatal("Migrate succeeded, want an error")
	}

	var first, second bool
	var applied int
	err := pool.QueryRow(ctx, `SELECT to_regclass('first') IS NOT NULL, to_regclass('second') IS NOT NULL,
		(SELECT count(*) FROM schema_migrations)`).Scan(&first, &second, &applied)
	if err != nil {
		t.Fatal(err)
	}
	if !first || second || applied != 1 {
		t.Fatalf("first = %v, second = %v, applied = %d; want true, false, 1", first, second, applied)
	}
}
