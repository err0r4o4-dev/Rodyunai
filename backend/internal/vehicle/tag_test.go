package vehicle_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"rodyunai/backend/internal/platform/apperr"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
)

func TestLinkTag(t *testing.T) {
	ctx := context.Background()
	pool := dbtest.New(t)
	service := vehicle.NewService(pool)
	create := func(name string) string {
		v, err := service.Create(ctx, vehicle.Input{Name: name, Type: "car", Color: "#112233"})
		if err != nil {
			t.Fatal(err)
		}
		return v.ID
	}
	first, second := create("first"), create("second")
	link := func(id, source, keyRef string) {
		t.Helper()
		if err := service.LinkTag(ctx, id, source, keyRef); err != nil {
			t.Fatalf("LinkTag: %v", err)
		}
	}
	owner := func(source, keyRef string) string {
		t.Helper()
		var id string
		err := pool.QueryRow(ctx, `SELECT vehicle_id::text FROM tags WHERE source = $1 AND key_ref = $2`,
			source, keyRef).Scan(&id)
		if err != nil {
			t.Fatalf("find tag: %v", err)
		}
		return id
	}

	link(first, "apple", "tag-1")
	link(first, "google", "tag-1")
	link(first, "apple", "tag-2")  // replaces tag-1
	link(second, "apple", "tag-2") // the board moved to another vehicle
	if got := owner("apple", "tag-2"); got != second {
		t.Errorf("tag-2 belongs to %s, want %s", got, second)
	}
	if got := owner("google", "tag-1"); got != first {
		t.Errorf("google tag-1 belongs to %s, want %s", got, first)
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM tags`).Scan(&count); err != nil || count != 2 {
		t.Errorf("tags = %d, err = %v, want 2", count, err)
	}

	tags, err := service.Tags(ctx, "apple")
	if err != nil || len(tags) != 1 || tags[0].VehicleID != second || tags[0].KeyRef != "tag-2" ||
		tags[0].ID == "" || time.Since(tags[0].LinkedAt).Abs() > time.Hour {
		t.Errorf("Tags = %+v, err = %v, want only tag-2 on the second vehicle", tags, err)
	}

	for name, args := range map[string][3]string{
		"unknown vehicle": {"00000000-0000-0000-0000-000000000000", "apple", "tag-3"},
		"bad vehicle id":  {"nope", "apple", "tag-3"},
	} {
		if err := service.LinkTag(ctx, args[0], args[1], args[2]); !errors.Is(err, apperr.NotFound) {
			t.Errorf("%s: err = %v, want NotFound", name, err)
		}
	}
	for name, args := range map[string][3]string{
		"unknown source":      {first, "other", "tag-3"},
		"path as reference":   {first, "apple", "../tag-3"},
		"empty reference":     {first, "apple", ""},
		"as long as a secret": {first, "apple", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"},
	} {
		if err := service.LinkTag(ctx, args[0], args[1], args[2]); !errors.Is(err, apperr.Invalid) {
			t.Errorf("%s: err = %v, want Invalid", name, err)
		}
	}
}
