package parser

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestYaDonorParseCancel(t *testing.T){

	// 1. Создаём локальный HTTP-сервер.
	server := httptest.NewServer(
		http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {

			// Сервер ждёт отмены запроса.
			<-r.Context().Done()
		}),
	)
	defer server.Close()

	// 2. Создаём контекст с тайм-аутом 200 мс.
	ctx, cancel := context.WithTimeout(
		context.Background(),
		100*time.Millisecond,
	)
	defer cancel()

	// 3. Вызываем настоящий парсер.
	p := YaDonor{}

	start := time.Now()

	_, err := p.Parse(ctx, server.URL)

	elapsed := time.Since(start)

	// 4. Проверяем ошибку.
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("expected deadline exceeded, got: %v", err)
	}

	// 5. Убеждаемся, что запрос завершился быстро.
	if elapsed > 2*time.Second {
		t.Fatalf("request took too long: %v", elapsed)
	}

	t.Logf("Request cancelled after %v", elapsed)

}
