# BYOM Remote SSH Bridge

Workspace companion extension (`mito-agy-byom.agy-byom-ide-remote`) for **BYOM Studio for Antigravity IDE** (`mito-agy-byom.agy-byom-ide`).

## How It Works

1. **Auto-Install on Remote SSH**: When `mito-agy-byom.agy-byom-ide` is installed locally, it adds `mito-agy-byom.agy-byom-ide-remote` to `remote.SSH.defaultExtensions`. Whenever you connect to a remote SSH host in Antigravity IDE, this companion extension installs automatically on the remote host from OpenVSX.
2. **Tunnel Verification**: Checks `http://127.0.0.1:24180/healthz` on the remote host to verify your SSH `RemoteForward 24180 127.0.0.1:24180` tunnel back to your local `agy-byom` gateway.
3. **Zero-Secret Remote Sync**: Syncs `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv` (with loopback placeholder key `agy-byom-local`) on the remote host without ever copying your provider API keys or OAuth tokens to the remote machine.

## Commands

| Command | Description |
|---|---|
| `BYOM Remote: Check SSH Tunnel Status` | Probe the forwarded gateway `/healthz` endpoint from the remote host. |
| `BYOM Remote: Sync Remote IDE Settings` | Sync remote Antigravity IDE routing settings to the forwarded gateway URL. |

## Settings

| Setting | Default | Description |
|---|---|---|
| `agyByomRemote.gatewayUrl` | `"http://127.0.0.1:24180"` | Forwarded local `agy-byom` gateway URL reachable from the remote host. |
| `agyByomRemote.autoSyncSettings` | `true` | Automatically sync `jetski.cloudCodeUrl`, `codeiumDev.disableOneLS`, and `codeiumDev.languageServerEnv` in the remote IDE session. |

## Manual `~/.ssh/config` Example

On your local machine, you can either run `BYOM: Configure SSH Host Tunnel (RemoteForward 24180)` from BYOM Studio or add this to `~/.ssh/config`:

```sshconfig
Host my-remote-server
  HostName 192.168.1.50
  User ubuntu
  RemoteForward 24180 127.0.0.1:24180
  ExitOnForwardFailure yes
```
