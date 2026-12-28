# Troubleshooting

A few checks cover most first-run and deployment problems.

## The installer says Docker is unavailable

Run:

```bash
docker info
docker compose version
```

Start the Docker daemon if it is stopped. Make sure your current user is
allowed to use Docker. On Linux, do not solve a Docker socket permission issue
by making the socket world-writable.

The installer must run in an interactive terminal because it prompts for
configuration and reads answers from `/dev/tty`.

## The image cannot be pulled

Check that the GHCR package
`ghcr.io/2kfi/tango-lima-delta-romeo` exists and that the requested tag has
been published. The release workflow publishes `latest` from `main` and
version tags from `v*` tags.

If the package is private, authenticate:

```bash
docker login ghcr.io
cd ~/TLDR
docker compose pull
```

The account or token needs permission to read the package.

## Try the canvas before configuring a license key

You can preview the canvas without a key from the same machine that runs the
browser by opening a loopback URL:

```text
http://localhost:3000
http://127.0.0.1:3000
```

The keyless preview is restricted to loopback hosts. Opening the app through a
LAN IP (such as `http://10.1.1.180:3000`) or a public hostname still requires
a valid tldraw license key for production use. This is a restriction from the
tldraw SDK license, not an app setting.

## The browser cannot sign in over HTTP

If `COOKIE_SECURE=true`, browsers only send the session cookie over HTTPS.
A common symptom is that setup or login returns `201`/`200`, but the next
requests to `/api/files`, `/api/boards`, or `/api/config` return `401`. The
browser rejected the Secure cookie because the app was opened over plain HTTP.

For direct access over a trusted private LAN (for example,
`http://10.1.1.180:3000`), change the setting and recreate the container:

```bash
cd ~/TLDR
sed -i 's/^COOKIE_SECURE=.*/COOKIE_SECURE=false/' .env
docker compose up -d --force-recreate
```

Then reload the page and sign in again. Keep `COOKIE_SECURE=true` when the
browser-facing URL uses HTTPS, including deployments behind a TLS-terminating
reverse proxy. Do not use insecure cookies on a public deployment.

## The setup screen says the token is missing or invalid

Check that `SETUP_TOKEN` is present in the same `.env` file used by Compose
and is at least 32 characters. The installer prints the generated token after
starting the service. If setup has already completed, the token is no longer
used.

Inspect the configured value locally:

```bash
grep '^SETUP_TOKEN=' ~/TLDR/.env
```

Do not paste this value into a public issue or chat.

## Port 3000 is already in use

Change `HOST_PORT` in `.env` to an unused port, such as `3001`, then run:

```bash
cd ~/TLDR
docker compose up -d
```

Open the new port in your browser. The container still listens internally on
port 3000.

## The tldraw editor reports a license issue

Check that `TLDRAW_LICENSE_KEY` is set in the server's `.env`, and that the
key is valid for the hostname shown in the browser. Restart the service after
changing the environment:

```bash
cd ~/TLDR
docker compose up -d
```

See the [official licensing guide](https://tldraw.dev/community/license).

## The app is unhealthy or keeps restarting

Start with:

```bash
cd ~/TLDR
docker compose ps
docker compose logs --tail=200 app
```

Check that `SETUP_TOKEN` is configured, the host port is available, and the
Docker volume can be mounted. The health endpoint is
`http://localhost:3000/healthz` when using the default port.

## A reverse proxy reports incorrect client IPs or HTTPS behavior

Set `TRUST_PROXY` to the exact source address or CIDR of the reverse proxy.
For a proxy on the same host, `loopback` is commonly suitable. Do not trust
arbitrary forwarding headers from public clients. Keep `COOKIE_SECURE=true`
when the public browser connection uses HTTPS.

## A board or uploaded file seems to be missing

Confirm that the same named volume is attached:

```bash
docker volume inspect tldr-board-data
```

A regular `docker compose down` does not remove the named volume, but
`docker compose down -v` does. Restore from a backup only after identifying
the correct volume and making a backup of its current contents.

See [Data and backups](data-and-backups.md).
