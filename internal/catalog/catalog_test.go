package catalog

import "testing"

func TestCatalogLoads61Providers(t *testing.T) {
	all, err := All()
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if len(all) != 61 {
		t.Fatalf("expected 61 providers, got %d", len(all))
	}
	seen := map[string]bool{}
	for _, e := range all {
		if e.ID == "" || e.Name == "" {
			t.Fatalf("entry missing id/name: %+v", e)
		}
		if seen[e.ID] {
			t.Fatalf("duplicate id %q", e.ID)
		}
		seen[e.ID] = true
		if e.Usable() && e.BaseURL[:4] != "http" {
			t.Fatalf("%s: bad base url %q", e.ID, e.BaseURL)
		}
	}
}

func TestFindAndSearch(t *testing.T) {
	e, ok := Find("open_router")
	if !ok || !e.Usable() || e.API != "openai-compatible" {
		t.Fatalf("open_router not usable: %+v ok=%v", e, ok)
	}
	if _, ok := Find("no-such"); ok {
		t.Fatal("unexpected hit")
	}
	g, _ := Find("gemini")
	if g.BaseURL != "https://generativelanguage.googleapis.com/v1beta/openai" {
		t.Fatalf("gemini base not normalized: %q", g.BaseURL)
	}
	res, err := Search("groq")
	if err != nil || len(res) == 0 || res[0].ID != "groq" {
		t.Fatalf("search groq: %v %+v", err, res)
	}
	a, _ := Find("anthropic")
	if a.API != "anthropic-messages" {
		t.Fatalf("anthropic dialect: %+v", a)
	}
}

func TestUnsupportedNotUsable(t *testing.T) {
	for _, id := range []string{"vertex", "cloudflare", "github_copilot"} {
		e, ok := Find(id)
		if !ok {
			t.Fatalf("missing %s", id)
		}
		if e.Usable() {
			t.Fatalf("%s must not be usable", id)
		}
	}
}
