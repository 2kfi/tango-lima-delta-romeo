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
- A Saved Boards home screen that discovers boards from persistent SQLite files.
- Shareable board URLs, board reopening, and a lightweight new-board action.
- A compile-time plugin registry for custom tools, shapes, bindings, assets,
  UI components, and editor lifecycle hooks.
- A single Node.js 26 service; no Redis, PostgreSQL, or external object store.

This is the canvas/workspace foundation, not a complete copy of every hosted
tldraw.com service. It does not include accounts, organization management,
board search, per-user permissions, version history, or an admin UI.
Rooms are currently accessible to anyone who has the board URL.

## Run with Docker

1. Copy the environment template:

   ```sh
   cp .env.example .env
   ```

2. Add an eligible production tldraw license key to `.env`:

   ```dotenv
   TLDRAW_LICENSE_KEY=your-license-key
   HOST_PORT=3000
   ```

3. Build and start:

   ```sh
   docker compose up --build -d
   ```

4. Open [http://localhost:3000](http://localhost:3000).

Open the home page to see your **Saved boards**. Select a board to reopen it,
or use **New board** to create a separate room. Each board gets a shareable URL;
use **Copy board link** inside the editor to invite others. The board remains in
the Saved boards list after everyone disconnects and after the container restarts.

### Persistent data

Compose creates a named Docker volume called `tldr-board-data` and mounts it
at `/data`:

- `/data/rooms/` — SQLite database files for boards.
- `/data/assets/` — uploaded images and other board assets.

Back up the `tldr-board-data` volume to back up your boards and uploads.
A normal `docker compose down` keeps this volume. Do not run
`docker compose down -v` or delete the volume unless you intend to delete all
stored boards and uploaded files.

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

## Security notes

There is no built-in user authentication or room-level authorization yet.
Anyone who has a board URL can read and edit that board. Keep the service on a
trusted network, or place it behind your own VPN/reverse proxy authentication
before exposing it to the public internet.

The upload endpoint allows files up to 25 MB. Consider adding authentication,
rate limits, quotas, and stricter access controls before using this with
untrusted users.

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
- [Vite](https://vite.dev/)
- [Fastify](https://fastify.dev/)
- [Node.js](https://nodejs.org/)
