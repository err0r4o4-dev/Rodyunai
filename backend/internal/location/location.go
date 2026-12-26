// Package location owns where and when vehicles were seen.
package location

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/platform/apperr"
)

const (
	day = 24 * time.Hour
	// Retention is how long history is kept. The newest location is always kept.
	Retention = 30 * day // decision D6
	maxRange  = 31 * day
)

type Location struct {
	ID        string    `json:"id"`
	VehicleID string    `json:"vehicleId"`
	Lat       float64   `json:"lat"`
	Lng       float64   `json:"lng"`
	AccuracyM float64   `json:"accuracyM"`
	SeenAt    time.Time `json:"seenAt"`
	Source    string    `json:"source"`
}

// Vehicles is what this package needs from the vehicle module.
type Vehicles interface {
	RequireExists(ctx context.Context, id string) error
}

type Service struct {
	repo     repository
	vehicles Vehicles
}

func NewService(pool *pgxpool.Pool, vehicles Vehicles) *Service {
	return &Service{repository{pool}, vehicles}
}

// Latest returns nil when the vehicle has never been seen.
func (s *Service) Latest(ctx context.Context, vehicleID string) (*Location, error) {
	if err := s.vehicles.RequireExists(ctx, vehicleID); err != nil {
		return nil, err
	}
	return s.repo.latest(ctx, vehicleID)
}

// History returns locations with from <= SeenAt < to, newest first.
func (s *Service) History(ctx context.Context, vehicleID string, from, to time.Time) ([]Location, error) {
	if !from.Before(to) {
		return nil, apperr.New(apperr.Invalid, "from must be before to")
	}
	if to.Sub(from) > maxRange {
		return nil, apperr.New(apperr.Invalid, "the range must be 31 days or less")
	}
	if err := s.vehicles.RequireExists(ctx, vehicleID); err != nil {
		return nil, err
	}
	return s.repo.history(ctx, vehicleID, from, to)
}

// Save reports false when the same sighting is already stored.
func (s *Service) Save(ctx context.Context, l Location) (bool, error) {
	return s.repo.save(ctx, l)
}

// DeleteExpired removes history older than Retention, except the newest location of
// each vehicle: without it, a car parked for months would look like it was never seen.
func (s *Service) DeleteExpired(ctx context.Context, now time.Time) (int64, error) {
	return s.repo.deleteBefore(ctx, now.Add(-Retention))
}
