package model

import "time"

type DonorStatus struct {
	BloodGroup  string     `json:"blood_group"`
	Color       string     `json:"color"`
	CheckedAt   time.Time  `json:"checked_at"`
}
