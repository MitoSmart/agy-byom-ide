# agy-byom-ide

**English** | [Tiếng Việt](README.vi.md)

**BYOM Studio for Antigravity IDE** — run your own API keys, local LLMs (Ollama, LM Studio, vLLM, llama.cpp), and ChatGPT Subscription OAuth directly inside **Antigravity IDE**, with **IDE-managed gateway lifecycle** and **automatic Remote SSH support** via SSH `RemoteForward`.

Based on the MIT-licensed Go gateway and Studio UI from [minhdevtry/agy-byom](https://github.com/minhdevtry/agy-byom).

## Key Features

- **One-Click Onboarding (`BYOM: Quick Setup (Gateway + IDE Routing)`)**: Automatically runs on first install to start the gateway, sync IDE settings, register the Remote SSH companion, and configure Windows routing.
- **IDE-Managed Gateway Auto-Start**: Starts `agy-byom serve` automatically when Antigravity IDE launches (`agyByom.autoStartGateway: true`) and stops the IDE-managed gateway when Antigravity IDE closes (`agyByom.stopGatewayOnExit: true`) — **without installing a Windows Startup script**.
- **Automatic Binary Download (SHA-256 Verified)**: If `agy-byom` is not already installed locally, the extension downloads the matching release binary from GitHub Releases (`agyByom.releaseRepo`) and verifies `SHA256SUMS.txt`.
- **Two Windows IDE Routing Modes**:
  - **Always-On (Recommended)**: Sets Windows User environment variables (`CLOUD_CODE_URL`, `GOOGLE_GEMINI_BASE_URL`, `AICODE_ENDPOINT_URL`, `GEMINI_API_KEY`) so Antigravity IDE loads BYOM models whenever launched normally.
  - **Desktop Shortcut**: Creates `Antigravity IDE (BYOM).lnk` pointing to `launch-antigravity-ide.cmd` if you prefer per-session routing without modifying User environment variables.
- **Provider Pool with Fallback & Retry**: a built-in directory of 61 providers, multiple API keys per provider with automatic rotation, free-tier-first fallback ordering, and failure-aware retry (billing/quota, auth, rate-limit and missing-model errors move to the next key/provider instead of stopping). See [docs/provider-pool.md](docs/provider-pool.md).
- **Reload-on-Save Prompt**: Saving configuration in BYOM Studio prompts to reload the Antigravity IDE window so newly enabled models appear in the model picker.
- **Automatic Remote SSH Support**: Registers `mito-agy-byom.agy-byom-ide-remote` in `remote.SSH.defaultExtensions` and configures `~/.ssh/config` (`RemoteForward 24180 127.0.0.1:24180`) so remote sessions use your local gateway without ever copying API keys to remote servers.

## Quick Start

> For the full end-to-end walkthrough (gateway lifecycle, 61-provider catalog, multi-key pool, Remote SSH, and troubleshooting), see [docs/USER_GUIDE.md](docs/USER_GUIDE.md) ([Tiếng Việt](docs/USER_GUIDE.vi.md)).

1. **Install the extension** (`mito-agy-byom.agy-byom-ide`) in Antigravity IDE.
2. **First-run onboarding** starts automatically (or run **Command Palette → `BYOM: Quick Setup (Gateway + IDE Routing)`**):
   - Auto-downloads `agy-byom` if missing and starts the gateway at `http://127.0.0.1:24180`.
   - Syncs `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv`.
   - On Windows, choose **Enable Always-On (Recommended)** (then fully close and reopen Antigravity IDE once) or **Create Desktop Shortcut**.
3. **Add a Provider**: Open **BYOM Studio** from the Activity Bar → **Connect** tab → pick a preset or OpenAI/Anthropic-compatible provider → paste your API key → **Fetch models** → toggle models on → **Save & Apply**.
4. **Reload Window** if prompted, then select your BYOM model in the Antigravity IDE model picker.

## Architecture

- **Go Gateway (`cmd/agy-byom`, `internal/`)**: Loopback proxy at `127.0.0.1:24180`, translating Antigravity's Gemini wire protocol to Anthropic Messages, OpenAI Chat Completions, and OpenAI Responses API, with `ReplayCache`, Smart Router, Circuit Breaker, and `0600` vault (`%APPDATA%\agy-byom\config.json` on Windows, `~/.config/agy-byom/config.json` on macOS/Linux).
- **`packages/ext-ui` (`mito-agy-byom.agy-byom-ide`, `extensionKind: ["ui"]`)**:
  - Adds **BYOM Studio** directly to Antigravity IDE's Activity Bar.
  - Auto-starts/stops `agy-byom serve` with the IDE, manages Status Bar health (`BYOM: Online`), and syncs Antigravity IDE routing settings.
  - Configures `~/.ssh/config` (`RemoteForward 24180 127.0.0.1:24180`) and registers `mito-agy-byom.agy-byom-ide-remote` in `remote.SSH.defaultExtensions`.
- **`packages/ext-remote` (`mito-agy-byom.agy-byom-ide-remote`, `extensionKind: ["workspace"]`)**:
  - Automatically installed on Remote SSH hosts via OpenVSX (`remote.SSH.defaultExtensions`).
  - Verifies the forwarded `127.0.0.1:24180/healthz` tunnel from the remote machine and syncs remote IDE settings without ever copying API keys to the remote server.
- **Gateway Admin APIs**: `/healthz`, `/api/v1/overview`, `/api/v1/config`, `/api/v1/catalog`, `/api/v1/keys`.

## Commands

| Command | Description |
|---|---|
| `BYOM: Open BYOM Studio` | Focus the BYOM Studio Activity Bar panel. |
| `BYOM: Quick Setup (Gateway + IDE Routing)` | Run full setup (auto-start with IDE, sync settings, Remote SSH registration, Windows routing mode). |
| `BYOM: Start Local Gateway` | Start `agy-byom serve` if offline. |
| `BYOM: Stop Managed Gateway` | Stop the gateway process started by this IDE session. |
| `BYOM: Sync Antigravity IDE Settings` | Sync `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv`. |
| `BYOM: Enable Always-On IDE Routing (Windows User Env)` | Set Windows User environment variables for BYOM routing (gateway still starts with IDE, not Windows boot). |
| `BYOM: Disable Always-On IDE Routing` | Remove BYOM Windows User environment variables. |
| `BYOM: Create Desktop Shortcut (Antigravity IDE BYOM)` | Create `Antigravity IDE (BYOM).lnk` on Desktop using `launch-antigravity-ide.cmd`. |
| `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` | Add `RemoteForward 24180 127.0.0.1:24180` to a host in `~/.ssh/config`. |
| `BYOM: Enable Auto-Install on Remote SSH` | Add `mito-agy-byom.agy-byom-ide-remote` to `remote.SSH.defaultExtensions`. |

## Remote SSH Usage

1. Run `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` and select your SSH host from `~/.ssh/config`.
2. Connect to the host via Remote SSH in Antigravity IDE.
3. Because `mito-agy-byom.agy-byom-ide-remote` is in `remote.SSH.defaultExtensions`, Antigravity IDE automatically installs the companion extension on the remote host, checks `127.0.0.1:24180/healthz` through the SSH tunnel, and configures remote IDE settings.

## Troubleshooting

- **Status bar shows `BYOM: Online (No Env)` on Windows**: Antigravity IDE started without `CLOUD_CODE_URL`. Run `BYOM: Quick Setup (Gateway + IDE Routing)` or `BYOM: Enable Always-On IDE Routing (Windows User Env)`, then fully close and reopen Antigravity IDE once.
- **Newly enabled models are missing from the model picker**: Save & Apply in BYOM Studio and run **Developer: Reload Window** (or fully reopen Antigravity IDE if you just enabled Always-On env vars).
- **Remote SSH shows gateway unreachable**: Ensure your local gateway is running (`BYOM: Online`) and the SSH host entry in `~/.ssh/config` includes `RemoteForward 24180 127.0.0.1:24180` (reconnect SSH after editing `~/.ssh/config`).

## Development & Packaging

```powershell
npm install
npm run build
npm test
npm run package
```

VSIX packages are output to `dist/`:
- `dist/agy-byom-ide-0.1.0.vsix`
- `dist/agy-byom-ide-remote-0.1.0.vsix`

Install locally in Antigravity IDE:

```powershell
antigravity-ide --install-extension dist/agy-byom-ide-remote-0.1.0.vsix
antigravity-ide --install-extension dist/agy-byom-ide-0.1.0.vsix
```

## Publishing to OpenVSX

1. Register namespace `mito-agy-byom` on [open-vsx.org](https://open-vsx.org) and sign the Eclipse OpenVSX Publisher Agreement.
2. Add repository secret `OVSX_PAT` in GitHub Actions.
3. Push a version tag (`git tag v0.1.0 && git push origin v0.1.0`) to trigger `.github/workflows/release.yml`.

## License

MIT — see [LICENSE](LICENSE).
