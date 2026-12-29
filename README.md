# Vellum

<p align="center">
  <strong>Draw the idea. Drop in the files. Build it together.</strong><br />
  A self-hosted canvas and shared project workspace for teams that think visually.
</p>

<p align="center">
  <a href="https://github.com/2kfi/tango-lima-delta-romeo/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/2kfi/tango-lima-delta-romeo/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://github.com/2kfi/tango-lima-delta-romeo/actions/workflows/release.yml"><img alt="Container CD" src="https://github.com/2kfi/tango-lima-delta-romeo/actions/workflows/release.yml/badge.svg" /></a>
  <a href="https://github.com/2kfi/tango-lima-delta-romeo/pulls"><img alt="Pull requests welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" /></a>
</p>

Vellum brings a collaborative [tldraw](https://tldraw.dev/) canvas and a
shared project workspace into one self-hosted app. Sketch ideas, plan scenes,
collect references, edit project files, and keep the whole workspace on your
own server.

**One app. One shared space. Your data stays on your server.**

> Vellum is an independent community project. It is not affiliated with,
> endorsed by, or a replacement for tldraw Inc.'s hosted services.

## Get your board running

The fastest route is the interactive installer. It needs **Bash, curl, Docker
Engine, and the Docker Compose v2 plugin**. It does not install Docker for you.

```bash
curl -fsSL https://raw.githubusercontent.com/2kfi/tango-lima-delta-romeo/main/scripts/install.sh | bash
```

The installer creates `~/TLDR`, asks for your tldraw license key and a few
deployment settings, generates your first-run setup token, downloads the
production Compose file, then pulls and starts the app. Use the printed token
to create the first administrator account.

For direct access over a private LAN or `http://localhost:3000`, answer **No**
to the HTTPS question. Answer **Yes** only when the URL you open in your browser
is already served over HTTPS (usually through a reverse proxy).

**Prefer to inspect before running?** Download the script, read it, then run it:

```bash
curl -fsSLO https://raw.githubusercontent.com/2kfi/tango-lima-delta-romeo/main/scripts/install.sh
less install.sh
bash install.sh
```

Already running Docker? Your install lives in `~/TLDR`:

```bash
cd ~/TLDR
docker compose pull
docker compose up -d
```

See the **[Getting started guide](docs/getting-started.md)** for manual
installation, local builds, and first-run setup.

## A workspace, not just a canvas

| | What you get |
| --- | --- |
| **A real shared whiteboard** | The full tldraw editor, live collaboration, cursors, and presence. |
| **Boards that stick around** | SQLite-backed rooms survive refreshes, disconnects, and container restarts. |
| **A project sidekick** | A shared file explorer with folders, uploads, and file management. |
| **Room-based team chat** | Keep each board's conversation beside the canvas, with a separate workspace-wide chat. Messages persist in SQLite. |
| **Workshop-ready canvas** | Quick sticky notes, section frames, brainstorm/retro/planning templates, and a session timer. |
| **Files meet the canvas** | Drag supported media and text files from the explorer onto a board. |
| **Write where you work** | Edit text with CodeMirror and read Markdown in preview mode. |
| **Your canvas, your view** | Pick plain, zoom-aware dots, or grid backgrounds per board in your browser. |
| **Room to extend** | Add trusted, build-time plugins for tools, shapes, bindings, assets, and UI components. |
| **Self-hosted by design** | One Node.js service and a Docker volume. No Redis, PostgreSQL, or object-storage service required. |

## How it fits together

The browser runs the React/tldraw workspace, including the workshop toolbar, project browser, and chat panel. A small Node.js 26 + Fastify
service handles authentication, HTTP APIs, WebSockets, uploads, chat, and static
files. SQLite stores accounts, board documents, and chat messages; the Docker volume stores
uploads and shared project files.

```text
Your browser
    │
    ├── tldraw canvas + workspace UI
    │
    ▼
Node.js 26 / Fastify
    ├── Authentication + sessions
    ├── Live collaboration (WebSocket)
    ├── Board rooms + chat history (SQLite)
    ├── Shared project files + uploads
    └── Built frontend
             │
             ▼
        Docker volume
```

## Documentation

Start with the guide that matches what you're doing:

- **[Documentation home](docs/README.md)** — the full guide map.
- **[Getting started](docs/getting-started.md)** — installer, manual Docker setup, and development.
- **[Configuration](docs/configuration.md)** — every environment variable, explained.
- **[Workspace guide](docs/workspace-guide.md)** — boards, collaboration, files, and canvas controls.
- **[Vellum UI design](docs/vellum-ui-design.md)** — responsive UI source, screen structure, and implementation boundaries.
- **[Data and backups](docs/data-and-backups.md)** — what is stored, where it lives, and how to back it up.
- **[Deployment](docs/deployment.md)** — reverse proxies, HTTPS, GHCR, and optional SSH-based CD.
- **[Plugin development](docs/plugin-development.md)** — extend the editor with your own code.
- **[Architecture](docs/architecture.md)** — how the pieces fit together.
- **[Troubleshooting](docs/troubleshooting.md)** — common setup and runtime issues.

## Important boundaries

Vellum is an evolving workspace foundation, not a complete project-management
suite. Today, **every authenticated account can access and edit every board and
the shared project files**. Board URLs are not a separate permission system.
There are no board-level access controls, private user workspaces, version
history, organization management, or admin user-management screen yet.

Registration is disabled by default. Enabling it allows anyone who can reach
the instance to create an account. Put public deployments behind HTTPS, keep
the setup token private, and review the [security notes](docs/configuration.md#security-and-access).

## Build it locally

Development requires **Node.js 26 or newer** and npm:

```bash
npm install
npm run dev
```

Vite serves the frontend on port `5173` and proxies API, WebSocket, and asset
requests to the Node server on port `3000`.

To build and run the production app locally:

```bash
npm run build
npm start
```

For a Docker build from source, use the build override:

```bash
docker compose -f compose.yaml -f compose.build.yaml up --build -d
```

## Built with

[tldraw](https://tldraw.dev/) · [React](https://react.dev/) ·
[TypeScript](https://www.typescriptlang.org/) ·
[CodeMirror](https://codemirror.net/) · [Vite](https://vite.dev/) ·
[Fastify](https://fastify.dev/) · [Node.js](https://nodejs.org/) · SQLite

## Licensing

The application code and the tldraw SDK have separate licensing terms. This
repository does not relicense the tldraw SDK. A valid production tldraw license
key is required for a licensed deployment; keys are hostname-restricted and
are supplied at runtime using `TLDRAW_LICENSE_KEY`.

Read the official [tldraw license information](https://tldraw.dev/community/license)
and [license-key documentation](https://tldraw.dev/sdk-features/license).
Keep the SDK's required attribution visible unless your license explicitly
allows removing it.
