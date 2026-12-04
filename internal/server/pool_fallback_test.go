package server

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"agy-byom/internal/config"
	"agy-byom/internal/telemetry"
)

const poolOKBody = `{"id":"cmpl-1","object":"chat.completion","choices":[{"index":0,"message":{"role":"assistant","content":"OK"},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1,"total_tokens":4}}`

type mockUpstream struct {
	srv   *httptest.Server
	hits  atomic.Int32
	byKey map[string]*atomic.Int32
}

// newMockUpstream serves /chat/completions. respond decides the reply per key.
func newMockUpstream(t *testing.T, keys []string, respond func(key string) (int, string)) *mockUpstream {
	t.Helper()
	m := &mockUpstream{byKey: map[string]*atomic.Int32{}}
	for _, k := range keys {
		m.byKey[k] = &atomic.Int32{}
	}
	m.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m.hits.Add(1)
		key := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if c, ok := m.byKey[key]; ok {
			c.Add(1)
		}
		status, body := respond(key)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(m.srv.Close)
	return m
}

func oaiProvider(id, baseURL string, free bool, keys ...string) config.ProviderConfig {
	p := config.ProviderConfig{
		ID: id, Name: id, Enabled: true, Free: free,
		API: "openai-compatible", BaseURL: baseURL + "/v1", AuthType: "bearer",
		APIKey: config.NewSecret(keys[0]),
		Models: []config.ModelConfig{{
			ID: "m-" + id, Alias: "m-" + id, Name: "m-" + id, Enabled: true,
			Inputs: []string{"text"}, ContextWindow: 100000, MaxTokens: 4096,
		}},
	}
	for _, k := range keys[1:] {
		p.ExtraKeys = append(p.ExtraKeys, config.NewSecret(k))
	}
	return p
}

func newPoolServer(t *testing.T, providers []config.ProviderConfig, fallbackOrder []string) *Server {
	t.Helper()
	dir := t.TempDir()
	store, err := config.NewStore(filepath.Join(dir, "config.json"))
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	cfg := store.Get()
	cfg.Server.AllowInsecureLAN = true // mock upstreams listen on loopback
	cfg.Providers = providers
	cfg.Routing.FallbackEnabled = true
	cfg.Routing.FallbackOrder = fallbackOrder
	cfg.Routing.BackgroundGuard = false
	cfg.Guardrails.MaxRetries = 0
	if err := store.Save(cfg); err != nil {
		t.Fatalf("Save: %v", err)
	}
	return New(store, telemetry.NewStore(filepath.Join(dir, "data")))
}

func generate(t *testing.T, srv *Server, model string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/v1beta/models/"+model+":generateContent", strings.NewReader(breakerProbeBody))
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	return rec
}

// A 402 (billing) on key #1 must rotate to key #2 of the same provider, and a
// later request must skip the exhausted key entirely.
func TestPoolRotatesKeyOnBilling(t *testing.T) {
	up := newMockUpstream(t, []string{"k1", "k2"}, func(key string) (int, string) {
		if key == "k1" {
			return http.StatusPaymentRequired, `{"error":{"message":"Insufficient balance","type":"billing_error"}}`
		}
		return http.StatusOK, poolOKBody
	})
	srv := newPoolServer(t, []config.ProviderConfig{oaiProvider("a", up.srv.URL, false, "k1", "k2")}, nil)

	if rec := generate(t, srv, "m-a"); rec.Code != http.StatusOK {
		t.Fatalf("expected 200 via key rotation, got %d: %s", rec.Code, rec.Body.String())
	}
	if up.byKey["k1"].Load() != 1 || up.byKey["k2"].Load() != 1 {
		t.Fatalf("first request: k1=%d k2=%d", up.byKey["k1"].Load(), up.byKey["k2"].Load())
	}
	if rec := generate(t, srv, "m-a"); rec.Code != http.StatusOK {
		t.Fatalf("second request failed: %d", rec.Code)
	}
	if up.byKey["k1"].Load() != 1 {
		t.Fatalf("exhausted key k1 must be skipped, hit %d times", up.byKey["k1"].Load())
	}
	if up.byKey["k2"].Load() != 2 {
		t.Fatalf("k2 should serve both requests, got %d", up.byKey["k2"].Load())
	}
}

// The motapis-style 403 insufficient_user_quota used to STOP fallback (any 4xx
// except 429 broke the loop). It must now move on to the next provider.
func TestPoolFallsBackOn403QuotaAcrossProviders(t *testing.T) {
	a := newMockUpstream(t, []string{"ka"}, func(string) (int, string) {
		return http.StatusForbidden, `{"error":{"message":"Insufficient balance, remaining $0.000000","code":"insufficient_user_quota"}}`
	})
	b := newMockUpstream(t, []string{"kb"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	srv := newPoolServer(t,
		[]config.ProviderConfig{oaiProvider("a", a.srv.URL, false, "ka"), oaiProvider("b", b.srv.URL, true, "kb")},
		[]string{"b/m-b"})

	rec := generate(t, srv, "m-a")
	if rec.Code != http.StatusOK {
		t.Fatalf("expected fallback to provider b, got %d: %s", rec.Code, rec.Body.String())
	}
	if b.hits.Load() != 1 {
		t.Fatalf("provider b should have served the request, hits=%d", b.hits.Load())
	}
	// Provider a's key is now quarantined: next request goes straight to b.
	_ = generate(t, srv, "m-a")
	if a.hits.Load() != 1 {
		t.Fatalf("provider a must be skipped after quota failure, hits=%d", a.hits.Load())
	}
}

// 503 model_not_found (provider has no channel for this model) must fall back.
func TestPoolFallsBackOnModelNotFound(t *testing.T) {
	a := newMockUpstream(t, []string{"ka"}, func(string) (int, string) {
		return http.StatusServiceUnavailable, `{"error":{"code":"model_not_found","message":"No available channel for model"}}`
	})
	b := newMockUpstream(t, []string{"kb"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	srv := newPoolServer(t,
		[]config.ProviderConfig{oaiProvider("a", a.srv.URL, false, "ka"), oaiProvider("b", b.srv.URL, false, "kb")},
		[]string{"b/m-b"})
	if rec := generate(t, srv, "m-a"); rec.Code != http.StatusOK {
		t.Fatalf("expected fallback, got %d: %s", rec.Code, rec.Body.String())
	}
}

// A malformed request fails identically everywhere: do not spray it across
// providers (and do not quarantine anyone for it).
func TestPoolDoesNotFallBackOnMalformedRequest(t *testing.T) {
	a := newMockUpstream(t, []string{"ka"}, func(string) (int, string) {
		return http.StatusBadRequest, `{"error":{"message":"messages: field required"}}`
	})
	b := newMockUpstream(t, []string{"kb"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	srv := newPoolServer(t,
		[]config.ProviderConfig{oaiProvider("a", a.srv.URL, false, "ka"), oaiProvider("b", b.srv.URL, false, "kb")},
		[]string{"b/m-b"})
	rec := generate(t, srv, "m-a")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 passthrough, got %d", rec.Code)
	}
	if b.hits.Load() != 0 {
		t.Fatalf("malformed request must not reach fallback provider, hits=%d", b.hits.Load())
	}
	for _, h := range srv.keys.Snapshot(srv.store.Get()) {
		if !h.Available {
			t.Fatalf("no key should be quarantined for a 400: %+v", h)
		}
	}
}

// Free-tier fallbacks are tried before paid ones.
func TestPoolPrefersFreeFallbackOverPaid(t *testing.T) {
	primary := newMockUpstream(t, []string{"kp"}, func(string) (int, string) { return http.StatusInternalServerError, `boom` })
	paid := newMockUpstream(t, []string{"kpaid"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	free := newMockUpstream(t, []string{"kfree"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	srv := newPoolServer(t,
		[]config.ProviderConfig{
			oaiProvider("primary", primary.srv.URL, false, "kp"),
			oaiProvider("paid", paid.srv.URL, false, "kpaid"),
			oaiProvider("free", free.srv.URL, true, "kfree"),
		},
		[]string{"paid/m-paid", "free/m-free"})
	if rec := generate(t, srv, "m-primary"); rec.Code != http.StatusOK {
		t.Fatalf("got %d: %s", rec.Code, rec.Body.String())
	}
	if free.hits.Load() != 1 || paid.hits.Load() != 0 {
		t.Fatalf("free fallback must win: free=%d paid=%d", free.hits.Load(), paid.hits.Load())
	}
}

func TestKeysAndCatalogEndpoints(t *testing.T) {
	up := newMockUpstream(t, []string{"k1"}, func(string) (int, string) { return http.StatusOK, poolOKBody })
	srv := newPoolServer(t, []config.ProviderConfig{oaiProvider("a", up.srv.URL, false, "k1-secret-value-123")}, nil)

	for _, path := range []string{"/api/v1/keys", "/api/v1/catalog?usable=1&q=groq"} {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req.Host = "127.0.0.1:24180"
		req.RemoteAddr = "127.0.0.1:50000"
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		if strings.Contains(rec.Body.String(), "k1-secret-value-123") {
			t.Fatalf("%s leaked raw key: %s", path, rec.Body.String())
		}
	}
}
