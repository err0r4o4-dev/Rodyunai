// Package httpx holds the JSON and error handling shared by every endpoint.
package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"

	"rodyunai/backend/internal/platform/apperr"
)

const maxBodyBytes = 16 << 10

// Handler returns an error instead of writing it. ServeHTTP turns it into a response.
type Handler func(w http.ResponseWriter, r *http.Request) error

func (h Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	err := h(w, r)
	switch {
	case err == nil:
	case errors.Is(err, apperr.Invalid):
		WriteError(w, http.StatusBadRequest, "invalid_input", err.Error())
	case errors.Is(err, apperr.NotFound):
		WriteError(w, http.StatusNotFound, "not_found", err.Error())
	case r.Context().Err() != nil: // the client is gone
	default:
		// The pattern is logged instead of the URL, and the client gets no details.
		slog.Error("request failed", "route", r.Pattern, "error", err)
		WriteError(w, http.StatusInternalServerError, "internal", "internal server error")
	}
}

func WriteJSON(w http.ResponseWriter, status int, value any) error {
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(body) // a failed write means the client is gone
	return nil
}

func WriteError(w http.ResponseWriter, status int, code, message string) {
	type detail struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	}
	_ = WriteJSON(w, status, map[string]detail{"error": {code, message}})
}

// ReadJSON decodes exactly one JSON value without unknown fields.
func ReadJSON(w http.ResponseWriter, r *http.Request, target any) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return apperr.New(apperr.Invalid, "the body must be a JSON object with known fields and at most 16 KB")
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		return apperr.New(apperr.Invalid, "the body must contain a single JSON object")
	}
	return nil
}
