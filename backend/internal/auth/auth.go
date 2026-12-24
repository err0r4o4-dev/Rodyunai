// Package auth lets people in with a code. The owner's code opens everything, and the
// code of a vehicle shows that vehicle only.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/base64"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/platform/apperr"
)

const (
	sessionLifetime = 30 * 24 * time.Hour

	// 80 random bits cannot be guessed over the network, so wrong codes need no pause.
	// A pause would let anyone lock the owner out.
	codeBytes  = 10
	codeLength = 16
	// Crockford's alphabet leaves out I, L, O, and U.
	alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
)

var (
	errWrongCode = errors.New("wrong code")
	encoding     = base32.NewEncoding(alphabet).WithPadding(base32.NoPadding)
	// People type dashes or spaces, and mix up letters and digits that look alike.
	typed = strings.NewReplacer("-", "", " ", "", "\t", "", "\r", "", "\n", "", "O", "0", "I", "1", "L", "1")
)

// Vehicles is what this package needs from the vehicle module.
type Vehicles interface {
	RequireExists(ctx context.Context, id string) error
}

type Service struct {
	pool      *pgxpool.Pool
	publicURL string // where browsers reach this API
	vehicles  Vehicles
}

func New(pool *pgxpool.Pool, publicURL string, vehicles Vehicles) *Service {
	return &Service{pool, publicURL, vehicles}
}

// access is what a session may do.
type access struct{ vehicleID string } // empty for the owner

func (a access) owner() bool { return a.vehicleID == "" }

// NewOwnerCode replaces the owner's code and ends the sessions opened with the old one.
// The code cannot be read again later.
func (s *Service) NewOwnerCode(ctx context.Context) (string, error) { return s.replaceCode(ctx, nil) }

func (s *Service) newVehicleCode(ctx context.Context, vehicleID string) (string, error) {
	if err := s.vehicles.RequireExists(ctx, vehicleID); err != nil {
		return "", err
	}
	return s.replaceCode(ctx, &vehicleID)
}

func (s *Service) replaceCode(ctx context.Context, vehicleID *string) (string, error) {
	random := make([]byte, codeBytes)
	_, _ = rand.Read(random) // never fails; it stops the program instead
	code := encoding.EncodeToString(random)

	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if vehicleID != nil {
			// Deleting a vehicle locks it before its code. The same order here avoids a deadlock.
			var id string
			err := tx.QueryRow(ctx, `SELECT id FROM vehicles WHERE id = $1 FOR KEY SHARE`, vehicleID).Scan(&id)
			if errors.Is(err, pgx.ErrNoRows) { // deleted meanwhile
				return apperr.New(apperr.NotFound, "vehicle not found")
			}
			if err != nil {
				return err
			}
		}
		// Two replacements at once must run one after the other.
		if _, err := tx.Exec(ctx, `LOCK TABLE access_codes IN SHARE ROW EXCLUSIVE MODE`); err != nil {
			return err
		}
		// Deleting the row, not updating it, removes its sessions as well.
		if _, err := tx.Exec(ctx, `DELETE FROM access_codes WHERE vehicle_id IS NOT DISTINCT FROM $1`, vehicleID); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO access_codes (vehicle_id, code_hash) VALUES ($1, $2)`, vehicleID, hash(code))
		return err
	})
	if err != nil {
		return "", err
	}
	return code[:4] + "-" + code[4:8] + "-" + code[8:12] + "-" + code[12:], nil
}

// vehicleCodeCreatedAt returns nil when the vehicle has no code.
func (s *Service) vehicleCodeCreatedAt(ctx context.Context, vehicleID string) (*time.Time, error) {
	if err := s.vehicles.RequireExists(ctx, vehicleID); err != nil {
		return nil, err
	}
	var at time.Time
	err := s.pool.QueryRow(ctx, `SELECT created_at FROM access_codes WHERE vehicle_id = $1`, vehicleID).Scan(&at)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	at = at.UTC()
	return &at, err
}

func (s *Service) deleteVehicleCode(ctx context.Context, vehicleID string) error {
	if err := s.vehicles.RequireExists(ctx, vehicleID); err != nil {
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM access_codes WHERE vehicle_id = $1`, vehicleID)
	return err
}

// login returns the token of a new session.
func (s *Service) login(ctx context.Context, text string) (string, error) {
	code := typed.Replace(strings.ToUpper(text))
	if len(code) != codeLength {
		return "", errWrongCode
	}
	random := make([]byte, 32)
	_, _ = rand.Read(random)
	token := base64.RawURLEncoding.EncodeToString(random)

	// The lock waits for a replacement of this code, so its sessions cannot outlive it.
	tag, err := s.pool.Exec(ctx, `INSERT INTO sessions (token_hash, expires_at, code_id)
		SELECT $1, now() + $2::interval, id FROM access_codes WHERE code_hash = $3 FOR KEY SHARE`,
		hash(token), sessionLifetime, hash(code))
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() == 0 {
		return "", errWrongCode
	}
	return token, nil
}

// session returns nil when the token opens nothing.
func (s *Service) session(ctx context.Context, token string) (*access, error) {
	if token == "" {
		return nil, nil
	}
	var a access
	err := s.pool.QueryRow(ctx, `SELECT coalesce(c.vehicle_id::text, '') FROM sessions s
		JOIN access_codes c ON c.id = s.code_id WHERE s.token_hash = $1 AND s.expires_at > now()`,
		hash(token)).Scan(&a.vehicleID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func (s *Service) endSession(ctx context.Context, token string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, hash(token))
	return err
}

// DeleteExpired removes sessions that no longer work and returns how many there were.
func (s *Service) DeleteExpired(ctx context.Context) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= now()`)
	return tag.RowsAffected(), err
}

func hash(random string) []byte {
	sum := sha256.Sum256([]byte(random))
	return sum[:]
}
