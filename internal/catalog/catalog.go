// Package catalog exposes the embedded directory of known LLM providers so the
// Studio can offer one-click setup (base URL, dialect, where to get a key).
//
// The data in providers.json is factual metadata (names, public URLs, env var
// names). Regenerate it with scripts/gen-catalog.py.
package catalog

import (
	_ "embed"
	"encoding/json"
	"sort"
	"strings"
	"sync"
)

//go:embed providers.json
var rawProviders []byte

// Entry describes one provider in the directory.
type Entry struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Website string `json:"website"`
	KeyEnv  string `json:"keyEnv"`
	KeyURL  string `json:"keyUrl"`
	BaseURL string `json:"baseUrl"`
	API     string `json:"api"`    // "openai-compatible" or "anthropic-messages"
	Auth    string `json:"auth"`   // "bearer", "none", "oauth", "special"
	Local   bool   `json:"local"`  // runs on the user's machine
	Status  string `json:"status"` // "ready", "needs-setup", "unsupported"
	Note    string `json:"note,omitempty"`
}

// Usable reports whether the gateway can call this provider after the user
// only supplies an API key (or nothing, for local runtimes).
func (e Entry) Usable() bool { return e.Status == "ready" && e.BaseURL != "" }

type file struct {
	Schema    int     `json:"schema"`
	Providers []Entry `json:"providers"`
}

var (
	once    sync.Once
	entries []Entry
	byID    map[string]Entry
	loadErr error
)

func load() {
	var f file
	if err := json.Unmarshal(rawProviders, &f); err != nil {
		loadErr = err
		return
	}
	entries = f.Providers
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].ID < entries[j].ID })
	byID = make(map[string]Entry, len(entries))
	for _, e := range entries {
		byID[e.ID] = e
	}
}

// All returns every catalog entry sorted by ID. The slice is a copy.
func All() ([]Entry, error) {
	once.Do(load)
	if loadErr != nil {
		return nil, loadErr
	}
	out := make([]Entry, len(entries))
	copy(out, entries)
	return out, nil
}

// Find returns the entry with the given ID.
func Find(id string) (Entry, bool) {
	once.Do(load)
	e, ok := byID[strings.TrimSpace(id)]
	return e, ok
}

// Search returns usable-first entries whose ID or name contains q
// (case-insensitive). An empty q returns everything.
func Search(q string) ([]Entry, error) {
	all, err := All()
	if err != nil {
		return nil, err
	}
	q = strings.ToLower(strings.TrimSpace(q))
	out := make([]Entry, 0, len(all))
	for _, e := range all {
		if q == "" || strings.Contains(strings.ToLower(e.ID), q) || strings.Contains(strings.ToLower(e.Name), q) {
			out = append(out, e)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Usable() != out[j].Usable() {
			return out[i].Usable()
		}
		return out[i].Name < out[j].Name
	})
	return out, nil
}

