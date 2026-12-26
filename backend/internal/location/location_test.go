package location_test

import (
	"context"
	"math"
	"testing"
	"time"

	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
)

var base = time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC)

func setup(t *testing.T) (*location.Service, []string) {
	t.Helper()
	pool := dbtest.New(t)
	vehicles := vehicle.NewService(pool)
	ids := make([]string, 2)
	for i := range ids {
		v, err := vehicles.Create(context.Background(), vehicle.Input{Name: "test", Type: "car", Color: "#112233"})
		if err != nil {
			t.Fatal(err)
		}
		ids[i] = v.ID
	}
	return location.NewService(pool, vehicles), ids
}

// at builds a location with made-up coordinates.
func at(vehicleID, source string, seenAt time.Time) location.Location {
	return location.Location{VehicleID: vehicleID, Lat: 1.5, Lng: 2.5, AccuracyM: 40, SeenAt: seenAt, Source: source}
}

func save(t *testing.T, s *location.Service, l location.Location) bool {
	t.Helper()
	added, err := s.Save(context.Background(), l)
	if err != nil {
		t.Fatalf("Save: %v", err)
	}
	return added
}

func TestSaveSkipsDuplicates(t *testing.T) {
	service, ids := setup(t)
	if !save(t, service, at(ids[0], "apple", base)) {
		t.Error("the first save added nothing")
	}
	sameInstant := base.In(time.FixedZone("ICT", 7*60*60))
	if save(t, service, at(ids[0], "apple", sameInstant)) {
		t.Error("a duplicate was added")
	}
	if !save(t, service, at(ids[0], "google", base)) || !save(t, service, at(ids[1], "apple", base)) {
		t.Error("another source or vehicle at the same time was treated as a duplicate")
	}
	got, err := service.History(context.Background(), ids[0], base, base.Add(time.Hour))
	if err != nil || len(got) != 2 {
		t.Errorf("history has %d rows, err = %v, want 2", len(got), err)
	}
}

func TestSaveRejectsImpossibleValues(t *testing.T) {
	service, ids := setup(t)
	for name, change := range map[string]func(*location.Location){
		"lat":          func(l *location.Location) { l.Lat = 90.1 },
		"lat NaN":      func(l *location.Location) { l.Lat = math.NaN() },
		"lng":          func(l *location.Location) { l.Lng = -180.1 },
		"accuracy":     func(l *location.Location) { l.AccuracyM = -1 },
		"accuracy NaN": func(l *location.Location) { l.AccuracyM = math.NaN() },
		"source":       func(l *location.Location) { l.Source = "other" },
	} {
		l := at(ids[0], "apple", base)
		change(&l)
		if _, err := service.Save(context.Background(), l); err == nil {
			t.Errorf("%s: Save succeeded, want an error", name)
		}
	}
}

func TestDeleteExpiredKeepsTheNewestLocation(t *testing.T) {
	ctx := context.Background()
	service, ids := setup(t)
	now := base.Add(30 * 24 * time.Hour) // decision D6
	save(t, service, at(ids[0], "apple", base.Add(-time.Hour)))
	save(t, service, at(ids[0], "apple", base)) // exactly 30 days old is still kept
	save(t, service, at(ids[1], "apple", base.Add(-48*time.Hour)))
	save(t, service, at(ids[1], "google", base.Add(-24*time.Hour))) // the only place we know

	deleted, err := service.DeleteExpired(ctx, now)
	if err != nil || deleted != 2 {
		t.Fatalf("deleted = %d, err = %v, want 2", deleted, err)
	}
	for i, want := range []time.Time{base, base.Add(-24 * time.Hour)} {
		latest, err := service.Latest(ctx, ids[i])
		if err != nil || latest == nil || !latest.SeenAt.Equal(want) {
			t.Errorf("vehicle %d: latest = %v, err = %v, want %v", i, latest, err, want)
		}
	}
}
