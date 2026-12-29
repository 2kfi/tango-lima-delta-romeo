# Vellum documentation

Everything you need to get a board online, understand the workspace, and make
it your own.

## Pick your path

| I want to… | Start here |
| --- | --- |
| Install Vellum in a few minutes | [Getting started](getting-started.md) |
| Understand the `.env` file | [Configuration](configuration.md) |
| Learn the board and file workspace | [Workspace guide](workspace-guide.md) |
| Understand the supplied UI design and implementation boundaries | [Vellum UI design](vellum-ui-design.md) |
| Back up or restore my data | [Data and backups](data-and-backups.md) |
| Put it behind a domain and HTTPS | [Deployment](deployment.md) |
| Build a custom editor extension | [Plugin development](plugin-development.md) |
| Understand the internals | [Architecture](architecture.md) |
| Fix a common issue | [Troubleshooting](troubleshooting.md) |

## At a glance

- **Runtime:** Node.js 26
- **Deployment:** Docker Compose or local Node.js
- **Container:** `ghcr.io/2kfi/tango-lima-delta-romeo`
- **Architectures:** `linux/amd64` and `linux/arm64`
- **Persistent storage:** the `tldr-board-data` Docker volume
- **Database:** SQLite
- **Editor:** tldraw SDK

## Before exposing it publicly

Vellum is still an evolving foundation. All signed-in users currently
share access to every board and project file. There are no board-level ACLs or
private workspaces. Public deployments should use HTTPS, keep registration
disabled unless needed, and restrict access at the network or reverse-proxy
layer. See [Security and access](configuration.md#security-and-access).
