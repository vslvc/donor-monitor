package app

import (
	"fmt"
	"sync"
	"log"
	"errors"
	"context"

	"donor-monitor/internal/repository"
	"donor-monitor/internal/parser"
	"donor-monitor/internal/model"
	"donor-monitor/internal/service"
)
type centerConfig struct {
	Name string 
	City string 
	URL string
}

type parseResult struct {
	center model.DonorCenter
	err error
} 

func updateAllCenters(
	ctx context.Context,
	repo *repository.PostgresRepository,
) error{

	if err := ctx.Err(); err != nil{  
		return err
	}
	
	configs := []centerConfig{
		{"Центр крови Ленинградской области", "Санкт-Петербург", "https://yadonor.ru/reserve/spk1558"},
		{"ФГБУ «НМИЦ им. В. А. Алмазова»", "Санкт-Петербург", "https://yadonor.ru/reserve/spk1810"},
		{"СПб ГБУЗ Городская Больница №26", "Санкт-Петербург", "https://yadonor.ru/reserve/spk1048"},
		{"yadonor", "Санкт-Петербург", "https://yadonor.ru/reserve/yadonorspb"},	
	}

	// Канал с заданиями для работников.
	jobs := make(chan centerConfig, len(configs))

	// Канал для результатов.
	results := make(chan parseResult, len(configs))

	// Максимальное количество работников.
	workerCount := 3

	if workerCount > len(configs) {
		workerCount = len(configs)
	}

	var wg sync.WaitGroup

	// Запускаем работников.
	for i := 1; i <= workerCount; i++ {
		wg.Add(1)

		go func(workerID int) {
			defer wg.Done()

			// Работник получает задания из канала.
			for cfg := range jobs {

				if ctx.Err() != nil {
					return
				}

				log.Printf(
					"Worker %d: parsing %s",
					workerID,
					cfg.Name,
				)

				center, err := service.BuildCenter(
					ctx,
					cfg.Name,
					cfg.City,
					cfg.URL,
					parser.YaDonor{},
				)

				if err != nil {
					results <- parseResult{
						err: fmt.Errorf(
							"parse %s: %w",
							cfg.Name,
							err,
						),
					}
					continue
				}

				results <- parseResult{
					center: center,
				}

				log.Printf(
					"Worker %d: finished %s",
					workerID,
					cfg.Name,
				)
			}

		}(i)
	}

	// Отправляем задания работникам.
	for _, cfg := range configs {
		jobs <- cfg
	}

	// Больше заданий не будет.
	close(jobs)

	// Ждём завершения всех работников.
	wg.Wait()

	// Больше результатов не будет.
	close(results)

	// Не начинаем сохранение, если контекст отменён.

	if err := ctx.Err(); err != nil{
		return fmt.Errorf("update canelled: %w ", err)
	}

	centers := make([]model.DonorCenter, 0, len(configs))
	var problems []error

	for result := range results{
		if result.err != nil{
			problems = append(problems, result.err)
			continue
		}
		centers = append(centers, result.center)
	}

	if len(centers) == 0 {
		return fmt.Errorf("no centers parsed: %w", errors.Join(problems...))
	}

	centers, err := repo.SaveCenters(centers)
	if err != nil{
		problems = append(problems, fmt.Errorf("save centers: %w", err))
		return errors.Join(problems...)
	}

	for _, center := range centers{
		err := repo.SaveCheck(center.ID, center.Statuses)

		if err != nil{
			problems = append(problems,
				fmt.Errorf("save check %s %w", center.NameCenter, err),
			)
			continue
		}
	        log.Printf("Updated: %s (ID: %d)", center.NameCenter, center.ID)
	}
	return errors.Join(problems...)
}

