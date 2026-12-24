// Package auth lets the single owner sign in and keeps everyone else out.
package auth

import (
	"context"
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"rodyunai/backend/internal/platform/apperr"
)

const (
	iterations       = 600_000 // for PBKDF2-HMAC-SHA256
	hashBytes        = 32
	minPasswordRunes = 12
	maxPasswordBytes = 1024

	sessionLifetime = 30 * 24 * time.Hour

	freeAttempts = 5
	firstWait    = time.Minute
	longestWait  = 15 * time.Minute
)

var errWrongPassword = errors.New("wrong password")

type blockedError struct{ wait time.Duration }

func (blockedError) Error() string { return "too many attempts" }

type Service struct {
	pool      *pgxpool.Pool
	publicURL string // where browsers reach this API
	webURL    string // where Google sign-in returns to
	google    Google
	tokenURL  string
	now       func() time.Time

	// Holding the slot allows one password check at a time and guards the fields below it.
	// The count covers everyone, because behind Docker the client address means nothing.
	slot         chan struct{}
	failures     int
	blockedUntil time.Time
}

// New needs URLs without a trailing slash. An empty Google turns that way of signing in off.
func New(pool *pgxpool.Pool, publicURL, webURL string, google Google) *Service {
	return &Service{
		pool: pool, publicURL: publicURL, webURL: webURL, google: google,
		tokenURL: googleTokenURL, now: time.Now, slot: make(chan struct{}, 1),
	}
}

// SetPassword replaces the owner's password and signs out every device.
func (s *Service) SetPassword(ctx context.Context, password string) error {
	if utf8.RuneCountInString(password) < minPasswordRunes || len(password) > maxPasswordBytes {
		return apperr.New(apperr.Invalid, "the password must have at least 12 characters and at most 1024 bytes")
	}
	salt := randomBytes(16)
	hash, err := pbkdf2.Key(sha256.New, password, salt, iterations, hashBytes)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `INSERT INTO owner_password (salt, hash, iterations) VALUES ($1, $2, $3)
			ON CONFLICT (id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash,
				iterations = excluded.iterations, updated_at = now()`, salt, hash, iterations)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `DELETE FROM sessions`)
		return err
	})
}

// login returns the token of a new session.
func (s *Service) login(ctx context.Context, password string) (string, error) {
	select {
	case s.slot <- struct{}{}:
		defer func() { <-s.slot }()
	case <-ctx.Done():
		return "", ctx.Err()
	}
	if wait := s.blockedUntil.Sub(s.now()); wait > 0 {
		return "", blockedError{wait}
	}

	var salt, hash []byte
	var rounds int
	err := s.pool.QueryRow(ctx, `SELECT salt, hash, iterations FROM owner_password`).Scan(&salt, &hash, &rounds)
	if errors.Is(err, pgx.ErrNoRows) {
		slog.Warn("a login was refused because no password is set; see set-password in README.md")
		return "", s.countFailure()
	}
	if err != nil {
		return "", err
	}
	got, err := pbkdf2.Key(sha256.New, password, salt, rounds, len(hash))
	if err != nil {
		return "", err
	}
	if subtle.ConstantTimeCompare(got, hash) != 1 {
		return "", s.countFailure()
	}

	// The lock makes sure a password that is being replaced cannot open a session
	// after SetPassword has removed them all.
	token, tokenHash := newToken()
	tag, err := s.pool.Exec(ctx, `INSERT INTO sessions (token_hash, expires_at)
		SELECT $1, now() + $2 FROM owner_password WHERE hash = $3 FOR SHARE`, tokenHash, sessionLifetime, hash)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() == 0 {
		return "", errWrongPassword
	}
	s.failures = 0
	return token, nil
}

// countFailure needs the slot.
func (s *Service) countFailure() error {
	s.failures++
	if extra := s.failures - freeAttempts; extra >= 0 {
		wait := min(firstWait<<min(extra, 10), longestWait)
		s.blockedUntil = s.now().Add(wait)
		slog.Warn("password login is paused after wrong passwords", "failures", s.failures, "wait", wait.String())
	}
	return errWrongPassword
}

func (s *Service) startSession(ctx context.Context) (string, error) {
	token, hash := newToken()
	_, err := s.pool.Exec(ctx, `INSERT INTO sessions (token_hash, expires_at) VALUES ($1, now() + $2)`,
		hash, sessionLifetime)
	return token, err
}

func (s *Service) validSession(ctx context.Context, token string) (bool, error) {
	if token == "" {
		return false, nil
	}
	var valid bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT FROM sessions WHERE token_hash = $1 AND expires_at > now())`,
		hashToken(token)).Scan(&valid)
	return valid, err
}

func (s *Service) endSession(ctx context.Context, token string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash = $1`, hashToken(token))
	return err
}

// DeleteExpired removes sessions that no longer work and returns how many there were.
func (s *Service) DeleteExpired(ctx context.Context) (int64, error) {
	tag, err := s.pool.Exec(ctx, `DELETE FROM sessions WHERE expires_at <= now()`)
	return tag.RowsAffected(), err
}

func newToken() (token string, hash []byte) {
	token = randomText()
	return token, hashToken(token)
}

// hashToken needs no salt or slow hash, because tokens are random.
func hashToken(token string) []byte {
	hash := sha256.Sum256([]byte(token))
	return hash[:]
}

func randomText() string { return base64.RawURLEncoding.EncodeToString(randomBytes(32)) }

func randomBytes(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b) // never fails; it stops the program instead
	return b
}

// String keeps the secret and the email out of logs.
func (g Google) String() string { return fmt.Sprintf("Google(enabled=%t)", g.enabled()) }

func (g Google) enabled() bool { return g.ClientID != "" }

func (g Google) owns(email string) bool { return email != "" && strings.EqualFold(email, g.Email) }
