package handler

import (
	"encoding/json"
	"net/http"
	"strconv"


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


	mux.HandleFunc("GET /api/centers/{id}/latest",
	func(w http.ResponseWriter, r *http.Request) {

		idText := r.PathValue("id") // получение id из url

		centerID, err := strconv.ParseInt(idText, 10, 64)  // строку в число
		if err != nil || centerID <= 0 {
			http.Error(w, "invalid center ID", http.StatusBadRequest)
			return
		}

		statuses, err := repo.GetLatest(centerID)
		if err != nil {
			http.Error(w, "database error", http.StatusInternalServerError)
			return
		}

		if len(statuses) == 0 {
			http.Error(w, "statuses not found", http.StatusNotFound)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(statuses)
	},
	)

	mux.Handle(
		"GET /",
		http.FileServer(http.Dir("./web")),
	)
	return mux
}
