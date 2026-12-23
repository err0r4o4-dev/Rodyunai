package vehicle

import (
	"encoding/json"
	"net/http"

	"rodyunai/backend/internal/platform/apperr"
	"rodyunai/backend/internal/platform/httpx"
)

// Routes registers the vehicle endpoints.
func (s *Service) Routes(mux *http.ServeMux) {
	mux.Handle("GET /api/vehicles", httpx.Handler(s.handleList))
	mux.Handle("POST /api/vehicles", httpx.Handler(s.handleCreate))
	mux.Handle("PATCH /api/vehicles/{id}", httpx.Handler(s.handleUpdate))
	mux.Handle("DELETE /api/vehicles/{id}", httpx.Handler(s.handleDelete))
}

func (s *Service) handleList(w http.ResponseWriter, r *http.Request) error {
	vehicles, err := s.List(r.Context())
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, vehicles)
}

func (s *Service) handleCreate(w http.ResponseWriter, r *http.Request) error {
	var input Input
	if err := httpx.ReadJSON(w, r, &input); err != nil {
		return err
	}
	v, err := s.Create(r.Context(), input)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusCreated, v)
}

// field remembers a string that was sent, so null is not mistaken for a missing field.
type field struct{ value *string }

func (f *field) UnmarshalJSON(data []byte) error {
	if string(data) == "null" {
		return apperr.New(apperr.Invalid, "null is not allowed")
	}
	return json.Unmarshal(data, &f.value)
}

func (s *Service) handleUpdate(w http.ResponseWriter, r *http.Request) error {
	var body struct {
		Name  field `json:"name"`
		Type  field `json:"type"`
		Color field `json:"color"`
	}
	if err := httpx.ReadJSON(w, r, &body); err != nil {
		return err
	}
	v, err := s.Update(r.Context(), r.PathValue("id"), Patch{body.Name.value, body.Type.value, body.Color.value})
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, v)
}

func (s *Service) handleDelete(w http.ResponseWriter, r *http.Request) error {
	if err := s.Delete(r.Context(), r.PathValue("id")); err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
