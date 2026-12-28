# Deployment

This guide covers running the published image on a server, putting it behind
HTTPS, and enabling the optional GitHub Actions SSH deployment.

## Production checklist

Before exposing an instance to the internet:

- Use a valid tldraw production license key for the public hostname.
- Keep `COOKIE_SECURE=true`.
- Keep `ALLOW_SIGNUP=false` unless open registration is intentional.
- Use a strong, private `SETUP_TOKEN` until the first administrator is created.
- Put the app behind HTTPS.
- Restrict access at the network or reverse-proxy layer; board-level ACLs are
  not implemented yet.
- Back up the complete `tldr-board-data` volume.

## Run the published image

The production Compose file pulls:

`ghcr.io/2kfi/tango-lima-delta-romeo`

The release workflow publishes `linux/amd64` and `linux/arm64` images. On the
server, copy `compose.yaml` and prepare a private `.env` file. At minimum set
the license key, setup token, and HTTPS cookie configuration.

```bash
docker compose pull
docker compose up -d
```

For reproducible deployments, set `IMAGE_TAG` to a version tag rather than
`latest`. The `latest` tag tracks successful pushes to `main`.

If the GHCR package is private, authenticate with a token that has
`read:packages` and access to the package:

```bash
docker login ghcr.io
```

## Reverse proxy and HTTPS

TLDR Board does not terminate TLS itself. Use a reverse proxy or ingress
controller to serve the public hostname over HTTPS and proxy traffic to the
container's port 3000. The proxy must support WebSocket upgrades for live
collaboration.

Set:

```dotenv
COOKIE_SECURE=true
TRUST_PROXY=loopback
```

Use `TRUST_PROXY=loopback` only when the proxy connection really comes from
the same host. Otherwise set it to the exact source IP or CIDR used by your
proxy. Do not trust arbitrary clients or broad address ranges.

The Compose file publishes the app on the configured host port (3000 by
default). Restrict direct access to that port if the reverse proxy is intended
to be the only public entry point.

## Automatic deployment from GitHub Actions

The `Container CD` workflow publishes an image on pushes to `main` and tags
matching `v*`. It also supports manual workflow dispatch. A second job can
deploy a push to `main` over SSH, but it stays disabled until explicitly
configured.

### Prepare the server

1. Install Docker Engine and the Docker Compose v2 plugin.
2. Create a dedicated deployment user with permission to run Docker.
3. Ensure that user can connect over SSH using a dedicated public key.
4. Ensure the server can reach GHCR.
5. Create the deployment directory (default: `/opt/tldr-board`).
6. Put the production `.env` file in that directory. The workflow does not
   overwrite it.

The remote `.env` must contain at least `SETUP_TOKEN`. It should also
contain the correct `TLDRAW_LICENSE_KEY`, `COOKIE_SECURE=true`,
`HOST_PORT`, `IMAGE_TAG`, and any required `TRUST_PROXY` setting.

### Configure GitHub repository variables

In **Settings → Secrets and variables → Actions → Variables**, add:

| Variable | Required value |
| --- | --- |
| `DEPLOY_ENABLED` | `true` |
| `DEPLOY_HOST` | Server hostname or IP address |
| `DEPLOY_USER` | SSH deployment username |
| `DEPLOY_PORT` | SSH port; defaults to `22` |
| `DEPLOY_PATH` | Compose directory; defaults to `/opt/tldr-board` |
| `GHCR_USERNAME` | GitHub username used for registry login |

### Configure GitHub repository secrets

In **Settings → Secrets and variables → Actions → Secrets**, add:

| Secret | Purpose |
| --- | --- |
| `DEPLOY_SSH_KEY` | Private SSH key for the deployment user. |
| `DEPLOY_KNOWN_HOSTS` | Pre-verified SSH host-key entry for the server. |
| `GHCR_READ_TOKEN` | Token with `read:packages` access to the GHCR image. |

Install the matching public key in the deployment user's
`~/.ssh/authorized_keys`. Obtain the server's host-key fingerprint through a
trusted channel before adding its `known_hosts` entry. The workflow keeps SSH
host-key checking enabled.

### What the workflow does

After a successful push to `main`, it:

1. Builds and pushes the multi-architecture image to GHCR.
2. Connects to the configured host over SSH.
3. Copies the repository's production `compose.yaml` into the deployment
   directory.
4. Logs into GHCR on the server.
5. Runs `docker compose pull` and `docker compose up -d --no-build`.

The remote `.env` and named `tldr-board-data` volume are left in place. The
deploy job does not run `docker compose down -v`.

Version-tag pushes publish images but do not trigger the SSH deploy job; that
job only runs for pushes to `main`. Leave `DEPLOY_ENABLED` unset or false to
publish images without deploying anywhere.

## Manual deployment

Without the SSH workflow, update the server yourself:

```bash
cd /opt/tldr-board
docker compose pull
docker compose up -d --no-build
```

Check status and logs:

```bash
docker compose ps
docker compose logs -f app
```
