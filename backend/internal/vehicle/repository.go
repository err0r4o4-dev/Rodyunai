package vehicle

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const columns = `id::text, name, type, color`

type repository struct{ pool *pgxpool.Pool }

func (r repository) list(ctx context.Context) ([]Vehicle, error) {
	rows, err := r.pool.Query(ctx, `SELECT `+columns+` FROM vehicles ORDER BY created_at, id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Vehicle])
}

func (r repository) get(ctx context.Context, id string) (Vehicle, error) {
	return r.one(ctx, `SELECT `+columns+` FROM vehicles WHERE id = $1`, id)
}

func (r repository) create(ctx context.Context, input Input) (Vehicle, error) {
	return r.one(ctx, `INSERT INTO vehicles (name, type, color) VALUES ($1, $2, $3) RETURNING `+columns,
		input.Name, input.Type, input.Color)
}

func (r repository) update(ctx context.Context, id string, patch Patch) (Vehicle, error) {
	return r.one(ctx, `UPDATE vehicles SET
			name = COALESCE($2, name),
			type = COALESCE($3, type),
			color = COALESCE($4, color),
			updated_at = now()
		WHERE id = $1 RETURNING `+columns,
		id, patch.Name, patch.Type, patch.Color)
}

func (r repository) one(ctx context.Context, sql string, args ...any) (Vehicle, error) {
	rows, err := r.pool.Query(ctx, sql, args...)
	if err != nil {
		return Vehicle{}, err
	}
	v, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Vehicle])
	if errors.Is(err, pgx.ErrNoRows) {
		return Vehicle{}, ErrNotFound
	}
	return v, err
}

func (r repository) delete(ctx context.Context, id string) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM vehicles WHERE id = $1`, id)
	if err == nil && tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return err
}

func (r repository) requireExists(ctx context.Context, id string) error {
	var exists bool
	err := r.pool.QueryRow(ctx, `SELECT EXISTS (SELECT FROM vehicles WHERE id = $1)`, id).Scan(&exists)
	if err == nil && !exists {
		return ErrNotFound
	}
	return err
}

func (r repository) linkTag(ctx context.Context, vehicleID, source, keyRef string) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `DELETE FROM tags WHERE source = $2 AND (vehicle_id = $1 OR key_ref = $3)`,
			vehicleID, source, keyRef)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO tags (vehicle_id, source, key_ref) VALUES ($1, $2, $3)`,
			vehicleID, source, keyRef)
		return err
	})
}

func (r repository) tags(ctx context.Context, source string) ([]Tag, error) {
	rows, err := r.pool.Query(ctx, `SELECT id::text, vehicle_id::text, key_ref, created_at
		FROM tags WHERE source = $1 ORDER BY created_at, id`, source)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Tag])
}
