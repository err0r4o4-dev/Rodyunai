// Package vehicle owns vehicles and the tags attached to them.
package vehicle

import (
	"context"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/platform/apperr"
)

type Vehicle struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Type  string `json:"type"`
	Color string `json:"color"`
}

type Input struct {
	Name  string `json:"name"`
	Type  string `json:"type"`
	Color string `json:"color"`
}

// Patch changes only the fields that are not nil.
type Patch struct {
	Name, Type, Color *string
}

// Tag is a tracker on a vehicle. It is for the backend only and has no JSON form.
type Tag struct {
	ID        string
	VehicleID string
	KeyRef    string // the name of a key, never the key itself
	LinkedAt  time.Time
}

const maxNameLength = 60

var (
	types         = []string{"motorcycle", "car", "bicycle", "other"}
	sources       = []string{"apple", "google"}
	colorPattern  = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)
	idPattern     = regexp.MustCompile(`^[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}$`)
	keyRefPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)

	// ErrNotFound is the answer for a vehicle that does not exist.
	ErrNotFound = apperr.New(apperr.NotFound, "vehicle not found")
)

type Service struct{ repo repository }

func NewService(pool *pgxpool.Pool) *Service { return &Service{repository{pool}} }

func (s *Service) List(ctx context.Context) ([]Vehicle, error) { return s.repo.list(ctx) }

func (s *Service) Get(ctx context.Context, id string) (Vehicle, error) {
	if !idPattern.MatchString(id) {
		return Vehicle{}, ErrNotFound
	}
	return s.repo.get(ctx, id)
}

func (s *Service) Create(ctx context.Context, input Input) (Vehicle, error) {
	if err := clean(&input.Name, &input.Type, &input.Color); err != nil {
		return Vehicle{}, err
	}
	return s.repo.create(ctx, input)
}

func (s *Service) Update(ctx context.Context, id string, patch Patch) (Vehicle, error) {
	if err := clean(patch.Name, patch.Type, patch.Color); err != nil {
		return Vehicle{}, err
	}
	if !idPattern.MatchString(id) {
		return Vehicle{}, ErrNotFound
	}
	return s.repo.update(ctx, id, patch)
}

// Delete also removes the vehicle's tags and locations.
func (s *Service) Delete(ctx context.Context, id string) error {
	if !idPattern.MatchString(id) {
		return ErrNotFound
	}
	return s.repo.delete(ctx, id)
}

// RequireExists returns a NotFound error when there is no such vehicle.
func (s *Service) RequireExists(ctx context.Context, id string) error {
	if !idPattern.MatchString(id) {
		return ErrNotFound
	}
	return s.repo.requireExists(ctx, id)
}

// LinkTag attaches a tag to a vehicle. It replaces the vehicle's tag for that source
// and detaches the tag from any other vehicle. keyRef names a key; it is not the key.
func (s *Service) LinkTag(ctx context.Context, vehicleID, source, keyRef string) error {
	if !slices.Contains(sources, source) {
		return apperr.New(apperr.Invalid, "source must be one of: "+strings.Join(sources, ", "))
	}
	if !keyRefPattern.MatchString(keyRef) {
		// Do not repeat the value: it could be a key pasted by mistake.
		return apperr.New(apperr.Invalid, "key reference must be 1-32 letters, digits, hyphens, or underscores")
	}
	if err := s.RequireExists(ctx, vehicleID); err != nil {
		return err
	}
	return s.repo.linkTag(ctx, vehicleID, source, keyRef)
}

// Tags lists the tags of one source.
func (s *Service) Tags(ctx context.Context, source string) ([]Tag, error) {
	return s.repo.tags(ctx, source)
}

// clean trims the name and validates every field that is not nil.
func clean(name, kind, color *string) error {
	if name != nil {
		*name = strings.TrimSpace(*name)
		length := utf8.RuneCountInString(*name)
		if length == 0 || length > maxNameLength || strings.ContainsFunc(*name, unicode.IsControl) {
			return apperr.New(apperr.Invalid, "name must be 1-60 characters without control characters")
		}
	}
	if kind != nil && !slices.Contains(types, *kind) {
		return apperr.New(apperr.Invalid, "type must be one of: "+strings.Join(types, ", "))
	}
	if color != nil && !colorPattern.MatchString(*color) {
		return apperr.New(apperr.Invalid, "color must look like #RRGGBB")
	}
	return nil
}
