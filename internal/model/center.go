package model

type DonorCenter struct{
	ID          int64          `json:"id"`
	NameCenter  string         `json:"name"`
	City        string         `json:"city"`
	URL         string         `json:"url"`
	Statuses    []DonorStatus  `json:"statuses,omitempty"`
}
