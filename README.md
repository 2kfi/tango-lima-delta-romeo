# TLDR Board

A lightweight, self-hosted collaborative whiteboard built on the official
tldraw SDK. The frontend follows the official `npm create tldraw@latest`
**basic** starter (Vite + React + TypeScript), with a small Node.js sync server
added for shared boards and local file storage.

> This is an independent community project. It is not affiliated with or
> endorsed by tldraw Inc.

The frontend starter is the official **basic** template. Its scaffold command is:

```sh
npm create tldraw@latest . -- --template basic
```

The Node sync backend, Docker deployment, persistent storage, and plugin
extension points are added on top of that starter.

## What it includes

- The full tldraw editor UI and canvas tools.
- Real-time collaboration, live cursors, and presence through `@tldraw/sync`.
- One SQLite-backed document room per board ID.
- Images and other uploaded assets stored on the server's data volume.
- A workspace overview that discovers boards from persistent SQLite files, with multiple boards in the same shared project.
- A per-board, client-side canvas background switch for plain white, zoom-aware dots, and grid patterns; preferences stay in the browser.
- A VS Code-style project explorer with nested folders, file uploads, folder creation, deletion, and drag-to-canvas support.
- A Markdown editor/preview and a CodeMirror text editor with lazy-loaded syntax support for JavaScript/Node, Python, Rust, and many other languages.
- Project files stored on the server in the Docker data volume and shared by authenticated workspace users.
- Local username/password accounts with a first-admin bootstrap flow.
- HttpOnly, SameSite session cookies, password hashing, login rate limits, and
  session expiry/revocation for both HTTP requests and live collaboration sockets.
- Shareable board URLs, board reopening, and a lightweight new-board action.
- A compile-time plugin registry for custom tools, shapes, bindings, assets,
  UI components, and editor lifecycle hooks.
- A single Node.js 26 service; no Redis, PostgreSQL, or external object store.

This is the canvas/workspace foundation, not a complete copy of every hosted
tldraw.com service. It does not include organization management, board search,
per-board permissions, version history, or an account-management UI. All
authenticated accounts currently share one workspace: each signed-in user can
see and edit all boards. Board URLs are not a separate access-control layer.

## Run with Docker

1. Copy the environment template:

   ```sh
   cp .env.example .env
   ```

2. Generate a unique first-admin setup token:

   ```sh
   openssl rand -hex 32
   ```

   Put the output in `SETUP_TOKEN` in `.env`. Do not commit `.env` or share
   this token. Compose refuses to start when the value is missing.

3. Add your eligible production tldraw license key to `.env`:

   ```dotenv
   TLDRAW_LICENSE_KEY=your-license-key
   HOST_PORT=3000
   ALLOW_SIGNUP=false
   COOKIE_SECURE=true
   ```

4. Build and start:

   ```sh
   docker compose -f compose.yaml -f compose.build.yaml up --build -d
   ```

5. Open [http://localhost:3000](http://localhost:3000). On first launch, enter
   the setup token and create the initial admin username/password. The setup
   token is checked only during first-admin creation.

For a local source build, Compose builds the small production image:

```sh
docker compose up --build -d
```

To run the prebuilt image published by GitHub Actions instead:

```sh
docker compose pull
docker compose up -d --no-build
```

The published image is multi-architecture (`linux/amd64` and `linux/arm64`).
Set `IMAGE_TAG=vX.Y.Z` in `.env` to pin a release rather than tracking
`latest`. If the GHCR package is private, authenticate with a GitHub token
that has `read:packages` before pulling.

Open the home page to see the workspace. The **Explorer** stays on the left;
select a file to edit it, or select a board in the main area to open its tldraw
canvas. Use **New board** to add another board to the same project. Each board
gets a shareable URL; use **Copy board link** inside the editor to share it with
another signed-in workspace user. Boards and project files remain available
after everyone disconnects and after the container restarts.

Drop files into the Explorer to upload them. Drag a file from the Explorer onto
a board to place supported media on the canvas or insert its text as a tldraw
text item. Markdown files have Edit and Preview modes; other text files use
CodeMirror's language registry for syntax highlighting.

Account registration is disabled by default. Setting `ALLOW_SIGNUP=true`
allows anyone who can reach the app to create an account; turn it off again
when you have the accounts you need. There is no invite-only registration or
admin user-management screen yet.

`COOKIE_SECURE=true` is the production default and expects HTTPS at the
browser-facing URL. For temporary testing on a trusted private LAN over plain
HTTP only, set `COOKIE_SECURE=false`; do not expose that configuration to the
public internet.

When running behind a reverse proxy, set `TRUST_PROXY` to the proxy's exact
source IP/CIDR (or a comma-separated list). For a reverse proxy on the same
host, `TRUST_PROXY=loopback` is a common setup. Leave it blank for direct
connections. Do not set it to `true` or trust networks that can also reach the
app directly: Fastify uses the trusted forwarding chain to determine client IPs
for rate limiting and the effective host/protocol.

### Persistent data

Compose creates a named Docker volume called `tldr-board-data` and mounts it
at `/data`:

- `/data/rooms/` — SQLite database files for boards.
- `/data/assets/` — uploaded images and other board assets.
- `/data/projects/default/files/` — shared project files and folders.

Back up the `tldr-board-data` volume to back up your boards and uploads.
A normal `docker compose down` keeps this volume. Do not run
`docker compose down -v` or delete the volume unless you intend to delete all
stored boards and uploaded files.

## CI and deployment

GitHub Actions runs the test suite, type-checks the app, builds the frontend
and server, and verifies that the Docker image builds on pushes and pull
requests to `main`.

The container release workflow publishes
`ghcr.io/2kfi/tango-lima-delta-romeo` on pushes to `main` and version tags
(`v*`). It publishes `latest` for `main`, the version tag for `v*` releases, and
an immutable short-SHA tag. The image contains only the Node.js runtime, server dependencies, and
compiled application; build tools and browser-only packages are pruned from
the final stage.

### Optional automatic server deployment

The release workflow can also deploy to a server over SSH after publishing
the image. This is opt-in. First prepare the server:

- Install Docker Engine and the Docker Compose plugin.
- Create the deployment directory (default: `/opt/tldr-board`).
- Put the production `.env` file in that directory. Keep its `SETUP_TOKEN`,
  license key, and other values private. The deploy workflow does not overwrite
  this file or the persistent Docker volume.
- Ensure the server can reach GHCR.

Then configure these GitHub repository variables:

| Variable | Value |
| --- | --- |
| `DEPLOY_ENABLED` | `true` |
| `DEPLOY_HOST` | Server hostname or IP |
| `DEPLOY_USER` | SSH user |
| `DEPLOY_PORT` | SSH port; defaults to `22` |
| `DEPLOY_PATH` | Compose directory; defaults to `/opt/tldr-board` |
| `GHCR_USERNAME` | GitHub username used for registry login |

And these repository secrets:

| Secret | Purpose |
| --- | --- |
| `DEPLOY_SSH_KEY` | Private key for the deploy SSH user |
| `DEPLOY_KNOWN_HOSTS` | Pre-verified SSH host-key entry for the server |
| `GHCR_READ_TOKEN` | GitHub token with `read:packages` for pulling the image |

The SSH public key must be in the server user's `authorized_keys`. Add the
server's verified host key to `DEPLOY_KNOWN_HOSTS`; do not disable host-key
checking. Use a dedicated registry token with read-only package access. After
the first deployment, every successful push to `main` publishes the new image
and runs `docker compose pull` followed by `docker compose up -d --no-build`.
The existing `tldr-board-data` volume remains untouched.

Leave `DEPLOY_ENABLED` unset to publish images without connecting to a server.
For a manual update on the server, run `docker compose pull` and
`docker compose up -d --no-build` from the deployment directory.

## Local development

Requires Node.js 26 and npm.

```sh
npm install
npm run dev
```

Vite serves the frontend on port 5173 and proxies API, WebSocket, and asset
requests to the Node server on port 3000.

To make a production build locally:

```sh
npm run build
npm start
```

## Plugins

See [src/plugins/README.md](src/plugins/README.md). Plugins are TypeScript/React
modules bundled into the application. Add a plugin to
`src/plugins/index.ts`, then rebuild the image. Arbitrary JavaScript uploads
and runtime code execution are intentionally not supported.

## Authentication and security notes

- Passwords are hashed with Node.js scrypt and a per-user random salt.
- Session cookies are HttpOnly, SameSite=Strict, host-only, and Secure by
  default in production. Sessions expire after seven days.
- Login, registration, and initial setup have per-IP rate limits.
- State-changing browser requests and WebSocket handshakes require a matching
  same-origin Origin header.
- Signing out revokes that session and closes its active collaboration sockets.
- The first account is the admin account. Later accounts are members; role-based
  administration features are not implemented yet.
- All authenticated users currently have access to all boards. There are no
  board-level ACLs or private-user workspaces.
- Public self-registration is off by default. Enabling it allows anyone who can
  reach the service to create an account.

The app sets common security response headers, but its general Content Security
Policy is not enabled because tldraw and future plugins need a deployment-
specific policy. The tldraw asset upload endpoint allows files up to 25 MB. Project file uploads
are limited to 10 MB each, and the in-browser text editor opens files up to 2 MB.
All signed-in users currently share the same project files. Add per-user quotas,
board-level authorization, and a tailored CSP before treating this as an
internet-facing multi-user service. Put it behind HTTPS and keep the setup
secret private.

## tldraw SDK licensing

The tldraw SDK is distributed under the separate tldraw license; this
repository's code does not relicense it. The SDK requires a valid production
license key. The key is supplied at runtime through `TLDRAW_LICENSE_KEY` and
is exposed to the browser, as intended by tldraw's license-key design.

See the official [tldraw license information](https://tldraw.dev/community/license)
and [license-key documentation](https://tldraw.dev/sdk-features/license).
License keys are restricted to the hostnames encoded in the key, so request a key
that matches the hostname you will use to open this self-hosted instance. Keep
the SDK's required attribution/watermark visible unless your license explicitly
permits removing it.

## Built with

- [tldraw](https://tldraw.dev/)
- [React](https://react.dev/)
- [CodeMirror 6](https://codemirror.net/)
- [react-markdown](https://github.com/remarkjs/react-markdown)
- [Vite](https://vite.dev/)
- [Fastify](https://fastify.dev/)
- [Node.js](https://nodejs.org/)
