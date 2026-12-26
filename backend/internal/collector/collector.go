// Package collector fetches encrypted reports from Macless-Haystack, decrypts them, and
// saves them as locations. It never logs keys, key names, report contents, or places.
package collector

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"sync/atomic"
	"time"

	"rodyunai/backend/internal/location"
	"rodyunai/backend/internal/vehicle"
)

const (
	source = "apple"

	// The limits of Apple are unknown, so these stay gentle. PLANS.md explains them.
	startDelay = 2 * time.Minute
	interval   = 5 * time.Minute // decision D7
	minBackoff = 30 * time.Minute
	maxBackoff = 6 * time.Hour
	tagGap     = 5 * time.Second

	// A report from the future would stay the latest location until that time.
	maxClockSkew = 10 * time.Minute
	// A database that hangs must not stop the collector silently.
	databaseTimeout = time.Minute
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
	failedTag   string       // the tag whose fetch failed last, used only by cycle
	lastSuccess atomic.Int64 // Unix milliseconds, 0 for never
}

// New builds a collector. tagKeys holds the private keys as "name:key,name:key".
func New(url, tagKeys string, tags Tags, locations Locations) *Collector {
	return &Collector{
		tags:      tags,
		locations: locations,
		loadKey:   func(ref string) (Key, error) { return findKey(tagKeys, ref) },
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
		answered, err := c.cycle(ctx)
		if ctx.Err() != nil {
			return
		}
		var failure *fetchError
		failed := errors.As(err, &failure)
		if answered { // the endpoint works, even when it failed for another tag
			failures, rejected = 0, 0
		} else if failed {
			failures++
		} // otherwise nothing was asked, so the endpoint may still be failing
		wait = interval
		if failures > 0 {
			wait = minBackoff
			for range failures - 1 {
				wait = min(wait*2, maxBackoff)
			}
		}
		if !failed || answered {
			continue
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
// tag would most likely fail too. answered reports whether it answered for at least one tag.
func (c *Collector) cycle(ctx context.Context) (answered bool, problems error) {
	defer func() {
		if v := recover(); v != nil { // the API must keep running
			slog.Error("the collector panicked", "type", fmt.Sprintf("%T", v))
			problems = errors.New("the collector panicked")
		}
	}()
	tags, err := c.list(ctx)
	if err != nil {
		slog.Error("could not list the tags", "error", err)
		return false, err
	}
	// Start after the tag that failed last time, so that it cannot block the others.
	if i := slices.IndexFunc(tags, func(t vehicle.Tag) bool { return t.ID == c.failedTag }); i >= 0 {
		tags = slices.Concat(tags[i+1:], tags[:i+1])
	}
	c.failedTag = ""

	keys, problems := c.loadKeys(tags)
	asked := false
	for _, tag := range tags {
		key, ok := keys[tag.ID]
		if !ok {
			continue
		}
		if asked && !sleep(ctx, c.gap) {
			return answered, ctx.Err()
		}
		asked = true
		started := time.Now()
		reports, err := c.fetch(ctx, key.ID())
		if err != nil {
			if ctx.Err() == nil {
				slog.Error("could not fetch reports", "tag", tag.ID, "duration", time.Since(started), "error", err)
			}
			c.failedTag = tag.ID
			return answered, errors.Join(problems, err)
		}
		answered = true
		// Linking a tag again gives it a new id, and fetching can take over a minute.
		current, err := c.list(ctx)
		if err != nil {
			slog.Error("could not list the tags", "error", err)
			problems = errors.Join(problems, err)
			continue
		}
		if !slices.ContainsFunc(current, func(t vehicle.Tag) bool { return t.ID == tag.ID }) {
			slog.Info("skipped a tag that was moved or removed", "tag", tag.ID)
			continue
		}
		problems = errors.Join(problems, c.save(ctx, tag, key, reports, started))
	}
	if answered && problems == nil {
		c.lastSuccess.Store(time.Now().UnixMilli())
	}
	return answered, problems
}

func (c *Collector) list(ctx context.Context) ([]vehicle.Tag, error) {
	ctx, cancel := context.WithTimeout(ctx, databaseTimeout)
	defer cancel()
	return c.tags.Tags(ctx, source)
}

// loadKeys returns the usable keys by tag id. When two tags share a key, neither is
// used: there is no way to tell which vehicle a report belongs to.
func (c *Collector) loadKeys(tags []vehicle.Tag) (map[string]Key, error) {
	keys, uses := map[string]Key{}, map[string]int{}
	var problems error
	for _, tag := range tags {
		key, err := c.loadKey(tag.KeyRef)
		if err != nil {
			slog.Error("could not load the key of a tag", "tag", tag.ID, "error", err)
			problems = errors.Join(problems, err)
			continue
		}
		keys[tag.ID] = key
		uses[key.ID()]++
	}
	for tagID, key := range keys {
		if uses[key.ID()] > 1 {
			slog.Error("skipped a tag because another tag has the same key", "tag", tagID)
			problems = errors.Join(problems, errors.New("two tags have the same key"))
			delete(keys, tagID)
		}
	}
	return keys, problems
}

func (c *Collector) save(ctx context.Context, tag vehicle.Tag, key Key, reports []report, started time.Time) error {
	ctx, cancel := context.WithTimeout(ctx, databaseTimeout)
	defer cancel()
	var saved, duplicate, discarded, foreign, unreadable, unsaved int
	var problem error
	for _, r := range reports {
		if r.ID != key.ID() {
			foreign++
			discarded++
			continue
		}
		s, err := key.open(r.Payload)
		if err != nil {
			unreadable++
			continue
		}
		if s.SeenAt.After(time.Now().Add(maxClockSkew)) ||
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
			unsaved++
		case added:
			saved++
		default:
			duplicate++
		}
	}
	slog.Info("collected reports", "tag", tag.ID, "received", len(reports), "saved", saved,
		"duplicate", duplicate, "discarded", discarded, "unreadable", unreadable, "duration", time.Since(started))
	if problem != nil {
		slog.Error("could not save some locations", "tag", tag.ID,
			"count", unsaved, "error", problem)
	}
	if unreadable > 0 {
		slog.Warn("some reports of this tag could not be read", "tag", tag.ID, "count", unreadable)
		if unreadable == len(reports)-foreign {
			problem = errors.Join(problem, errors.New("no report of this tag could be read: the key or the format is wrong"))
		}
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
