package main

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/auth"
	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/platform/database/dbtest"
	"rodyunai/backend/internal/vehicle"
)

const (
	webOrigin = "http://web.test"
	unknownID = "00000000-0000-0000-0000-000000000000"
)

type api struct {
	t         *testing.T
	handler   http.Handler
	pool      *pgxpool.Pool
	locations *location.Service
	lastFetch time.Time
	session   string // sent with every request unless empty
}

func newAPI(t *testing.T) *api {
	t.Helper()
	pool := dbtest.New(t)
	a := &api{t: t, pool: pool, locations: location.NewService(pool, vehicle.NewService(pool))}
	logins := auth.New(pool, "http://127.0.0.1:8081", vehicle.NewService(pool))
	a.handler = newHandler(pool, logins, []string{webOrigin}, func() time.Time { return a.lastFetch })
	code, err := logins.NewOwnerCode(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	a.session = a.enter(code)
	return a
}

// enter returns the cookie of a new session.
func (a *api) enter(code string) string {
	a.t.Helper()
	w := a.do("POST", "/api/login", `{"code":"`+code+`"}`)
	if w.Code != 204 {
		a.t.Fatalf("login = %d %s", w.Code, w.Body)
	}
	cookie, _, _ := strings.Cut(w.Header().Get("Set-Cookie"), ";")
	return cookie
}

// share returns a new code for a vehicle.
func (a *api) share(vehicleID string) string {
	a.t.Helper()
	return want[struct{ Code string }](a.t, a.do("POST", "/api/vehicles/"+vehicleID+"/access-code", ""), 201).Code
}

func (a *api) do(method, path, body string, headers ...string) *httptest.ResponseRecorder {
	a.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if a.session != "" {
		r.Header.Set("Cookie", a.session)
	}
	for i := 0; i < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	a.handler.ServeHTTP(w, r)
	return w
}

// want checks the status and decodes the body into a T.
func want[T any](t *testing.T, w *httptest.ResponseRecorder, status int) T {
	t.Helper()
	var got T
	if w.Code != status {
		t.Fatalf("status = %d, want %d, body: %s", w.Code, status, w.Body)
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode %q: %v", w.Body, err)
	}
	return got
}

type errorBody struct {
	Error struct{ Code, Message string }
}

func wantError(t *testing.T, w *httptest.ResponseRecorder, status int, code string) {
	t.Helper()
	got := want[errorBody](t, w, status)
	if got.Error.Code != code || got.Error.Message == "" {
		t.Fatalf("error = %+v, want code %q and a message", got.Error, code)
	}
}

func (a *api) create(name string) vehicle.Vehicle {
	a.t.Helper()
	body := `{"name":"` + name + `","type":"car","color":"#F96D8B"}`
	return want[vehicle.Vehicle](a.t, a.do("POST", "/api/vehicles", body), 201)
}

func (a *api) see(vehicleID, source, seenAt string) {
	a.t.Helper()
	at, err := time.Parse(time.RFC3339, seenAt)
	if err != nil {
		a.t.Fatal(err)
	}
	_, err = a.locations.Save(context.Background(), location.Location{
		VehicleID: vehicleID, Lat: 1.5, Lng: 2.5, AccuracyM: 40, SeenAt: at, Source: source,
	})
	if err != nil {
		a.t.Fatal(err)
	}
}

func TestVehicleLifecycle(t *testing.T) {
	a := newAPI(t)
	if body := strings.TrimSpace(a.do("GET", "/api/vehicles", "").Body.String()); body != "[]" {
		t.Fatalf("empty list = %s, want []", body)
	}

	w := a.do("POST", "/api/vehicles", `{"name":"  รถของฉัน ","type":"motorcycle","color":"#2ACFB4"}`)
	created := want[map[string]any](t, w, 201)
	if len(created) != 4 || created["name"] != "รถของฉัน" || created["type"] != "motorcycle" || created["color"] != "#2ACFB4" {
		t.Fatalf("created = %v, want exactly id, name, type, color", created)
	}
	id := created["id"].(string)
	second := a.create("second")

	patched := want[vehicle.Vehicle](t, a.do("PATCH", "/api/vehicles/"+id, `{"name":"ใหม่"}`), 200)
	if patched != (vehicle.Vehicle{ID: id, Name: "ใหม่", Type: "motorcycle", Color: "#2ACFB4"}) {
		t.Fatalf("patched = %+v, want only the name to change", patched)
	}
	if got := want[vehicle.Vehicle](t, a.do("PATCH", "/api/vehicles/"+id, `{}`), 200); got != patched {
		t.Fatalf("empty patch = %+v, want %+v", got, patched)
	}
	list := want[[]vehicle.Vehicle](t, a.do("GET", "/api/vehicles", ""), 200)
	if !slices.Equal(list, []vehicle.Vehicle{patched, second}) {
		t.Fatalf("list = %+v, want creation order", list)
	}

	// Decision D5: history and tags go with the vehicle.
	a.see(id, "apple", "2026-01-10T00:00:00Z")
	if err := vehicle.NewService(a.pool).LinkTag(context.Background(), id, "apple", "tag-1"); err != nil {
		t.Fatal(err)
	}
	if w := a.do("DELETE", "/api/vehicles/"+id, ""); w.Code != 204 || w.Body.Len() != 0 {
		t.Fatalf("delete = %d %q, want 204 without a body", w.Code, w.Body)
	}
	var left int
	err := a.pool.QueryRow(context.Background(),
		`SELECT (SELECT count(*) FROM locations) + (SELECT count(*) FROM tags)`).Scan(&left)
	if err != nil || left != 0 {
		t.Fatalf("rows left = %d, err = %v, want 0", left, err)
	}
	wantError(t, a.do("DELETE", "/api/vehicles/"+id, ""), 404, "not_found")
}

func TestVehicleValidation(t *testing.T) {
	a := newAPI(t)
	id := a.create("valid").ID
	for name, body := range map[string]string{
		"not JSON":          `{`,
		"empty body":        ``,
		"two values":        `{"name":"a","type":"car","color":"#112233"}{}`,
		"unknown field":     `{"name":"a","type":"car","color":"#112233","keyRef":"x"}`,
		"wrong field type":  `{"name":1,"type":"car","color":"#112233"}`,
		"missing name":      `{"type":"car","color":"#112233"}`,
		"blank name":        `{"name":"  ","type":"car","color":"#112233"}`,
		"long name":         `{"name":"` + strings.Repeat("ก", 61) + `","type":"car","color":"#112233"}`,
		"control character": `{"name":"a\u0000b","type":"car","color":"#112233"}`,
		"unknown type":      `{"name":"a","type":"boat","color":"#112233"}`,
		"color name":        `{"name":"a","type":"car","color":"red"}`,
		"too large":         `{"name":"` + strings.Repeat("a", 1<<20) + `","type":"car","color":"#112233"}`,
	} {
		t.Run("create "+name, func(t *testing.T) {
			wantError(t, a.do("POST", "/api/vehicles", body), 400, "invalid_input")
		})
	}
	for name, body := range map[string]string{
		"empty name": `{"name":""}`,
		"null name":  `{"name":null}`,
		"bad type":   `{"type":""}`,
		"bad color":  `{"color":"#12"}`,
	} {
		t.Run("patch "+name, func(t *testing.T) {
			wantError(t, a.do("PATCH", "/api/vehicles/"+id, body), 400, "invalid_input")
		})
	}
	longest := `{"name":"` + strings.Repeat("ก", 60) + `"}`
	want[vehicle.Vehicle](t, a.do("PATCH", "/api/vehicles/"+id, longest), 200)
}

func TestUnknownVehicleAndRoute(t *testing.T) {
	a := newAPI(t)
	for _, id := range []string{unknownID, "not-a-uuid"} {
		path := "/api/vehicles/" + id
		wantError(t, a.do("PATCH", path, `{"name":"a"}`), 404, "not_found")
		wantError(t, a.do("DELETE", path, ""), 404, "not_found")
		wantError(t, a.do("GET", path+"/latest", ""), 404, "not_found")
		wantError(t, a.do("GET", path+"/history?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z", ""), 404, "not_found")
	}
	wantError(t, a.do("GET", "/api/nope", ""), 404, "not_found")
}

func TestLatest(t *testing.T) {
	a := newAPI(t)
	id := a.create("car").ID
	w := a.do("GET", "/api/vehicles/"+id+"/latest", "")
	if w.Code != 200 || strings.TrimSpace(w.Body.String()) != "null" {
		t.Fatalf("never seen = %d %s, want 200 null", w.Code, w.Body)
	}

	a.see(id, "apple", "2026-01-10T08:00:00Z")
	a.see(id, "google", "2026-01-10T16:30:00+07:00") // 09:30 UTC, the newest
	a.see(id, "apple", "2026-01-10T09:00:00Z")
	got := want[map[string]any](t, a.do("GET", "/api/vehicles/"+id+"/latest", ""), 200)
	if got["id"] == "" || got["id"] == nil {
		t.Error("id is missing")
	}
	delete(got, "id")
	wantFields := map[string]any{
		"vehicleId": id, "lat": 1.5, "lng": 2.5, "accuracyM": 40.0,
		"seenAt": "2026-01-10T09:30:00Z", "source": "google",
	}
	if len(got) != len(wantFields) {
		t.Errorf("fields = %v, want %v", got, wantFields)
	}
	for key, value := range wantFields {
		if got[key] != value {
			t.Errorf("%s = %v, want %v", key, got[key], value)
		}
	}
}

func TestHistory(t *testing.T) {
	a := newAPI(t)
	id, other := a.create("car").ID, a.create("other").ID
	for _, at := range []string{
		"2026-01-09T16:59:59Z", // just before the day starts in Bangkok
		"2026-01-09T17:00:00Z", // from is included
		"2026-01-10T12:00:00Z",
		"2026-01-10T17:00:00Z", // to is excluded
	} {
		a.see(id, "apple", at)
	}
	a.see(other, "apple", "2026-01-10T12:00:00Z")

	history := func(vehicleID, from, to string) *httptest.ResponseRecorder {
		query := url.Values{"from": {from}, "to": {to}}
		return a.do("GET", "/api/vehicles/"+vehicleID+"/history?"+query.Encode(), "")
	}
	wantTimes := []string{"2026-01-10T12:00:00Z", "2026-01-09T17:00:00Z"}
	for name, r := range map[string][2]string{
		"Bangkok offset": {"2026-01-10T00:00:00+07:00", "2026-01-11T00:00:00+07:00"},
		"UTC":            {"2026-01-09T17:00:00.000Z", "2026-01-10T17:00:00.000Z"},
	} {
		var times []string
		for _, l := range want[[]map[string]any](t, history(id, r[0], r[1]), 200) {
			times = append(times, l["seenAt"].(string))
		}
		if !slices.Equal(times, wantTimes) {
			t.Errorf("%s: times = %v, want %v", name, times, wantTimes)
		}
	}

	// Decision D6: at most 31 days at a time.
	w := history(id, "2026-03-01T00:00:00Z", "2026-04-01T00:00:00Z")
	if body := strings.TrimSpace(w.Body.String()); w.Code != 200 || body != "[]" {
		t.Errorf("31 empty days = %d %s, want 200 []", w.Code, body)
	}
	for name, r := range map[string][2]string{
		"longer than 31 days": {"2026-03-01T00:00:00Z", "2026-04-01T00:00:01Z"},
		"equal":               {"2026-01-10T00:00:00Z", "2026-01-10T00:00:00Z"},
		"reversed":            {"2026-01-11T00:00:00Z", "2026-01-10T00:00:00Z"},
		"missing from":        {"", "2026-01-10T00:00:00Z"},
		"missing to":          {"2026-01-10T00:00:00Z", ""},
		"no timezone":         {"2026-01-10T00:00:00", "2026-01-11T00:00:00"},
		"date only":           {"2026-01-10", "2026-01-11"},
	} {
		t.Run(name, func(t *testing.T) { wantError(t, history(id, r[0], r[1]), 400, "invalid_input") })
	}
}

func TestHealth(t *testing.T) {
	a := newAPI(t)
	health := func() map[string]any {
		t.Helper()
		return want[map[string]any](t, a.do("GET", "/api/health", ""), 200)
	}
	// The API stays healthy while the collector has never run or has stopped.
	if got := health(); len(got) != 2 || got["status"] != "ok" || got["collectorLastSuccessAt"] != nil {
		t.Errorf("health = %v, want ok and null", got)
	}
	a.lastFetch = time.Date(2026, 1, 1, 7, 0, 0, 0, time.FixedZone("ICT", 7*60*60))
	if got := health(); got["collectorLastSuccessAt"] != "2026-01-01T00:00:00Z" {
		t.Errorf("health = %v, want the last success in UTC", got)
	}
}

func TestDatabaseDownHidesDetails(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(previous) })

	a := newAPI(t)
	a.pool.Close()
	wantError(t, a.do("GET", "/api/health", ""), 503, "unavailable")
	wantError(t, a.do("POST", "/api/login", `{"code":"0000-0000-0000-0000"}`), 500, "internal")
	w := a.do("GET", "/api/vehicles", "")
	wantError(t, w, 500, "internal")
	if strings.Contains(w.Body.String(), "pool") {
		t.Errorf("the response shows an internal error: %s", w.Body)
	}
	if !strings.Contains(logs.String(), "closed pool") {
		t.Errorf("the internal error was not logged: %s", logs.String())
	}
}

func TestCrossOrigin(t *testing.T) {
	a := newAPI(t)
	w := a.do("OPTIONS", "/api/vehicles/x", "", "Origin", webOrigin, "Access-Control-Request-Method", "PATCH")
	if w.Code != 204 || w.Header().Get("Access-Control-Allow-Origin") != webOrigin ||
		!strings.Contains(w.Header().Get("Access-Control-Allow-Methods"), "PATCH") ||
		w.Header().Get("Access-Control-Allow-Headers") != "Content-Type" ||
		w.Header().Get("Access-Control-Allow-Credentials") != "true" {
		t.Errorf("preflight = %d %v", w.Code, w.Header())
	}
	w = a.do("GET", "/api/vehicles", "", "Origin", webOrigin)
	if w.Header().Get("Access-Control-Allow-Origin") != webOrigin || w.Header().Get("Vary") != "Origin" {
		t.Errorf("allowed origin headers = %v", w.Header())
	}

	body := `{"name":"a","type":"car","color":"#112233"}`
	if w := a.do("POST", "/api/vehicles", body, "Origin", webOrigin, "Sec-Fetch-Site", "cross-site"); w.Code != 201 {
		t.Errorf("POST from the website = %d %s, want 201", w.Code, w.Body)
	}
	evil := []string{"Origin", "http://evil.test", "Sec-Fetch-Site", "cross-site"}
	refused := a.do("GET", "/api/vehicles", "", evil...).Header()
	if refused.Get("Access-Control-Allow-Origin") != "" || refused.Get("Access-Control-Allow-Credentials") != "" {
		t.Errorf("another origin was allowed: %v", refused)
	}
	wantError(t, a.do("POST", "/api/login", `{"code":"0000-0000-0000-0000"}`, evil...), 403, "forbidden")
	// Browsers send this without a preflight, so the server itself must refuse it.
	wantError(t, a.do("POST", "/api/vehicles", body, evil...), 403, "forbidden")
}

func TestEverythingNeedsLogin(t *testing.T) {
	a := newAPI(t)
	id := a.create("car").ID
	a.lastFetch = time.Now()
	a.session = ""
	for _, route := range [][2]string{
		{"GET", "/api/vehicles"},
		{"POST", "/api/vehicles"},
		{"PATCH", "/api/vehicles/" + id},
		{"DELETE", "/api/vehicles/" + id},
		{"GET", "/api/vehicles/" + id + "/latest"},
		{"GET", "/api/vehicles/" + id + "/history?from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z"},
		{"GET", "/api/vehicles/" + id + "/access-code"},
		{"POST", "/api/vehicles/" + id + "/access-code"},
		{"DELETE", "/api/vehicles/" + id + "/access-code"},
		{"GET", "/api/auth/google"},
		{"GET", "/api/nope"}, // an endpoint added later is closed as well
		{"GET", "/"},
		{"HEAD", "/api/vehicles"},
		{"GET", "/api/login"},
		{"DELETE", "/api/session"},
		{"OPTIONS", "/api/vehicles"},
	} {
		wantError(t, a.do(route[0], route[1], `{"name":"a"}`), 401, "unauthorized")
	}
	if got := want[map[string]any](t, a.do("GET", "/api/health", ""), 200); len(got) != 1 || got["status"] != "ok" {
		t.Errorf("health without login = %v, want only the status", got)
	}
}

func TestAccessCodes(t *testing.T) {
	a := newAPI(t)
	id := a.create("car").ID
	path := "/api/vehicles/" + id + "/access-code"
	created := func() any {
		t.Helper()
		got := want[map[string]any](t, a.do("GET", path, ""), 200)
		if len(got) != 1 {
			t.Errorf("access code = %v, want only createdAt", got)
		}
		return got["createdAt"]
	}
	if created() != nil {
		t.Error("a new vehicle has a code")
	}
	first := a.share(id)
	if created() == nil {
		t.Error("createdAt is missing")
	}
	if second := a.share(id); second == first {
		t.Error("the code did not change")
	}
	for range 2 { // deleting twice has the same result
		if w := a.do("DELETE", path, ""); w.Code != 204 {
			t.Errorf("delete = %d %s", w.Code, w.Body)
		}
	}
	if created() != nil {
		t.Error("the code is still there")
	}
	for _, unknown := range []string{unknownID, "not-a-uuid"} {
		for _, method := range []string{"GET", "POST", "DELETE"} {
			wantError(t, a.do(method, "/api/vehicles/"+unknown+"/access-code", ""), 404, "not_found")
		}
	}
}

func TestCodesStayOutOfLogsAndCaches(t *testing.T) {
	var logs bytes.Buffer
	previous := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(previous) })

	a := newAPI(t)
	id := a.create("car").ID
	w := a.do("POST", "/api/vehicles/"+id+"/access-code", "")
	code := want[map[string]string](t, w, 201)["code"]
	if got := w.Header().Get("Cache-Control"); got != "no-store" {
		t.Errorf("Cache-Control = %q, want no-store", got)
	}
	session := a.enter(code)
	a.pool.Close() // errors are logged
	wantError(t, a.do("POST", "/api/login", `{"code":"`+code+`"}`), 500, "internal")
	a.session = session
	wantError(t, a.do("GET", "/api/vehicles", ""), 500, "internal")
	if logs.Len() == 0 {
		t.Error("nothing was logged, so this test proves nothing")
	}
	for _, secret := range []string{code, strings.ReplaceAll(code, "-", ""), session[strings.Index(session, "=")+1:]} {
		if strings.Contains(logs.String(), secret) {
			t.Error("a code or session is in the log")
		}
	}
}

func TestViewerSeesOneVehicleOnly(t *testing.T) {
	a := newAPI(t)
	mine, other := a.create("mine"), a.create("other")
	const day = "/history?from=2026-01-10T00:00:00Z&to=2026-01-11T00:00:00Z"
	for _, v := range []vehicle.Vehicle{mine, other} {
		a.see(v.ID, "apple", "2026-01-10T08:00:00Z")
	}
	a.lastFetch = time.Now()
	owner := a.session
	a.session = a.enter(a.share(mine.ID))

	list := want[[]vehicle.Vehicle](t, a.do("GET", "/api/vehicles", ""), 200)
	if !slices.Equal(list, []vehicle.Vehicle{mine}) {
		t.Errorf("list = %+v, want only the shared vehicle", list)
	}
	if got := want[location.Location](t, a.do("GET", "/api/vehicles/"+mine.ID+"/latest", ""), 200); got.VehicleID != mine.ID {
		t.Errorf("latest = %+v", got)
	}
	if got := want[[]location.Location](t, a.do("GET", "/api/vehicles/"+mine.ID+day, ""), 200); len(got) != 1 {
		t.Errorf("history = %+v", got)
	}
	// Another vehicle must look the same as one that does not exist.
	for _, id := range []string{other.ID, unknownID, "not-a-uuid", strings.ToUpper(other.ID)} {
		for _, rest := range []string{"/latest", day} {
			w := a.do("GET", "/api/vehicles/"+id+rest, "")
			if wantError(t, w, 404, "not_found"); w.Body.String() != a.do("GET", "/api/vehicles/"+unknownID+rest, "").Body.String() {
				t.Errorf("the answer for %s differs: %s", rest, w.Body)
			}
		}
	}
	for _, id := range []string{mine.ID, other.ID} {
		for _, route := range [][2]string{
			{"POST", "/api/vehicles"},
			{"PATCH", "/api/vehicles/" + id},
			{"DELETE", "/api/vehicles/" + id},
			{"GET", "/api/vehicles/" + id + "/access-code"},
			{"POST", "/api/vehicles/" + id + "/access-code"},
			{"DELETE", "/api/vehicles/" + id + "/access-code"},
			{"GET", "/api/nope"}, // an endpoint added later is for the owner
			{"GET", "/"},
		} {
			wantError(t, a.do(route[0], route[1], `{"name":"changed"}`), 403, "forbidden")
		}
	}
	if got := want[map[string]any](t, a.do("GET", "/api/health", ""), 200); len(got) != 1 {
		t.Errorf("health for a viewer = %v, want only the status", got)
	}

	viewer := a.session
	a.session = owner
	if got := want[[]vehicle.Vehicle](t, a.do("GET", "/api/vehicles", ""), 200); !slices.Equal(got, []vehicle.Vehicle{mine, other}) {
		t.Errorf("the viewer changed something: %+v", got)
	}
	if w := a.do("DELETE", "/api/vehicles/"+mine.ID, ""); w.Code != 204 {
		t.Fatalf("delete = %d", w.Code)
	}
	a.session = viewer
	wantError(t, a.do("GET", "/api/vehicles", ""), 401, "unauthorized")
}
