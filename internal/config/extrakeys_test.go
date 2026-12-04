package config

import (
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
)

func extraKeyConfig(store *Store) Config {
	cfg := store.Get()
	cfg.Providers = []ProviderConfig{{
		ID: "p", Name: "P", Enabled: true, API: "openai-compatible",
		BaseURL: "https://api.example.com/v1", AuthType: "bearer",
		APIKey:    NewSecret("sk-primary-1111111111"),
		ExtraKeys: []SecretString{NewSecret("sk-extra-2222222222"), NewSecret("sk-extra-3333333333")},
		Free:      true,
		Models: []ModelConfig{{ID: "m", Alias: "m", Name: "m", Enabled: true,
			Inputs: []string{"text"}, ContextWindow: 1000, MaxTokens: 100}},
	}}
	return cfg
}

func TestExtraKeysPersistAndReload(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	store, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Save(extraKeyConfig(store)); err != nil {
		t.Fatalf("save: %v", err)
	}
	reloaded, err := NewStore(path)
	if err != nil {
		t.Fatal(err)
	}
	p := reloaded.Get().Providers[0]
	keys := p.AllKeys()
	if len(keys) != 3 || keys[1].Expose() != "sk-extra-2222222222" || keys[2].Expose() != "sk-extra-3333333333" {
		t.Fatalf("extra keys not persisted in order: %d", len(keys))
	}
	if !p.Free {
		t.Fatal("free flag not persisted")
	}
}

func TestExtraKeysMaskedInJSONAndPreservedOnUpdate(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Save(extraKeyConfig(store)); err != nil {
		t.Fatal(err)
	}

	// Public JSON must never contain raw keys.
	raw, err := json.Marshal(store.Get())
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{"sk-primary-1111111111", "sk-extra-2222222222", "sk-extra-3333333333"} {
		if strings.Contains(string(raw), secret) {
			t.Fatalf("raw key leaked in public JSON: %s", secret)
		}
	}

	// The UI round-trips masked values; they must not overwrite stored keys.
	var roundTrip Config
	if err := json.Unmarshal(raw, &roundTrip); err != nil {
		t.Fatal(err)
	}
	if _, err := store.UpdateFromAPI(roundTrip); err != nil {
		t.Fatalf("update with masked keys: %v", err)
	}
	keys := store.Get().Providers[0].AllKeys()
	if len(keys) != 3 || keys[0].Expose() != "sk-primary-1111111111" ||
		keys[1].Expose() != "sk-extra-2222222222" || keys[2].Expose() != "sk-extra-3333333333" {
		t.Fatal("masked placeholders overwrote stored keys")
	}
}

// Deleting or reordering masked rows in the UI must keep the right keys.
func TestMaskedExtraKeysSurviveDeleteAndReorder(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Save(extraKeyConfig(store)); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(store.Get())
	var incoming Config
	if err := json.Unmarshal(raw, &incoming); err != nil {
		t.Fatal(err)
	}
	// Drop the first extra key ("...2222"), keep the second ("...3333").
	incoming.Providers[0].ExtraKeys = incoming.Providers[0].ExtraKeys[1:]
	if _, err := store.UpdateFromAPI(incoming); err != nil {
		t.Fatalf("update: %v", err)
	}
	keys := store.Get().Providers[0].AllKeys()
	if len(keys) != 2 || keys[1].Expose() != "sk-extra-3333333333" {
		t.Fatalf("wrong key kept after delete: %d keys", len(keys))
	}

	// A mask that matches nothing stored must be rejected, never saved.
	incoming.Providers[0].ExtraKeys = []SecretString{NewSecret("zzzz••••yyyy")}
	if _, err := store.UpdateFromAPI(incoming); err == nil {
		t.Fatal("unmatched masked placeholder must be rejected")
	}
}

func TestExtraKeysLimitAndCleanup(t *testing.T) {
	store, err := NewStore(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatal(err)
	}
	cfg := extraKeyConfig(store)
	cfg.Providers[0].ExtraKeys = []SecretString{NewSecret("  "), NewSecret("sk-keep-4444444444")}
	if err := store.Save(cfg); err != nil {
		t.Fatalf("save: %v", err)
	}
	if got := len(store.Get().Providers[0].AllKeys()); got != 2 {
		t.Fatalf("blank extra keys must be dropped, got %d keys", got)
	}

	cfg = extraKeyConfig(store)
	cfg.Providers[0].ExtraKeys = nil
	for i := 0; i <= MaxExtraKeys; i++ {
		cfg.Providers[0].ExtraKeys = append(cfg.Providers[0].ExtraKeys, NewSecret("sk-bulk-"+strings.Repeat("x", 10)+string(rune('a'+i))))
	}
	if err := store.Save(cfg); err == nil {
		t.Fatal("expected error when exceeding MaxExtraKeys")
	}
}
