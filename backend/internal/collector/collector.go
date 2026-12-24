// Package collector fetches encrypted reports from Macless-Haystack, decrypts them, and
// saves them as locations. It never logs keys, key names, report contents, or places.
package collector

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"sync/atomic"
	"time"

	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/vehicle"
)

const (
	source = "apple"

	// The limits of Apple are unknown, so these stay gentle. PLANS.md explains them.
	startDelay = 2 * time.Minute
	interval   = 15 * time.Minute // decision D7
	maxBackoff = 6 * time.Hour
	tagGap     = 5 * time.Second

	// A report from the future would stay the latest location until that time.
	maxClockSkew = 10 * time.Minute
	// Warn the owner after this many refusals in a row.
	rejectedLimit = 3
)

// Tags is what this package needs from the vehicle module.
type Tags interface {
	Tags(ctx context.Context, source string) ([]vehicle.Tag, error)
}

// Locations is what this package needs from the location module.
type Locations interface {
	Save(ctx context.Context, l location.Location) (bool, error)
}

type Collector struct {
	tags        Tags
	locations   Locations
	loadKey     func(ref string) (Key, error)
	fetch       func(ctx context.Context, id string) ([]report, error)
	gap         time.Duration
	lastSuccess atomic.Int64 // Unix milliseconds, 0 for never
}

// New builds a collector. keyDir holds one <key-ref>.keys file for each tag.
func New(url, keyDir string, tags Tags, locations Locations) *Collector {
	return &Collector{
		tags:      tags,
		locations: locations,
		loadKey:   func(ref string) (Key, error) { return loadKey(keyDir, ref) },
		fetch:     newClient(url).fetch,
		gap:       tagGap,
	}
}

// LastSuccess is when a cycle last finished without any error. It is the zero time when
// that has not happened since the server started.
func (c *Collector) LastSuccess() time.Time {
	if ms := c.lastSuccess.Load(); ms != 0 {
		return time.UnixMilli(ms)
	}
	return time.Time{}
}

// Run collects until ctx ends. The next cycle is planned only after the current one
// ends, so cycles never overlap.
func (c *Collector) Run(ctx context.Context) {
	wait, failures, rejected := startDelay, 0, 0
	for sleep(ctx, wait) {
		err := c.cycle(ctx)
		if ctx.Err() != nil {
			return
		}
		wait = interval
		var failure *fetchError
		if !errors.As(err, &failure) {
			failures, rejected = 0, 0
			continue
		}
		failures++
		for range failures {
			wait = min(wait*2, maxBackoff)
		}
		if failure.status != http.StatusNotImplemented {
			rejected = 0
		} else if rejected++; rejected >= rejectedLimit {
			slog.Error("Macless-Haystack keeps failing: check the Apple registration", "times", rejected)
		}
		slog.Warn("the collector will wait longer", "minutes", int(wait.Minutes()))
	}
}

// cycle collects every tag once. It stops at the first endpoint error, because the next
// tag would most likely fail too.
func (c *Collector) cycle(ctx context.Context) error {
	tags, err := c.tags.Tags(ctx, source)
	if err != nil {
		slog.Error("could not list the tags", "error", err)
		return err
	}
	var problems error
	fetched := false
	for _, tag := range tags {
		key, err := c.loadKey(tag.KeyRef)
		if err != nil {
			slog.Error("could not load the key of a tag", "tag", tag.ID, "error", err)
			problems = errors.Join(problems, err)
			continue
		}
		if fetched && !sleep(ctx, c.gap) {
			return ctx.Err()
		}
		fetched = true
		started := time.Now()
		reports, err := c.fetch(ctx, key.ID())
		if err != nil {
			if ctx.Err() == nil {
				slog.Error("could not fetch reports", "tag", tag.ID, "duration", time.Since(started), "error", err)
			}
			return errors.Join(problems, err)
		}
		problems = errors.Join(problems, c.save(ctx, tag, key, reports, started))
	}
	if fetched && problems == nil {
		c.lastSuccess.Store(time.Now().UnixMilli())
	}
	return problems
}

func (c *Collector) save(ctx context.Context, tag vehicle.Tag, key Key, reports []report, started time.Time) error {
	var saved, duplicate, discarded int
	var problem error
	for _, r := range reports {
		s, err := key.open(r.Payload)
		if err != nil || r.ID != key.ID() ||
			s.SeenAt.After(time.Now().Add(maxClockSkew)) ||
			s.SeenAt.Before(tag.LinkedAt) { // the tag was somewhere else then
			discarded++
			continue
		}
		added, err := c.locations.Save(ctx, location.Location{
			VehicleID: tag.VehicleID, Lat: s.Lat, Lng: s.Lng, AccuracyM: s.AccuracyM, SeenAt: s.SeenAt, Source: source,
		})
		switch {
		case err != nil:
			problem = err
		case added:
			saved++
		default:
			duplicate++
		}
	}
	slog.Info("collected reports", "tag", tag.ID, "received", len(reports), "saved", saved,
		"duplicate", duplicate, "discarded", discarded, "duration", time.Since(started))
	if problem != nil {
		slog.Error("could not save some locations", "tag", tag.ID,
			"count", len(reports)-saved-duplicate-discarded, "error", problem)
	}
	return problem
}

// sleep reports false when ctx ends first.
func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}
