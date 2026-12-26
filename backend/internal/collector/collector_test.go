package collector

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
)

func captureLogs(t *testing.T) *bytes.Buffer {
	t.Helper()
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return &logs
}

func TestFetch(t *testing.T) {
	status, body := 200, ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var got struct {
			IDs  []string `json:"ids"`
			Days int      `json:"days"`
		}
		err := json.NewDecoder(r.Body).Decode(&got)
		if err != nil || r.Method != "POST" || r.URL.Path != "/" || r.ContentLength <= 0 ||
			r.Header.Get("Content-Type") != "application/json" || !slices.Equal(got.IDs, []string{"id-1"}) || got.Days != 7 {
			t.Errorf("request = %s %s %+v, err = %v", r.Method, r.URL, got, err)
		}
		w.WriteHeader(status)
		fmt.Fprint(w, body)
	}))
	defer server.Close()
	client := newClient(server.URL)

	body = `{"results":[]}`
	if got, err := client.fetch(context.Background(), "id-1"); err != nil || len(got) != 0 {
		t.Errorf("empty = %v, %v, want no reports and no error", got, err)
	}
	body = `{"results":[{"id":"a","payload":"x","statusCode":0},{"id":5},{"id":"b","payload":"y"}],"statusCode":"200"}`
	got, err := client.fetch(context.Background(), "id-1")
	if err != nil || !slices.Equal(got, []report{{"a", "x"}, {}, {"b", "y"}}) {
		t.Errorf("one malformed report = %v, %v, want the others kept", got, err)
	}
	for _, test := range []struct {
		status int
		body   string
	}{{200, `{"results":[` + strings.Repeat("0,", maxResponseSize/2) + `0]}`}, {401, ""}, {501, ""}, {504, ""}, {200, "<html>"}, {200, "{}"}, {302, ""}} {
		status, body = test.status, test.body
		_, err := client.fetch(context.Background(), "id-1")
		var failure *fetchError
		if !errors.As(err, &failure) || (test.status != 200 && failure.status != test.status) {
			t.Errorf("%d %.20q: err = %v, want a fetchError with the status", test.status, test.body, err)
		}
	}
}

func TestFetchTimeoutAndNoServer(t *testing.T) {
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-release }))
	client := newClient(server.URL)
	client.http.Timeout = 50 * time.Millisecond
	var failure *fetchError
	if _, err := client.fetch(context.Background(), "id-1"); !errors.As(err, &failure) || failure.reason != "timeout" {
		t.Errorf("timeout: err = %v", err)
	}
	close(release)
	server.Close()
	if _, err := client.fetch(context.Background(), "id-1"); !errors.As(err, &failure) || failure.reason != "unreachable" {
		t.Errorf("no server: err = %v", err)
	}
}

// TestCollect runs whole cycles with a fake endpoint and a real database.
func TestCollect(t *testing.T) {
	logs := captureLogs(t)
	ctx := context.Background()
	pool := dbtest.New(t)
	vehicles := vehicle.NewService(pool)
	locations := location.NewService(pool, vehicles)
	var tagKeys []string

	reports := map[string][]report{}
	down := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down {
			w.WriteHeader(501)
			return
		}
		var got struct{ IDs []string }
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil || len(got.IDs) != 1 {
			t.Errorf("ids = %v, err = %v, want one tag per request", got.IDs, err)
			return
		}
		list := []map[string]any{}
		for _, r := range reports[got.IDs[0]] {
			list = append(list, map[string]any{"id": r.ID, "payload": r.Payload, "statusCode": 0})
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"results": list})
	}))
	defer server.Close()

	// Unusual numbers, so that finding one in the log can only mean a leak.
	lats, lng := []float64{11.2345678, 13.8765432}, 22.3456789
	seenAt := time.Now().UTC().Truncate(time.Second).Add(-time.Hour)
	var ids, secrets []string
	for i, name := range []string{"first-ref", "second-ref"} {
		v, err := vehicles.Create(ctx, vehicle.Input{Name: name, Type: "car", Color: "#112233"})
		if err != nil {
			t.Fatal(err)
		}
		if err := vehicles.LinkTag(ctx, v.ID, "apple", name); err != nil {
			t.Fatal(err)
		}
		key, encoded := newKey(t)
		tagKeys = append(tagKeys, name+":"+encoded)
		at := func(lat float64, seenAt time.Time) report {
			return report{key.ID(), seal(t, key, lat, lng, seenAt)}
		}
		reports[key.ID()] = []report{
			at(lats[i], seenAt), // both vehicles are seen in the same second
			{key.ID(), "broken"},
			{"another id", at(3, seenAt.Add(time.Minute)).Payload},
			at(3, time.Now().Add(time.Hour)), // would stay the latest until then
			at(3, seenAt.Add(-3*time.Hour)),  // before the tag was on this vehicle
			at(float64(i)+1.5, seenAt.Add(-time.Minute)),
		}
		ids, secrets = append(ids, v.ID), append(secrets, encoded, key.ID(), name, reports[key.ID()][0].Payload)
	}
	if _, err := pool.Exec(ctx, `UPDATE tags SET created_at = $1`, seenAt.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}

	c := New(server.URL, strings.Join(tagKeys, ","), vehicles, locations)
	c.gap = 0
	if !c.LastSuccess().IsZero() {
		t.Error("LastSuccess is set before the first cycle")
	}
	check := func() {
		t.Helper()
		for i, id := range ids {
			got, err := locations.History(ctx, id, seenAt.Add(-24*time.Hour), seenAt.Add(24*time.Hour))
			if err != nil || len(got) != 2 {
				t.Fatalf("vehicle %d has %d locations, err = %v, want 2", i, len(got), err)
			}
			latest := got[0]
			if latest.Lat != lats[i] || latest.Lng != lng || latest.AccuracyM != 40 ||
				!latest.SeenAt.Equal(seenAt) || latest.Source != "apple" {
				t.Errorf("vehicle %d: latest = %+v", i, latest)
			}
		}
	}
	for range 2 { // the second cycle gets the same reports again
		if _, err := c.cycle(ctx); err != nil {
			t.Fatal(err)
		}
		check()
	}
	if !strings.Contains(logs.String(), "received=6 saved=2 duplicate=0 discarded=3 unreadable=1") ||
		!strings.Contains(logs.String(), "received=6 saved=0 duplicate=2 discarded=3 unreadable=1") {
		t.Errorf("the counts are missing from the log:\n%s", logs)
	}

	success := c.LastSuccess()
	if success.IsZero() {
		t.Error("LastSuccess is not set after a good cycle")
	}
	down = true
	if _, err := c.cycle(ctx); err == nil {
		t.Error("the cycle succeeded while the endpoint was down")
	}
	check() // the API can still read what was saved
	if !c.LastSuccess().Equal(success) {
		t.Error("LastSuccess changed after a failed cycle")
	}
	for _, secret := range append(secrets, "11.23", "13.87", "22.34") {
		if strings.Contains(logs.String(), secret) {
			t.Errorf("the log contains private data (%d characters)", len(secret))
		}
	}
}

type fakeTags []vehicle.Tag

func (f fakeTags) Tags(context.Context, string) ([]vehicle.Tag, error) { return f, nil }

type fakeLocations struct{ err error }

func (f fakeLocations) Save(context.Context, location.Location) (bool, error) {
	return f.err == nil, f.err
}

// newFake builds a collector without a network or database, for tests with a fake clock.
func newFake(t *testing.T, tags int, fetch func() ([]report, error)) *Collector {
	list, keys := make(fakeTags, tags), map[string]Key{}
	for i := range list {
		ref := fmt.Sprint("tag-", i)
		list[i] = vehicle.Tag{ID: ref, KeyRef: ref}
		keys[ref], _ = newKey(t)
	}
	keys["tag-0"] = mustKey(t, vectorKey)
	c := New("", "", list, fakeLocations{})
	c.loadKey = func(ref string) (Key, error) { return keys[ref], nil }
	c.fetch = func(context.Context, string) ([]report, error) { return fetch() }
	return c
}

func TestRunSchedule(t *testing.T) {
	logs := captureLogs(t)
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		var at []time.Duration
		// Fails from the 3rd to the 9th call.
		c := newFake(t, 1, func() ([]report, error) {
			at = append(at, time.Since(start))
			if n := len(at); n >= 3 && n <= 9 {
				return nil, &fetchError{reason: "status", status: 501}
			}
			return nil, nil
		})
		ctx, cancel := context.WithTimeout(t.Context(), 27*time.Hour)
		defer cancel()
		c.Run(ctx)

		var gaps []time.Duration
		for i := 1; i < 11; i++ {
			gaps = append(gaps, (at[i]-at[i-1])/time.Minute)
		}
		if at[0] != 2*time.Minute || !slices.Equal(gaps, []time.Duration{5, 5, 30, 60, 120, 240, 360, 360, 360, 5}) {
			t.Errorf("first call after %v, then gaps in minutes %d", at[0], gaps)
		}
	})
	if got := strings.Count(logs.String(), "check the Apple registration"); got != 5 {
		t.Errorf("registration warnings = %d, want one for each 501 from the third on", got)
	}
}

// Only a good fetch may shorten the wait: other errors say nothing about the endpoint.
func TestBackoffSurvivesOtherErrors(t *testing.T) {
	captureLogs(t)
	synctest.Test(t, func(t *testing.T) {
		start := time.Now()
		var at []time.Duration
		c := newFake(t, 1, func() ([]report, error) { return nil, &fetchError{reason: "timeout"} })
		load := c.loadKey
		c.loadKey = func(ref string) (Key, error) {
			at = append(at, time.Since(start)/time.Minute)
			if len(at) == 3 {
				return Key{}, errors.New("no key")
			}
			return load(ref)
		}
		ctx, cancel := context.WithTimeout(t.Context(), 5*time.Hour)
		defer cancel()
		c.Run(ctx)
		if want := []time.Duration{2, 32, 92, 152, 272}; !slices.Equal(at, want) {
			t.Errorf("cycles at minutes %d, want %d", at, want)
		}
	})
}

func TestUnreadableReportsAreNotASuccess(t *testing.T) {
	logs := captureLogs(t)
	c := newFake(t, 1, func() ([]report, error) { return []report{{vectorID, "broken"}}, nil })
	fetched, err := c.cycle(t.Context())
	if !fetched || err == nil || !c.LastSuccess().IsZero() || !strings.Contains(logs.String(), "level=WARN") {
		t.Errorf("fetched = %v, err = %v, log: %s", fetched, err, logs)
	}
	// Reports of other tags say nothing about this key.
	c.fetch = func(context.Context, string) ([]report, error) { return []report{{"other", "broken"}}, nil }
	if _, err := c.cycle(t.Context()); err != nil || c.LastSuccess().IsZero() {
		t.Errorf("another tag's report: err = %v, want a success", err)
	}
}

func TestCycleSpacesTagsAndStopsAtTheFirstFailure(t *testing.T) {
	captureLogs(t)
	synctest.Test(t, func(t *testing.T) {
		start, calls := time.Now(), 0
		c := newFake(t, 3, func() ([]report, error) {
			if calls++; calls == 2 {
				return nil, &fetchError{reason: "timeout"}
			}
			return nil, nil
		})
		if _, err := c.cycle(t.Context()); err == nil || calls != 2 || time.Since(start) != 5*time.Second {
			t.Errorf("err = %v, calls = %d after %v, want an error and 2 calls 5s apart", err, calls, time.Since(start))
		}
	})
}

func TestCycleWithoutAUsableTag(t *testing.T) {
	captureLogs(t)
	fetched := 0
	fetch := func() ([]report, error) { fetched++; return nil, nil }

	none := newFake(t, 0, fetch)
	if _, err := none.cycle(t.Context()); err != nil || !none.LastSuccess().IsZero() || fetched != 0 {
		t.Errorf("no tags: err = %v, calls = %d, want nothing to happen", err, fetched)
	}

	// One missing key must not stop the other tag, but the cycle is not a success.
	c := newFake(t, 2, fetch)
	c.gap = 0
	load, loads := c.loadKey, 0
	c.loadKey = func(ref string) (Key, error) {
		if loads++; loads == 1 {
			return Key{}, errors.New("no key")
		}
		return load(ref)
	}
	if _, err := c.cycle(t.Context()); err == nil || fetched != 1 || !c.LastSuccess().IsZero() {
		t.Errorf("missing key: err = %v, calls = %d, want an error and 1 call", err, fetched)
	}
}

func TestDatabaseErrorDoesNotSlowTheSchedule(t *testing.T) {
	captureLogs(t)
	c := newFake(t, 1, func() ([]report, error) { return []report{{vectorID, vector88}}, nil })
	c.locations = fakeLocations{errors.New("database down")}
	_, err := c.cycle(t.Context())
	var failure *fetchError
	if err == nil || errors.As(err, &failure) || !c.LastSuccess().IsZero() {
		t.Errorf("err = %v, want an error that is not from the endpoint", err)
	}
}

func TestAFailingTagDoesNotBlockTheOthers(t *testing.T) {
	captureLogs(t)
	c := newFake(t, 3, nil)
	c.gap = 0
	names := map[string]string{}
	for _, tag := range c.tags.(fakeTags) {
		key, _ := c.loadKey(tag.KeyRef)
		names[key.ID()] = tag.ID
	}
	var asked []string
	c.fetch = func(_ context.Context, id string) ([]report, error) {
		asked = append(asked, names[id])
		if names[id] == "tag-0" {
			return nil, &fetchError{reason: "timeout"}
		}
		return nil, nil
	}
	for range 3 {
		_, _ = c.cycle(t.Context())
	}
	if want := []string{"tag-0", "tag-1", "tag-2", "tag-0", "tag-1", "tag-2", "tag-0"}; !slices.Equal(asked, want) {
		t.Errorf("asked %v, want %v", asked, want)
	}
}

// The endpoint works when it answers for one tag, so only that tag has a problem.
func TestAFailingTagDoesNotSlowTheOthers(t *testing.T) {
	captureLogs(t)
	synctest.Test(t, func(t *testing.T) {
		c := newFake(t, 2, nil)
		failing, _ := c.loadKey("tag-0")
		var at []time.Time
		c.fetch = func(_ context.Context, id string) ([]report, error) {
			if id == failing.ID() {
				return nil, &fetchError{reason: "timeout"}
			}
			at = append(at, time.Now())
			return nil, nil
		}
		ctx, cancel := context.WithTimeout(t.Context(), 3*time.Hour)
		defer cancel()
		c.Run(ctx)
		if len(at) < 2 {
			t.Fatalf("the working tag was fetched %d times in 3 hours", len(at))
		}
		for i := 1; i < len(at); i++ {
			if gap := at[i].Sub(at[i-1]); gap > interval+time.Minute {
				t.Fatalf("the working tag waited %v, want about %v", gap, interval)
			}
		}
	})
}

func TestSharedKeyIsNotCollected(t *testing.T) {
	captureLogs(t)
	fetched := 0
	c := newFake(t, 3, func() ([]report, error) { fetched++; return nil, nil })
	c.gap = 0
	load := c.loadKey
	c.loadKey = func(ref string) (Key, error) {
		if ref == "tag-2" {
			ref = "tag-0" // the same key under another name
		}
		return load(ref)
	}
	if _, err := c.cycle(t.Context()); err == nil || fetched != 1 || !c.LastSuccess().IsZero() {
		t.Errorf("err = %v, calls = %d, want an error and only the tag with its own key", err, fetched)
	}
}

type savedLocations struct{ count int }

func (s *savedLocations) Save(context.Context, location.Location) (bool, error) {
	s.count++
	return true, nil
}

func TestTagMovedDuringFetchIsNotSaved(t *testing.T) {
	captureLogs(t)
	saved := &savedLocations{}
	c := newFake(t, 1, nil)
	c.locations = saved
	moved := false
	c.fetch = func(context.Context, string) ([]report, error) {
		if moved {
			c.tags = fakeTags{{ID: "new-link", KeyRef: "tag-0"}}
		}
		return []report{{vectorID, vector88}}, nil
	}
	if _, err := c.cycle(t.Context()); err != nil || saved.count != 1 {
		t.Fatalf("before the move: err = %v, saved = %d, want 1", err, saved.count)
	}
	moved = true
	if _, err := c.cycle(t.Context()); err != nil || saved.count != 1 {
		t.Errorf("after the move: err = %v, saved = %d, want nothing new", err, saved.count)
	}
}

func TestPanicDoesNotStopTheServer(t *testing.T) {
	logs := captureLogs(t)
	c := newFake(t, 1, func() ([]report, error) { panic("private detail") })
	if _, err := c.cycle(t.Context()); err == nil || !c.LastSuccess().IsZero() {
		t.Errorf("err = %v, want an error", err)
	}
	if !strings.Contains(logs.String(), "level=ERROR") || strings.Contains(logs.String(), "private detail") {
		t.Errorf("want an error in the log without the panic value: %s", logs)
	}
}
