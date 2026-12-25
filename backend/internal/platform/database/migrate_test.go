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
		WHERE table_schema = 'public' AND table_name IN ('vehicles', 'tags', 'locations', 'access_codes', 'sessions')`).Scan(&tables)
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

// The installation in use has data from before codes replaced the password.
func TestCodesMigrationKeepsVehicles(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.NewEmpty(t)
	before := fstest.MapFS{}
	for _, name := range []string{"0001_init.sql", "0002_login.sql"} {
		sql, err := migrations.Files.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		before[name] = &fstest.MapFile{Data: sql}
	}
	if err := database.Migrate(ctx, pool, before); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `
		WITH v AS (INSERT INTO vehicles (name, type, color) VALUES ('a', 'car', '#112233') RETURNING id),
			t AS (INSERT INTO tags (vehicle_id, source, key_ref) SELECT id, 'apple', 'tag-1' FROM v)
		INSERT INTO locations (vehicle_id, lat, lng, accuracy_m, seen_at, source) SELECT id, 1, 2, 3, now(), 'apple' FROM v;
		INSERT INTO owner_password (salt, hash, iterations) VALUES (decode(repeat('00', 16), 'hex'), decode(repeat('00', 32), 'hex'), 1);
		INSERT INTO sessions (token_hash, expires_at) VALUES (decode(repeat('00', 32), 'hex'), now() + interval '1 day')`); err != nil {
		t.Fatal(err)
	}
	if err := database.Migrate(ctx, pool, migrations.Files); err != nil {
		t.Fatal(err)
	}
	var kept, sessions int
	var passwordGone bool
	err := pool.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM vehicles) + (SELECT count(*) FROM tags) + (SELECT count(*) FROM locations),
		(SELECT count(*) FROM sessions), to_regclass('owner_password') IS NULL`).Scan(&kept, &sessions, &passwordGone)
	if err != nil || kept != 3 || sessions != 0 || !passwordGone {
		t.Errorf("kept = %d, sessions = %d, password gone = %v, err = %v", kept, sessions, passwordGone, err)
	}
}
