# Configuration

The Docker deployment reads settings from `~/TLDR/.env` (or the directory
where you keep `compose.yaml`). Keep this file private and out of Git.

## Environment variables

| Variable | Default | What it controls |
| --- | --- | --- |
| `TLDRAW_LICENSE_KEY` | Empty | Your tldraw production license key. Request one for the hostname users will open. The app sends it to the browser through its authenticated config endpoint. |
| `SETUP_TOKEN` | Required | Secret used to create the first administrator. Must be at least 32 characters; the installer generates 64 hexadecimal characters. After the first administrator exists, it is no longer used for account creation. |
| `ALLOW_SIGNUP` | `false` | Enables public self-registration. Anyone who can reach the app can register when this is `true`. |
| `COOKIE_SECURE` | `true` in production | Sets the session cookie's Secure attribute. Keep `true` when users access the app over HTTPS. Use `false` only for trusted private HTTP testing. |
| `HOST_PORT` | `3000` | Host port mapped to the app's internal port 3000. |
| `IMAGE_TAG` | `latest` | GHCR image tag to run. Use a version tag to pin a release instead of following `latest`. |
| `TRUST_PROXY` | Empty | Exact reverse-proxy source IP/CIDR list, comma-separated. For a same-host proxy, `loopback` is commonly suitable. Leave blank when connecting directly. |

Compose also sets `NODE_ENV=production`, `HOST=0.0.0.0`,
`PORT=3000`, and `DATA_DIR=/data` inside the container.

## Example

```dotenv
TLDRAW_LICENSE_KEY=your-license-key
SETUP_TOKEN=replace-with-a-long-random-secret
ALLOW_SIGNUP=false
COOKIE_SECURE=true
HOST_PORT=3000
IMAGE_TAG=latest
TRUST_PROXY=loopback
```

Generate a setup token with:

```bash
openssl rand -hex 32
```

The installer creates a private `.env` for you and generates the setup token
automatically. If you edit the file manually, make sure `SETUP_TOKEN` is
at least 32 characters long.

## Keyless development mode

tldraw's SDK treats **any non-HTTPS browser origin as development**, so a
keyless development session works from a private LAN URL such as
`http://10.1.1.180:3000`, as well as `http://localhost:3000`. HTTPS on a
loopback hostname is also treated as development.

This is useful for local and team testing. It does not make an HTTP deployment
a secure production deployment: use HTTPS for public access, and configure a
valid tldraw trial, hobby, or commercial key for HTTPS on a non-loopback
hostname. The app follows tldraw's documented environment detection rather
than offering a separate license bypass.

See the official [tldraw license terms](https://tldraw.dev/community/license)
and [license-key documentation](https://tldraw.dev/sdk-features/license-key).

## License key and hostname

The tldraw key must match the hostname used in the browser. A key for
`boards.example.com` will not automatically cover `localhost` or a different
domain. The key is delivered to the frontend because the SDK uses it client
side; it is not a server password. Do not remove tldraw attribution unless
your license explicitly permits it.

See the official [tldraw licensing guide](https://tldraw.dev/community/license)
and [license-key documentation](https://tldraw.dev/sdk-features/license).

## Security and access

### First administrator

The setup token is only for first-run admin creation. Keep it private until
setup is complete. Do not put it in screenshots, public issue reports, or
committed environment files.

### Registration

Registration is off by default. Setting `ALLOW_SIGNUP=true` allows any person
who can reach the service to create an account. There is currently no invite
system or admin user-management UI.

### Shared workspace permissions

All authenticated accounts currently share access to all boards and all
project files. The app does not currently provide board-level ACLs, private
workspaces, or per-user file permissions. A board URL is not an access-control
boundary.

### Cookies and HTTPS

Keep `COOKIE_SECURE=true` for HTTPS deployments. If it is enabled, opening the
app directly over plain HTTP will not work correctly for session cookies.
Setting it to `false` is only appropriate for trusted private-network testing;
do not use it to expose a public instance.

### Reverse proxies

When Fastify is behind a reverse proxy, configure `TRUST_PROXY` with the exact
source address or CIDR of the proxy. For a reverse proxy on the same host,
`TRUST_PROXY=loopback` is commonly suitable. Do not set it to `true`, `*`,
or a broad network that untrusted clients can use to reach the app directly.
Fastify uses trusted forwarding information when determining client IP,
protocol, and host.

Put public deployments behind HTTPS and restrict access at the network or
reverse-proxy layer until proper board-level permissions are implemented.

## Upload and editor limits

- tldraw asset uploads: up to 25 MB per upload.
- Project file uploads: up to 10 MB per file.
- In-browser text editor: files up to 2 MB.
- Project files are shared across all authenticated users.
