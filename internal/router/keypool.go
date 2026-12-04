package router

import (
	"crypto/sha256"
	"encoding/hex"
	"sort"
	"sync"
	"time"

	"agy-byom/internal/config"
)

// KeyPool tracks per-credential health so a bad, exhausted, or rate-limited
// key is skipped by later requests while healthy keys keep serving. Keys are
// identified by a short SHA-256 fingerprint, so reordering keys in the config
// never mixes up state and no secret material is retained or exposed.
type KeyPool struct {
	mu    sync.Mutex
	state map[string]*keyState
	now   func() time.Time
}

type keyState struct {
	providerID string
	fp         string
	until      time.Time
	kind       FailureKind
	lastErr    string
	failures   int
	lastOK     *time.Time
}

// KeyHealth is the public, secret-free view of one credential.
type KeyHealth struct {
	ProviderID  string      `json:"providerId"`
	Fingerprint string      `json:"fingerprint"`
	Index       int         `json:"index"`
	Masked      string      `json:"masked"`
	Available   bool        `json:"available"`
	Reason      FailureKind `json:"reason,omitempty"`
	LastError   string      `json:"lastError,omitempty"`
	Failures    int         `json:"failures"`
	CooldownSec int         `json:"cooldownSec,omitempty"`
	LastOKAt    *time.Time  `json:"lastOkAt,omitempty"`
}

func NewKeyPool() *KeyPool {
	return &KeyPool{state: make(map[string]*keyState), now: time.Now}
}

// Fingerprint returns a short, non-reversible identifier for a credential.
func Fingerprint(k config.SecretString) string {
	sum := sha256.Sum256([]byte(k.Expose()))
	return hex.EncodeToString(sum[:])[:12]
}

func poolKey(providerID, fp string) string { return providerID + "#" + fp }

// Available reports whether the credential may be used right now.
func (kp *KeyPool) Available(providerID, fp string) bool {
	kp.mu.Lock()
	defer kp.mu.Unlock()
	st, ok := kp.state[poolKey(providerID, fp)]
	if !ok {
		return true
	}
	return !kp.now().Before(st.until)
}

// Quarantine marks a credential unusable for d.
func (kp *KeyPool) Quarantine(providerID, fp string, d time.Duration, kind FailureKind, summary string) {
	if d <= 0 {
		return
	}
	kp.mu.Lock()
	defer kp.mu.Unlock()
	k := poolKey(providerID, fp)
	st := kp.state[k]
	if st == nil {
		st = &keyState{providerID: providerID, fp: fp}
		kp.state[k] = st
	}
	st.failures++
	st.kind = kind
	st.lastErr = summary
	until := kp.now().Add(d)
	if until.After(st.until) {
		st.until = until
	}
}

// Success clears a credential's quarantine after a good response.
func (kp *KeyPool) Success(providerID, fp string) {
	kp.mu.Lock()
	defer kp.mu.Unlock()
	st, ok := kp.state[poolKey(providerID, fp)]
	if !ok {
		return
	}
	now := kp.now().UTC()
	st.until = time.Time{}
	st.kind = FailNone
	st.lastErr = ""
	st.failures = 0
	st.lastOK = &now
}

// Reset clears all credential state.
func (kp *KeyPool) Reset() {
	kp.mu.Lock()
	defer kp.mu.Unlock()
	kp.state = make(map[string]*keyState)
}

// Candidate is one concrete (provider, key) attempt.
type Candidate struct {
	Target      ResolvedTarget // Provider carries exactly the key to use
	Fingerprint string
}

// Expand turns an ordered target list into ordered (target, key) candidates.
//
// Order rules (free-first): the primary target stays first because it is the
// user's explicit choice; among the remaining fallbacks, providers marked Free
// come before paid ones, otherwise the configured order is preserved. Within a
// provider, keys are tried in priority order. Quarantined keys are skipped;
// if that would leave nothing to try, quarantine is ignored as a last resort so
// the gateway recovers on its own once a balance is topped up.
func (kp *KeyPool) Expand(targets []ResolvedTarget) []Candidate {
	ordered := make([]ResolvedTarget, len(targets))
	copy(ordered, targets)
	if len(ordered) > 2 {
		rest := ordered[1:]
		sort.SliceStable(rest, func(i, j int) bool {
			return rest[i].Provider.Free && !rest[j].Provider.Free
		})
	}

	build := func(skipQuarantined bool) []Candidate {
		var out []Candidate
		for _, t := range ordered {
			for _, key := range t.Provider.AllKeys() {
				fp := Fingerprint(key)
				if skipQuarantined && !kp.Available(t.Provider.ID, fp) {
					continue
				}
				ct := t
				ct.Provider = t.Provider.WithKey(key)
				out = append(out, Candidate{Target: ct, Fingerprint: fp})
			}
		}
		return out
	}

	if c := build(true); len(c) > 0 {
		return c
	}
	return build(false)
}

// Snapshot returns the secret-free health of every configured credential.
func (kp *KeyPool) Snapshot(cfg config.Config) []KeyHealth {
	kp.mu.Lock()
	defer kp.mu.Unlock()
	now := kp.now()
	var out []KeyHealth
	for _, p := range cfg.Providers {
		if !p.Enabled {
			continue
		}
		for i, key := range p.AllKeys() {
			fp := Fingerprint(key)
			h := KeyHealth{ProviderID: p.ID, Fingerprint: fp, Index: i, Masked: key.Masked(), Available: true}
			if st, ok := kp.state[poolKey(p.ID, fp)]; ok {
				h.Failures = st.failures
				h.LastError = st.lastErr
				h.LastOKAt = st.lastOK
				if now.Before(st.until) {
					h.Available = false
					h.Reason = st.kind
					h.CooldownSec = int(st.until.Sub(now).Seconds()) + 1
				}
			}
			out = append(out, h)
		}
	}
	return out
}

