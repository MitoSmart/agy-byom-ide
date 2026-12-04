package router

import (
	"math"
	"math/rand"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// FailureKind classifies why one upstream attempt failed. It drives three
// independent decisions: retry the same credential, move to the next
// credential/provider, and how long to quarantine the failing credential.
type FailureKind string

const (
	FailNone         FailureKind = ""
	FailAuth         FailureKind = "auth"          // 401: bad key
	FailPermission   FailureKind = "permission"    // 403: key lacks access
	FailBilling      FailureKind = "billing"       // 402 / quota or balance exhausted
	FailRateLimit    FailureKind = "rate-limit"    // 429
	FailModel        FailureKind = "model"         // model missing/unavailable on this provider
	FailOverloaded   FailureKind = "overloaded"    // 5xx / 529 / gateway timeout
	FailTimeout      FailureKind = "timeout"       // 408 / client timeout
	FailNetwork      FailureKind = "network"       // dial/reset/TLS
	FailContext      FailureKind = "context"       // request too large for this model
	FailInvalid      FailureKind = "invalid"       // our request is malformed: do not spray it around
	FailClientCancel FailureKind = "client-cancel" // caller went away
)

// Verdict is the policy outcome for one failed attempt.
type Verdict struct {
	Kind FailureKind
	// RetrySame: the same credential may succeed if retried after a delay.
	RetrySame bool
	// FallbackNext: this credential/provider cannot serve the request now, so
	// the next candidate should be tried.
	FallbackNext bool
	// Quarantine: how long this credential should be skipped by later
	// requests. Zero means do not quarantine.
	Quarantine time.Duration
	// RetryAfter is the upstream-provided wait hint, if any.
	RetryAfter time.Duration
}

// Quarantine windows. Billing/auth problems do not fix themselves in seconds,
// so they are skipped for longer than transient rate limits.
const (
	quarantineAuth      = 30 * time.Minute
	quarantineBilling   = 15 * time.Minute
	quarantinePerm      = 10 * time.Minute
	quarantineModel     = 10 * time.Minute
	quarantineRateLimit = 20 * time.Second // used when upstream gives no Retry-After
	maxQuarantine       = 6 * time.Hour
)

// Classify turns an HTTP status and (truncated) response body into a Verdict.
// status == 0 means the request never produced a response (network error).
func Classify(status int, body string, retryAfterHeader string, now time.Time) Verdict {
	low := strings.ToLower(body)
	ra := ParseRetryAfter(retryAfterHeader, now)

	switch {
	case status == 0:
		return Verdict{Kind: FailNetwork, RetrySame: true, FallbackNext: true}
	case status == http.StatusUnauthorized:
		return Verdict{Kind: FailAuth, FallbackNext: true, Quarantine: quarantineAuth}
	case status == http.StatusPaymentRequired || reportsExhaustedQuota(low):
		return Verdict{Kind: FailBilling, FallbackNext: true, Quarantine: capQuarantine(maxDur(quarantineBilling, ra)), RetryAfter: ra}
	case status == http.StatusForbidden:
		return Verdict{Kind: FailPermission, FallbackNext: true, Quarantine: quarantinePerm}
	case status == http.StatusTooManyRequests:
		q := ra
		if q <= 0 {
			q = quarantineRateLimit
		}
		return Verdict{Kind: FailRateLimit, RetrySame: ra <= 3*time.Second, FallbackNext: true, Quarantine: capQuarantine(q), RetryAfter: ra}
	case status == http.StatusRequestEntityTooLarge || reportsContextExceeded(low):
		return Verdict{Kind: FailContext, FallbackNext: true}
	case status == http.StatusNotFound || reportsModelUnavailable(low):
		return Verdict{Kind: FailModel, FallbackNext: true, Quarantine: quarantineModel}
	case status == http.StatusRequestTimeout:
		return Verdict{Kind: FailTimeout, RetrySame: true, FallbackNext: true, RetryAfter: ra}
	case status >= 500:
		return Verdict{Kind: FailOverloaded, RetrySame: true, FallbackNext: true, RetryAfter: ra}
	case status >= 400:
		return Verdict{Kind: FailInvalid}
	default:
		return Verdict{Kind: FailNone}
	}
}

func reportsExhaustedQuota(low string) bool {
	for _, k := range []string{
		"insufficient_user_quota", "insufficient balance", "insufficient_quota",
		"billing_error", "free_tier_exhausted", "month_free_quota", "quota exceeded",
		"credit balance is too low", "out of credits", "payment required",
	} {
		if strings.Contains(low, k) {
			return true
		}
	}
	return false
}

func reportsContextExceeded(low string) bool {
	for _, k := range []string{
		"context_length_exceeded", "maximum context length", "context window",
		"prompt is too long", "too many tokens", "request too large",
	} {
		if strings.Contains(low, k) {
			return true
		}
	}
	return false
}

func reportsModelUnavailable(low string) bool {
	for _, k := range []string{
		"model_not_found", "model not found", "no available channel", "invalid_model",
		"is not available on this service", "does not exist", "unknown model",
	} {
		if strings.Contains(low, k) {
			return true
		}
	}
	return false
}

// ParseRetryAfter reads a Retry-After header as delta-seconds or an HTTP date.
// It returns 0 when absent or unusable and never returns a negative duration.
func ParseRetryAfter(v string, now time.Time) time.Duration {
	v = strings.TrimSpace(v)
	if v == "" {
		return 0
	}
	if secs, err := strconv.ParseFloat(v, 64); err == nil {
		if math.IsNaN(secs) || math.IsInf(secs, 0) || secs < 0 {
			return 0
		}
		return time.Duration(secs * float64(time.Second))
	}
	if t, err := http.ParseTime(v); err == nil {
		if d := t.Sub(now); d > 0 {
			return d
		}
	}
	return 0
}

// BackoffDelay returns exponential backoff for the given 1-based attempt with
// additive jitter in [0, jitter). A Retry-After hint can only lengthen it.
func BackoffDelay(attempt int, base, max, jitter, retryAfter time.Duration, rnd *rand.Rand) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	d := time.Duration(float64(base) * math.Pow(2, float64(attempt-1)))
	if d > max || d < 0 {
		d = max
	}
	if jitter > 0 {
		if rnd != nil {
			d += time.Duration(rnd.Int63n(int64(jitter)))
		} else {
			d += time.Duration(rand.Int63n(int64(jitter)))
		}
	}
	if retryAfter > d {
		d = retryAfter
	}
	return d
}

func maxDur(a, b time.Duration) time.Duration {
	if a > b {
		return a
	}
	return b
}

func capQuarantine(d time.Duration) time.Duration {
	if d > maxQuarantine {
		return maxQuarantine
	}
	return d
}

