# BYOM Studio for Antigravity IDE

Manage custom LLM API keys, local runtimes (Ollama, LM Studio, vLLM, llama.cpp), and ChatGPT Subscription OAuth directly inside **Antigravity IDE**, with **IDE-managed gateway auto-start** and **automatic Remote SSH tunnel bridging** (`RemoteForward 24180 127.0.0.1:24180`).

## Features

- **BYOM Studio Panel**: Configure providers, fetch/toggle models, test tool calling, monitor live telemetry, and manage ChatGPT OAuth pools right in the Activity Bar.
- **IDE-Managed Gateway Lifecycle**: Automatically starts `agy-byom serve` when Antigravity IDE launches (`agyByom.autoStartGateway`) and stops it when Antigravity IDE closes (`agyByom.stopGatewayOnExit`), without adding a Windows Startup script.
- **Automatic Binary Download**: Downloads the matching `agy-byom` binary from GitHub Releases on first run with SHA-256 verification against `SHA256SUMS.txt`.
- **One-Click Onboarding (`BYOM: Quick Setup (Gateway + IDE Routing)`)**: Sets up gateway auto-start, syncs IDE settings, registers Remote SSH auto-install, and helps configure Windows routing.
- **Provider Pool & 61-Provider Catalog**: Choose from 61 catalog providers under **All providers (catalog)** (55 ready with an API key), add **Extra API keys** per provider for automatic rotation, mark **Free-tier** providers to try free fallbacks before paid ones, and rely on failure-aware retry/fallback across `401`/`402`/`403`/`429`/`5xx`. See [docs/provider-pool.md](../../docs/provider-pool.md).
- **Reload-on-Save**: Prompts to reload Antigravity IDE when saving configuration changes so updated models appear in the picker.
- **Remote SSH Tunnel Helper**: Adds `RemoteForward 24180 127.0.0.1:24180` to `~/.ssh/config` and registers `mito-agy-byom.agy-byom-ide-remote` in `remote.SSH.defaultExtensions`.

## Windows IDE Routing Modes

Antigravity IDE on Windows reads `CLOUD_CODE_URL` at process launch time for full model routing:

1. **Always-On (Recommended)** — Run `BYOM: Enable Always-On IDE Routing (Windows User Env)` (or pick it in Quick Setup) to set Windows User environment variables:
   - `CLOUD_CODE_URL=http://127.0.0.1:24180`
   - `GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:24180`
   - `AICODE_ENDPOINT_URL=http://127.0.0.1:24180`
   - `GEMINI_API_KEY=agy-byom-local` (only if unset)
   Then fully close and reopen Antigravity IDE once. These are passive environment variables — the gateway still starts only when Antigravity IDE launches.
2. **Desktop Shortcut** — Run `BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)` to generate `Antigravity IDE (BYOM).lnk` launching Antigravity IDE via `%APPDATA%\agy-byom\launch-antigravity-ide.cmd`.

## Commands

| Command | Purpose |
|---|---|
| `BYOM: Open BYOM Studio` | Open the BYOM Studio side panel. |
| `BYOM: Quick Setup (Gateway + IDE Routing)` | Run guided setup for gateway, IDE settings, Remote SSH, and Windows routing. |
| `BYOM: Start Local Gateway` | Start `agy-byom serve` locally if offline. |
| `BYOM: Stop Managed Gateway` | Stop the gateway process started by the current IDE session. |
| `BYOM: Sync Antigravity IDE Settings` | Sync `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv`. |
| `BYOM: Enable Always-On IDE Routing (Windows User Env)` | Enable Windows User env vars for BYOM routing and keep gateway IDE-managed. |
| `BYOM: Disable Always-On IDE Routing` | Remove BYOM Windows User env vars. |
| `BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)` | Create a Desktop shortcut launcher for Antigravity IDE. |
| `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` | Add `RemoteForward 24180 127.0.0.1:24180` to an SSH host in `~/.ssh/config`. |
| `BYOM: Enable Auto-Install on Remote SSH` | Register `mito-agy-byom.agy-byom-ide-remote` in `remote.SSH.defaultExtensions`. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `agyByom.releaseRepo` | `"MitoSmart/agy-byom-ide"` | GitHub repository (`owner/repo`) used to auto-download `agy-byom` release binaries. |
| `agyByom.gatewayUrl` | `"http://127.0.0.1:24180"` | Local `agy-byom` gateway loopback URL. |
| `agyByom.autoStartGateway` | `true` | Automatically start the local gateway when Antigravity IDE launches. |
| `agyByom.stopGatewayOnExit` | `true` | Automatically stop the IDE-started gateway when Antigravity IDE closes. |
| `agyByom.autoSyncIdeSettings` | `true` | Automatically sync `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv`. |
| `agyByom.autoRegisterRemoteExtension` | `true` | Automatically add `mito-agy-byom.agy-byom-ide-remote` to `remote.SSH.defaultExtensions`. |
| `agyByom.binaryPath` | `""` | Optional custom path to the `agy-byom` binary. |
