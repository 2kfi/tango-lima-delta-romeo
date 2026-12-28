# Data and backups

The Docker deployment keeps persistent application data in a named volume:

`tldr-board-data`

Compose mounts this volume at `/data` inside the container. Replacing the
container or pulling a newer image does not remove the volume.

## What is stored

| Location inside the volume | Contents |
| --- | --- |
| `/data/auth.sqlite` | User accounts and session records. |
| `/data/rooms/` | One SQLite database per board room. SQLite may also create temporary WAL/SHM files. |
| `/data/assets/` | Uploaded tldraw assets. |
| `/data/projects/default/files/` | Shared project files and folders from the Explorer. |

A complete backup means backing up the **whole volume**, not just the room
databases. That includes account data, uploaded assets, and project files.

## Back up the volume

For a consistent SQLite backup, stop the service first:

```bash
cd ~/TLDR
docker compose stop
mkdir -p backups
BACKUP="tldr-board-data-$(date +%F-%H%M%S).tar.gz"

if docker run --rm \
  -v tldr-board-data:/data:ro \
  -v "$PWD/backups:/backups" \
  alpine:latest \
  tar -czf "/backups/$BACKUP" -C /data .
then
  docker compose start
else
  docker compose start
  echo "Backup failed; the app has been started again." >&2
  exit 1
fi
```

The archive is written to `~/TLDR/backups/`. Check that it exists and is
readable:

```bash
tar -tzf "backups/$BACKUP" | head
```

Copy backups off the server as well. A backup stored only on the same disk as
the Docker volume does not protect against disk loss.

## Restore a backup

> **Destructive:** restoring replaces the current contents of the
> `tldr-board-data` volume. Make a separate backup of the current volume
> before proceeding.

Stop and remove the container (the named volume is retained):

```bash
cd ~/TLDR
docker compose down
```

Place the archive in `~/TLDR/backups/`, then replace the volume contents:

```bash
docker run --rm \
  -v tldr-board-data:/data \
  -v "$PWD/backups:/backups:ro" \
  alpine:latest \
  sh -c 'find /data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} + && tar -xzf "/backups/your-backup-file.tar.gz" -C /data'
```

Replace `your-backup-file.tar.gz` with the archive you want to restore. Start
the app again:

```bash
docker compose up -d
```

## What keeps data safe—and what deletes it

| Command | Effect on the named data volume |
| --- | --- |
| `docker compose pull` | Does not change it. |
| `docker compose up -d` | Recreates/starts the service and keeps it. |
| `docker compose down` | Removes the container and network; keeps the volume. |
| `docker compose down -v` | **Deletes the volume and all stored data.** |

Do not use `down -v` unless you intentionally want to erase accounts, boards,
assets, and project files.

## Storage growth

Uploaded media and project files consume disk space in the volume. Monitor the
host's free disk space and keep a backup policy that matches the value of your
workspace. The application does not currently provide per-user quotas or
automated backup scheduling.
