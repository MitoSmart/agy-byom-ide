package router

import (
	"math/rand"
	"net/http"
	"testing"
	"time"

	"agy-byom/internal/config"
)

func TestClassifyVerdicts(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	cases := []struct {
		name      string
		status    int
		body      string
		ra        string
		kind      FailureKind
		fallback  bool
		retrySame bool
		quarantne bool
	}{
		{"network", 0, "dial tcp", "", FailNetwork, true, true, false},
		{"401 auth", 401, `{"error":"bad key"}`, "", FailAuth, true, false, true},
		{"402 billing", 402, `{"error":{"type":"billing_error"}}`, "", FailBilling, true, false, true},
		{"403 newapi quota", 403, `{"error":{"code":"insufficient_user_quota"}}`, "", FailBilling, true, false, true},
		{"403 plain permission", 403, `forbidden`, "", FailPermission, true, false, true},
		{"429 free tier exhausted", 429, `{"error":{"code":"month_free_quota","type":"free_tier_exhausted"}}`, "", FailBilling, true, false, true},
		{"429 short retry-after", 429, `slow down`, "2", FailRateLimit, true, true, true},
		{"429 long retry-after", 429, `slow down`, "120", FailRateLimit, true, false, true},
		{"503 model_not_found", 503, `{"error":{"code":"model_not_found","message":"No available channel"}}`, "", FailModel, true, false, true},
		{"400 invalid model", 400, `Model claude-haiku-4-5 is not available on this service`, "", FailModel, true, false, true},
		{"404", 404, `not found`, "", FailModel, true, false, true},
		{"408", 408, ``, "", FailTimeout, true, true, false},
		{"500", 500, `oops`, "", FailOverloaded, true, true, false},
		{"529", 529, `overloaded`, "", FailOverloaded, true, true, false},
		{"413", 413, ``, "", FailContext, true, false, false},
		{"context text", 400, `maximum context length is 8192 tokens`, "", FailContext, true, false, false},
		{"400 malformed", 400, `messages: field required`, "", FailInvalid, false, false, false},
		{"200", 200, ``, "", FailNone, false, false, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			v := Classify(c.status, c.body, c.ra, now)
			if v.Kind != c.kind {
				t.Fatalf("kind: got %q want %q", v.Kind, c.kind)
			}
			if v.FallbackNext != c.fallback {
				t.Fatalf("fallback: got %v want %v", v.FallbackNext, c.fallback)
			}
			if v.RetrySame != c.retrySame {
				t.Fatalf("retrySame: got %v want %v", v.RetrySame, c.retrySame)
			}
			if (v.Quarantine > 0) != c.quarantne {
				t.Fatalf("quarantine: got %v want present=%v", v.Quarantine, c.quarantne)
			}
		})
	}
}

func TestParseRetryAfter(t *testing.T) {
	now := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	if d := ParseRetryAfter("30", now); d != 30*time.Second {
		t.Fatalf("seconds: %v", d)
	}
	if d := ParseRetryAfter("", now); d != 0 {
		t.Fatalf("empty: %v", d)
	}
	if d := ParseRetryAfter("-5", now); d != 0 {
		t.Fatalf("negative: %v", d)
	}
	if d := ParseRetryAfter("nope", now); d != 0 {
		t.Fatalf("garbage: %v", d)
	}
	date := now.Add(90 * time.Second).UTC().Format(http.TimeFormat)
	if d := ParseRetryAfter(date, now); d < 89*time.Second || d > 91*time.Second {
		t.Fatalf("http date: %v", d)
	}
	past := now.Add(-time.Minute).UTC().Format(http.TimeFormat)
	if d := ParseRetryAfter(past, now); d != 0 {
		t.Fatalf("past date: %v", d)
	}
}

func TestBackoffDelayGrowsCapsAndHonorsRetryAfter(t *testing.T) {
	r := rand.New(rand.NewSource(1))
	base, max := 200*time.Millisecond, 2*time.Second
	d1 := BackoffDelay(1, base, max, 0, 0, r)
	d2 := BackoffDelay(2, base, max, 0, 0, r)
	d9 := BackoffDelay(9, base, max, 0, 0, r)
	if d1 != base || d2 != 2*base || d9 != max {
		t.Fatalf("growth: %v %v %v", d1, d2, d9)
	}
	if d := BackoffDelay(1, base, max, 0, 5*time.Second, r); d != 5*time.Second {
		t.Fatalf("retry-after should lengthen: %v", d)
	}
	if d := BackoffDelay(1, base, max, 100*time.Millisecond, 0, r); d < base || d >= base+100*time.Millisecond {
		t.Fatalf("jitter bounds: %v", d)
	}
}

func TestQuarantineCapped(t *testing.T) {
	v := Classify(429, "x", "999999", time.Now())
	if v.Quarantine != maxQuarantine {
		t.Fatalf("quarantine must be capped, got %v", v.Quarantine)
	}
}

func prov(id string, free bool, keys ...string) config.ProviderConfig {
	p := config.ProviderConfig{ID: id, Enabled: true, Free: free, APIKey: config.NewSecret(keys[0])}
	for _, k := range keys[1:] {
		p.ExtraKeys = append(p.ExtraKeys, config.NewSecret(k))
	}
	return p
}

func TestKeyPoolExpandOrderAndQuarantine(t *testing.T) {
	kp := NewKeyPool()
	primary := ResolvedTarget{Provider: prov("paid-main", false, "k1", "k2"), Ref: "paid-main/m"}
	fbPaid := ResolvedTarget{Provider: prov("paid-fb", false, "p1"), Ref: "paid-fb/m"}
	fbFree := ResolvedTarget{Provider: prov("free-fb", true, "f1"), Ref: "free-fb/m"}

	cands := kp.Expand([]ResolvedTarget{primary, fbPaid, fbFree})
	var order []string
	for _, c := range cands {
		order = append(order, c.Target.Provider.ID+":"+c.Target.Provider.APIKey.Expose())
	}
	want := []string{"paid-main:k1", "paid-main:k2", "free-fb:f1", "paid-fb:p1"}
	if len(order) != len(want) {
		t.Fatalf("order %v want %v", order, want)
	}
	for i := range want {
		if order[i] != want[i] {
			t.Fatalf("order %v want %v", order, want)
		}
	}
	for _, c := range cands {
		if len(c.Target.Provider.ExtraKeys) != 0 {
			t.Fatalf("candidate must carry exactly one key")
		}
	}

	// Quarantine k1: it must disappear, k2 stays first.
	kp.Quarantine("paid-main", Fingerprint(config.NewSecret("k1")), time.Minute, FailBilling, "no balance")
	cands = kp.Expand([]ResolvedTarget{primary, fbPaid, fbFree})
	if got := cands[0].Target.Provider.APIKey.Expose(); got != "k2" {
		t.Fatalf("expected k2 first after quarantine, got %q", got)
	}
	for _, c := range cands {
		if c.Target.Provider.APIKey.Expose() == "k1" {
			t.Fatal("quarantined key must be skipped")
		}
	}

	// Success clears quarantine.
	kp.Success("paid-main", Fingerprint(config.NewSecret("k1")))
	if !kp.Available("paid-main", Fingerprint(config.NewSecret("k1"))) {
		t.Fatal("success must clear quarantine")
	}
}

func TestKeyPoolAllQuarantinedStillTries(t *testing.T) {
	kp := NewKeyPool()
	only := ResolvedTarget{Provider: prov("solo", false, "k1"), Ref: "solo/m"}
	kp.Quarantine("solo", Fingerprint(config.NewSecret("k1")), time.Hour, FailBilling, "x")
	if got := kp.Expand([]ResolvedTarget{only}); len(got) != 1 {
		t.Fatalf("must fall back to ignoring quarantine, got %d", len(got))
	}
}

func TestKeyPoolQuarantineExpires(t *testing.T) {
	kp := NewKeyPool()
	clock := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	kp.now = func() time.Time { return clock }
	fp := Fingerprint(config.NewSecret("k"))
	kp.Quarantine("p", fp, 30*time.Second, FailRateLimit, "429")
	if kp.Available("p", fp) {
		t.Fatal("should be unavailable")
	}
	clock = clock.Add(31 * time.Second)
	if !kp.Available("p", fp) {
		t.Fatal("should recover after cooldown")
	}
}

func TestSnapshotNeverLeaksSecrets(t *testing.T) {
	kp := NewKeyPool()
	cfg := config.Config{Providers: []config.ProviderConfig{prov("p", false, "sk-supersecret-1234567890", "sk-another-secret-abcdef")}}
	kp.Quarantine("p", Fingerprint(cfg.Providers[0].APIKey), time.Minute, FailAuth, "401")
	snap := kp.Snapshot(cfg)
	if len(snap) != 2 || snap[0].Available || !snap[1].Available {
		t.Fatalf("unexpected snapshot: %+v", snap)
	}
	for _, h := range snap {
		if h.Masked == "sk-supersecret-1234567890" || h.Masked == "sk-another-secret-abcdef" {
			t.Fatalf("raw key leaked: %+v", h)
		}
	}
}

