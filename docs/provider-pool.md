# Provider pool, fallback & retry

`agy-byom-ide` routes every request through a resilient pool so a single empty,
rate-limited or misconfigured key never stops your coding session.

## Provider catalog (61 providers)

The gateway embeds a directory of 61 providers (`internal/catalog/providers.json`):
name, website, where to get a key, base URL and API dialect. 55 work immediately
after you paste a key; 6 need extra setup (Azure, Bedrock) or special auth
(Vertex, Cloudflare, GitHub Copilot, ChatGPT OAuth) and are marked accordingly.

In **BYOM Studio → Connect → Add API provider**, open the preset list and pick
**All providers (catalog)**. The provider is created with the right base URL and
dialect; paste your key and click **Fetch models**.

`GET /api/v1/catalog` returns the same data. Regenerate it with
`python scripts/gen-catalog.py <provider_catalog.py>`.

> Free-tier availability and limits are controlled by each provider and change
> over time. The catalog lists providers; it does not guarantee any token amount.

## Multiple keys per provider

In a provider's **Settings** add **Extra API keys** (one per line). Keys are used
in order: primary first, then extras. When a key is exhausted or rate limited it
is skipped for a cooldown and the next key serves the request. Keys are stored in
the `0600` vault, masked in every API response, and never copied to Remote SSH
hosts.

## Free first

Mark a provider **Free-tier**. The model you selected is always tried first;
among fallbacks, free providers are tried before paid ones.

## How failures are handled

| Upstream response | What happens |
|---|---|
| 401 invalid key | Next key/provider; key skipped 30 min |
| 402, or 403/429 with quota/billing text | Next key/provider; key skipped 15 min (or `Retry-After`) |
| 403 permission | Next key/provider; key skipped 10 min |
| 429 rate limit | Next key/provider; key skipped for `Retry-After` (default 20 s) |
| 404 / 503 `model_not_found` / "model not available" | Next provider; skipped 10 min |
| 5xx, 408, network error | Retry with backoff, then next provider |
| Request too large / context exceeded | Next provider (model with larger context) |
| 400 malformed request | Stop: it would fail everywhere; no key is penalised |

Fallback only happens before the first byte reaches the client. If every key is
cooling down, the gateway still tries them as a last resort so it recovers on its
own once you top up a balance.

`GET /api/v1/keys` shows per-key health (masked key, cooldown, last error);
`POST /api/v1/keys` clears all cooldowns.

## Attribution

The provider directory (names, public URLs, credential env names) was derived as
factual metadata from [free-claude-code](https://github.com/Alishahryar1/free-claude-code),
which is licensed AGPL-3.0. Only that data was extracted (by `scripts/gen-catalog.py`,
which parses the source without executing it). The pool, classifier and retry code
in this repository is an independent Go implementation. If you redistribute this
project, review the licensing of `internal/catalog/providers.json` for your use.

