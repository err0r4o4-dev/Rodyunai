package location

import (
	"net/http"
	"time"

	"rodyunai/backend/internal/platform/apperr"
	"rodyunai/backend/internal/platform/httpx"
)

// Routes registers the location endpoints.
func (s *Service) Routes(mux *http.ServeMux) {
	mux.Handle("GET /api/vehicles/{id}/latest", httpx.Handler(s.handleLatest))
	mux.Handle("GET /api/vehicles/{id}/history", httpx.Handler(s.handleHistory))
}

func (s *Service) handleLatest(w http.ResponseWriter, r *http.Request) error {
	latest, err := s.Latest(r.Context(), r.PathValue("id"))
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, latest)
}

func (s *Service) handleHistory(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	from, fromErr := time.Parse(time.RFC3339, query.Get("from"))
	to, toErr := time.Parse(time.RFC3339, query.Get("to"))
	if fromErr != nil || toErr != nil {
		return apperr.New(apperr.Invalid, "from and to must be ISO 8601 times with a timezone")
	}
	history, err := s.History(r.Context(), r.PathValue("id"), from, to)
	if err != nil {
		return err
	}
	return httpx.WriteJSON(w, http.StatusOK, history)
}
