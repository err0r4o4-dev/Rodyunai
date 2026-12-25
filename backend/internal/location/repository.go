package location

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const columns = `id::text, vehicle_id::text, lat, lng, accuracy_m, seen_at, source`

type repository struct{ pool *pgxpool.Pool }

func scan(row pgx.CollectableRow) (Location, error) {
	l, err := pgx.RowToStructByPos[Location](row)
	l.SeenAt = l.SeenAt.UTC()
	return l, err
}

func (r repository) latest(ctx context.Context, vehicleID string) (*Location, error) {
	rows, err := r.pool.Query(ctx, `SELECT `+columns+` FROM locations
		WHERE vehicle_id = $1 ORDER BY seen_at DESC, id DESC LIMIT 1`, vehicleID)
	if err != nil {
		return nil, err
	}
	l, err := pgx.CollectExactlyOneRow(rows, scan)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &l, nil
}

func (r repository) history(ctx context.Context, vehicleID string, from, to time.Time) ([]Location, error) {
	rows, err := r.pool.Query(ctx, `SELECT `+columns+` FROM locations
		WHERE vehicle_id = $1 AND seen_at >= $2 AND seen_at < $3
		ORDER BY seen_at DESC, id DESC`, vehicleID, from, to)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scan)
}

func (r repository) save(ctx context.Context, l Location) (bool, error) {
	tag, err := r.pool.Exec(ctx, `INSERT INTO locations (vehicle_id, lat, lng, accuracy_m, seen_at, source)
		VALUES ($1, $2, $3, $4, $5, $6)
		ON CONFLICT (vehicle_id, source, seen_at) DO NOTHING`,
		l.VehicleID, l.Lat, l.Lng, l.AccuracyM, l.SeenAt, l.Source)
	return tag.RowsAffected() == 1, err
}

func (r repository) deleteBefore(ctx context.Context, cutoff time.Time) (int64, error) {
	tag, err := r.pool.Exec(ctx, `DELETE FROM locations AS old
		WHERE old.seen_at < $1 AND EXISTS (
			SELECT FROM locations AS newer
			WHERE newer.vehicle_id = old.vehicle_id
				AND (newer.seen_at, newer.id) > (old.seen_at, old.id))`, cutoff)
	return tag.RowsAffected(), err
}
