package server

import "fmt"

// upstreamError is returned when an upstream responds with an HTTP error. It
// keeps the status, body excerpt and Retry-After hint so the fallback loop can
// classify the failure precisely instead of parsing a formatted string.
type upstreamError struct {
	ProviderID string
	Status     int
	Body       string
	RetryAfter string
}

func (e *upstreamError) Error() string {
	return fmt.Sprintf("upstream %s HTTP %d: %s", e.ProviderID, e.Status, e.Body)
}

