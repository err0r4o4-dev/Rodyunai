// Package apperr defines the errors that callers are allowed to see.
package apperr

import "errors"

var (
	Invalid  = errors.New("invalid input")
	NotFound = errors.New("not found")
)

type visible struct {
	kind    error
	message string
}

func (e *visible) Error() string { return e.message }
func (e *visible) Unwrap() error { return e.kind }

// New returns an error of the given kind. The message is shown to API clients.
func New(kind error, message string) error { return &visible{kind, message} }
