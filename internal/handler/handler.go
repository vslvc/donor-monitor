package handler

import (
	"encoding/json"
	"net/http"

	"donor-monitor/internal/repository"
)

func NewRouter(repo *repository.PostgresRepository) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("OK"))
	})

	mux.HandleFunc("GET /api/centers", func(w http.ResponseWriter, r *http.Request) {

		// Получаем центры из PostgreSQL.
		centers, err := repo.GetCenters()
		if err != nil {
			http.Error(w, "database error", http.StatusInternalServerError)
			return
		}

		// Указываем, что возвращаем JSON.
		w.Header().Set("Content-Type", "application/json")

		// Преобразуем Go-структуры в JSON.
		if err := json.NewEncoder(w).Encode(centers); err != nil {
			return
		}
	})

	return mux
}
