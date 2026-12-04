# User Guide — BYOM Studio for Antigravity IDE

This guide walks through installing, configuring, and troubleshooting **BYOM Studio for Antigravity IDE** (`agy-byom-ide`).

---

## 1. Installation & First-Run Setup

1. Install **`mito-agy-byom.agy-byom-ide`** in Antigravity IDE (from OpenVSX or local `.vsix` files in `dist/`):
   ```powershell
   antigravity-ide --install-extension dist/agy-byom-ide-remote-0.1.0.vsix
   antigravity-ide --install-extension dist/agy-byom-ide-0.1.0.vsix
   ```
2. On first startup, **Quick Setup** runs automatically (you can re-run it anytime via `Ctrl+Shift+P` → **`BYOM: Quick Setup (Gateway + IDE Routing)`**):
   - Locates `agy-byom` (or downloads the matching GitHub Release binary with SHA-256 verification against `SHA256SUMS.txt`).
   - Starts the local gateway at `http://127.0.0.1:24180` and enables **`agyByom.autoStartGateway`**.
   - Removes any legacy OS boot startup script (such as Windows Startup `agy-byom.vbs`) so the gateway runs **only with Antigravity IDE**, not at Windows boot.
   - Syncs `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv` in Antigravity IDE `settings.json`.
   - Registers `mito-agy-byom.agy-byom-ide-remote` in `remote.SSH.defaultExtensions`.

---

## 2. Gateway Lifecycle (IDE-Managed)

By default, the gateway follows your Antigravity IDE session:

- **`agyByom.autoStartGateway` (`true`)**: Automatically starts `agy-byom serve --port 24180` when Antigravity IDE launches and recovers it if it exits unexpectedly.
- **`agyByom.stopGatewayOnExit` (`true`)**: Automatically stops the IDE-started gateway process when Antigravity IDE closes.
- Manual controls in Command Palette:
  - **`BYOM: Start Local Gateway`** — start `agy-byom serve` if offline.
  - **`BYOM: Stop Managed Gateway`** — stop the gateway started by the current IDE session.

> **Important:** While the gateway is running, it keeps its active configuration in memory. Always add or edit providers through **BYOM Studio** (or `PUT /api/v1/config`) instead of running the CLI `agy-byom add-provider` command against a live gateway, otherwise saving from Studio later may overwrite CLI edits.

---

## 3. Windows IDE Routing Modes

On Windows, Antigravity IDE reads `CLOUD_CODE_URL` when the IDE process starts:

1. **Always-On (Recommended)**
   - Run **`BYOM: Enable Always-On IDE Routing (Windows User Env)`** (or select it during Quick Setup).
   - Sets Windows User environment variables (`CLOUD_CODE_URL`, `GOOGLE_GEMINI_BASE_URL`, `AICODE_ENDPOINT_URL`, and placeholder `GEMINI_API_KEY` if unset).
   - **Fully close all Antigravity IDE windows and reopen once** so the IDE inherits these variables.
   - These variables are passive — the gateway still starts only when Antigravity IDE launches.
   - To undo: run **`BYOM: Disable Always-On IDE Routing`**.

2. **Desktop Shortcut (Per-Session)**
   - Run **`BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)`**.
   - Creates `Antigravity IDE (BYOM).lnk` on your Desktop pointing to `%APPDATA%\agy-byom\launch-antigravity-ide.cmd`.

---

## 4. Adding Providers & Models

Open **BYOM Studio** from the Activity Bar → **Connect** tab:

### A. Cloud & Catalog Providers (61 Providers)
1. Under **Add API provider**, open the preset dropdown and pick a quick preset or any entry under **All providers (catalog)** (55 providers work immediately with an API key).
2. Open the provider's **Settings** → paste your **API key**.
3. Optional:
   - Add **Extra API keys** (one per line) so the gateway automatically rotates keys when the primary key hits a rate limit (`429`) or runs out of quota/balance (`402`/`403`).
   - Toggle **Free-tier provider** on if this is a free-tier account so fallback routing tries free providers before paid ones.
4. Click **Fetch models** to discover available model IDs (or type a model ID manually and click **+ Add**).
5. Click **Test** on a model to verify connectivity, toggle the models you want enabled, then click **Save & Apply**.
6. If prompted, click **Reload Window** so newly enabled models appear in the Antigravity IDE model picker.

### B. Local Runtimes (Ollama, LM Studio, vLLM, llama.cpp)
- Click **Detect local** in **Connect** to scan local ports, or choose **Ollama (Local)** / **LM Studio (Local)** from the preset list.

### C. ChatGPT Subscription (OAuth)
- In **Connect → ChatGPT Sign-in**, click **+ Add account** (or **Import ~/.codex**), finish browser sign-in, then click **Fetch & add models**.

---

## 5. Managing Models, Routing & Usage

- **Enable / Disable models**: Toggle models in **Models** or **Connect**, then **Save & Apply**.
- **Delete a model or provider**: Click `×` on a model row (or **Delete** on a provider card), confirm in the modal dialog, and click **Save & Apply**.
- **Fallback & Retry**: Configured in **More → Routing** (`Fallback order`, `Fallback enabled`) and **More → Guardrails** (`Max retries`). See [docs/provider-pool.md](provider-pool.md) for the full failure-classification table (`401`, `402`, `403`, `429`, `404`/`503`, `5xx`).
- **Key Health**: `GET /api/v1/keys` (and each provider's **Settings** panel) shows active vs cooling-down keys; `POST /api/v1/keys` clears all key cooldowns immediately.

---

## 6. Remote SSH Usage

1. On your local machine, run **`BYOM: Configure SSH Host Tunnel (RemoteForward 24180)`** and pick your SSH host from `~/.ssh/config`.
2. Connect to that host via Remote SSH in Antigravity IDE.
3. Antigravity IDE automatically installs **`mito-agy-byom.agy-byom-ide-remote`** on the remote host via `remote.SSH.defaultExtensions`, verifies `http://127.0.0.1:24180/healthz` through the SSH tunnel, and syncs remote IDE settings — **your API keys stay strictly on your local machine**.

---

## 7. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Status bar shows `BYOM: Online (No Env)` | Antigravity IDE started without `CLOUD_CODE_URL` on Windows | Run `BYOM: Enable Always-On IDE Routing (Windows User Env)`, then **fully close and reopen** Antigravity IDE once. |
| Models missing from picker after Save & Apply | IDE model catalog not refreshed | Run **Developer: Reload Window** (`Ctrl+Shift+P`). |
| `HTTP 402` or `HTTP 403 insufficient_user_quota` on Test | Upstream key has `$0` balance, exceeded free quota, or token quota cap is `0` | Top up balance / enable Unlimited quota on that provider's dashboard, or add another key/provider to the pool. |
| `HTTP 404` on Gemini model (e.g., `gemini-2.5-flash`) | Model deprecated for new Google AI Studio keys | Click **Fetch models** and use current models such as `gemini-3.5-flash-lite`, `gemini-3.5-flash`, or `gemini-3.1-flash-lite`. |
| `BYOM: Offline` | Gateway process not running or blocked port `24180` | Run `BYOM: Start Local Gateway` or check `agyByom.binaryPath` in Settings. |
| Remote SSH cannot reach gateway | Missing `RemoteForward 24180 127.0.0.1:24180` or stale SSH session | Run `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` and reconnect SSH. |

