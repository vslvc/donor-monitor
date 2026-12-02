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
		{"Центр крови Ленинградской области",
			"пр-кт Луначарского, д. 45, корп 2",
			"https://yadonor.ru/bloodstations/spk1558"},

		{"ФГБУ «НМИЦ им. В. А. Алмазова»",
			"Улица Аккуратова, дом 2 ",
			"https://yadonor.ru/bloodstations/spk1810"},

		{"СПб ГБУЗ Городская Больница №26",
			"ул. Костюшко, д. 2 ",
			"https://yadonor.ru/bloodstations/spk1048"},

		{"Санкт-Петербургская городская Александровская больница",	
			"пр-т. Солидарности, д. 4 ", 
			"https://yadonor.ru/bloodstations/spk1046"},

		{"Российский научно-исследовательский институт гематологии и трансфузиологии ФМБА России", 
			"2-я Советская ул., д.16", 
			"https://yadonor.ru/bloodstations/rosniigt"},	

		{"Военно-медицинская академия им. С.М. Кирова", 
			"Загородный проспект, д. 47 ", 
			"https://yadonor.ru/bloodstations/spk1814"},

		{"Санкт-Петербургская городская станция переливания крови", 
			"Московский пр-т, д. 104Х ", 
			"https://yadonor.ru/bloodstations/yadonorspb"},	

		{"СПб ГБУЗ Городская больница №15", 
			"ул. Авангардная, д. 4, корп.8 ", 
			"https://yadonor.ru/bloodstations/spk1784"},	

		{"Санкт-Петербургская городская Мариинская больница", 
			"Литейный пр-т., д. 56, литер Я", 
			"https://yadonor.ru/bloodstations/spk1051"},	

		{"Северо-Западный государственный медицинский университет имени И.И. Мечникова", 
			"Пискаревский проспект, 47, пав. 26 (литера АЛ) ", 	
			"https://yadonor.ru/bloodstations/mechnikov"},	

		{"Санкт-Петербургская Городская клиническая больница №31", 
			"пр-т Динамо, д. 3", 
			"https://yadonor.ru/bloodstations/spk1532"},

		{"Всероссийский центр экстренной и радиационной медицины им. А.М. Никифорова МЧС России", 
			"ул. Оптиков д. 54 ", 
			"https://yadonor.ru/bloodstations/nrcerm"},

		{"Санкт-Петербургская Городская больница Святого Великомученика Георгия", 
			"Северный пр-т, д. 1", 
			"https://yadonor.ru/bloodstations/sankt-peterburg_ozerki"},

		{"Санкт-Петербургская городская многопрофильная больница №2", 
			"Учебный пер., д. 5 ", 
			"https://yadonor.ru/bloodstations/spk1050"},

		{"ФГБУ Северо-западный окружной научно-клинический центр им. Л.Г. Соколова ФМБА России (Клиническая больница №122)", 
			"Проспект Луначарского, д. 47 ", 
			"https://yadonor.ru/bloodstations/spk1811"},

		{"ГКУЗ Центр крови Ленинградской области, филиал №1", 
			"р-кт Луначарского, д. 45, корп 2", 
			"https://yadonor.ru/bloodstations/cklo_spb1"},	
	}

	// Канал с заданиями для работников.
	jobs := make(chan centerConfig, len(configs))

	// Канал для результатов.
	results := make(chan parseResult, len(configs))

	// Максимальное количество работников.
	workerCount := 5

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

