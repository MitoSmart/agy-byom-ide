#!/usr/bin/env python3
"""Generate internal/catalog/providers.json from a provider catalog source file.

Extracts only factual metadata (provider id, display name, website, credential
env var/URL, default base URL, auth kind, wire dialect hint). It parses the
source with `ast` and never imports or executes it.

Usage: python scripts/gen-catalog.py <path/to/provider_catalog.py> [out.json]
"""
import ast
import json
import sys
from pathlib import Path

LOCAL_HOSTS = ("localhost", "127.0.0.1")

# Providers whose catalog base URL is not directly usable by an OpenAI-compatible
# /chat/completions client, or that need setup this gateway does not perform.
# Values are (baseUrl override or None, status, note).
OVERRIDES = {
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "ready", "Google AI Studio OpenAI-compat layer"),
    "ollama": ("http://localhost:11434/v1", "ready", "Local Ollama OpenAI-compat endpoint"),
    "azure_openai": (None, "needs-setup", "Set your resource v1 endpoint and deployment name"),
    "bedrock": (None, "needs-setup", "Base URL is region scoped; match your key region"),
    "cloudflare": (None, "unsupported", "Needs account id in URL path plus API token"),
    "vertex": (None, "unsupported", "Needs Google Application Default Credentials"),
    "github_copilot": (None, "unsupported", "Requires signed-in Copilot account (OAuth)"),
    "openai": (None, "unsupported", "ChatGPT subscription OAuth: use the ChatGPT Sign-in tab"),
}


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    src = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("internal/catalog/providers.json")
    tree = ast.parse(src.read_text(encoding="utf-8"))

    consts = {}
    for node in tree.body:
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            v = resolve(node.value, consts)
            if isinstance(v, str):
                consts[node.targets[0].id] = v

    entries = []
    for call in ast.walk(tree):
        if not (isinstance(call, ast.Call) and getattr(call.func, "id", "") == "ProviderDescriptor"):
            continue
        kw = {k.arg: resolve(k.value, consts) for k in call.keywords if k.arg}
        pid = kw.get("provider_id")
        if not isinstance(pid, str):
            continue
        base = kw.get("default_base_url") or ""
        base_override, status, note = OVERRIDES.get(pid, (None, "ready", ""))
        if base_override:
            base = base_override
        auth_kind = kw.get("auth_kind")
        # auth_kind is an enum attribute; resolve() returns its attr name text.
        connected = isinstance(auth_kind, str) and "CONNECTED_ACCOUNT" in auth_kind
        native = bool(kw.get("native_messages_passthrough"))
        local = any(h in base for h in LOCAL_HOSTS)
        if connected:
            auth = "oauth"
        elif local or not kw.get("credential_env"):
            auth = "none" if local else "special"
        else:
            auth = "bearer"
        entries.append({
            "id": pid,
            "name": kw.get("display_name") or pid,
            "website": kw.get("website_url") or "",
            "keyEnv": kw.get("credential_env") or "",
            "keyUrl": kw.get("credential_url") or "",
            "baseUrl": base,
            "api": "anthropic-messages" if native else "openai-compatible",
            "auth": auth,
            "local": local,
            "status": status,
            "note": note,
        })

    entries.sort(key=lambda e: e["id"])
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"schema": 1, "providers": entries}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(entries)} providers -> {out}")
    return 0


def resolve(node, consts):
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Name):
        return consts.get(node.id)
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.JoinedStr):
        return None
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
        a, b = resolve(node.left, consts), resolve(node.right, consts)
        if isinstance(a, str) and isinstance(b, str):
            return a + b
    return None


if __name__ == "__main__":
    sys.exit(main())
