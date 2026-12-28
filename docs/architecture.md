# Architecture

TLDR Board is intentionally a small, single-service deployment. The browser
does the editor work; a Node.js service provides identity, collaboration,
persistence, uploads, and the production frontend.

## System view

```mermaid
flowchart TB
    Browser["Browser<br/>React + tldraw workspace"]
    Vite["Vite dev server<br/>(development only)"]
    Server["Node.js 26 + Fastify"]
    Auth["auth.sqlite<br/>users + sessions"]
    Sync["tldraw sync-core<br/>WebSocket rooms"]
    Rooms["rooms/*.sqlite<br/>one database per board"]
    Files["assets/ + projects/<br/>uploads + shared files"]

    Browser -->|"HTTP / WebSocket"| Server
    Browser -.->|"development proxy"| Vite
    Vite -.-> Server
    Server --> Auth
    Server --> Sync
    Sync --> Rooms
    Server --> Files
```

In production, Fastify serves the compiled browser app from `dist/`. Vite is
used for local development and builds the client bundle.

## Main pieces

### Browser workspace

- React and the tldraw editor provide the interactive canvas.
- `@tldraw/sync` connects the browser to a shared room over WebSockets.
- CodeMirror handles text editing; Markdown files can be previewed.
- The file explorer and board overview are part of the same workspace.
- Canvas background preference is saved in the current browser's localStorage.

### Node.js service

The Fastify server handles:

- Initial setup, login, registration, and logout.
- Session-cookie validation for HTTP routes and WebSocket connections.
- Per-IP rate limits on authentication endpoints.
- Board discovery and WebSocket collaboration.
- Project file routes and asset uploads.
- Static serving of the compiled frontend.

### SQLite and filesystem

The server uses Node's built-in `node:sqlite` for account/session storage and
the tldraw sync-core SQLite storage adapter for board documents. Files and
uploaded assets are stored under `DATA_DIR`.

The default Docker deployment sets `DATA_DIR=/data` and mounts the named
`tldr-board-data` volume there. No separate Redis, PostgreSQL, or object
storage service is required.

## Request and persistence flow

1. A user signs in; the server creates a session and sets an HttpOnly cookie.
2. The browser uses the cookie for authenticated API requests.
3. When a board opens, the client connects to its room over WebSocket.
4. The sync layer persists the board document in that room's SQLite database.
5. Files uploaded through the Explorer or canvas asset flow are written to the
   persistent data directory.

## Plugin model

The plugin registry is compiled into the application. It can extend tldraw
tools, shapes, bindings, assets, overlays, components, and editor lifecycle
behavior. Plugins are trusted code changes, not scripts uploaded by users.
See [Plugin development](plugin-development.md).

## Deliberate trade-offs

The single-service model keeps deployment straightforward, but it is not a
multi-tenant permission system. All authenticated users currently share the
same boards and project files. There is no board-level ACL, private workspace,
version history, organization management, or external database cluster.
