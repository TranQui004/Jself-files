# Docker & Node.js 22 Self-Hosting

Self-host Jself-files in a single Node.js 22 container using built-in node:sqlite and Local Disk or S3-compatible storage.

Source: https://github.com/TranQui004/Jself-files/blob/main/docker-compose.yml

## 1. Quickstart with Docker Compose

*Start container*

```bash
cp .env.docker.example .env
# Edit .env and set a strong OWNER_PASSCODE (e.g. openssl rand -hex 24)

docker compose up -d --build
node scripts/verify-deploy.mjs http://localhost:8787
```

Data is persisted inside the jself_data Docker volume (/data/jself-files.sqlite and /data/blobs/). Sequential SQL migrations run automatically on startup and garbage collection runs every hour.

## 2. Optional S3-Compatible Storage

Switch from local disk to Backblaze B2, MinIO, or Garage by setting these variables in .env before starting Docker Compose:

*.env (S3 mode)*

```env
STORAGE_BACKEND=s3
S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
S3_BUCKET=my-jself-bucket
S3_REGION=us-west-004
S3_ACCESS_KEY_ID=<your-key-id>
S3_SECRET_ACCESS_KEY=<your-secret-key>
```

## 3. Reverse Proxy (Nginx / Caddy)

Because default MAX_FILE_SIZE_BYTES is 100 MiB (104857600 bytes), configure your reverse proxy to allow at least 110 MB request bodies.

*Caddyfile*

```caddyfile
files.example.com {
  request_body {
    max_size 110MB
  }
  reverse_proxy 127.0.0.1:8787
}
```

## 4. Upgrades, Backup & Restore

Existing blobs live in /data/blobs/ as immutable SHA-256-addressed files and are never rewritten on upgrades. Whenever pending SQL migrations are detected on an existing database, startup automatically creates a WAL-safe VACUUM INTO snapshot in /data/backups/jself-files.pre-*.sqlite (keeping the 5 most recent) before running each migration inside a BEGIN ... COMMIT transaction. If a migration fails, it rolls back and exits before the HTTP server or hourly GC loop starts.

*On-demand hot SQLite backup (WAL-safe)*

```bash
docker compose exec jself-files node -e \
  "const { DatabaseSync } = require('node:sqlite'); const fs = require('node:fs'); fs.mkdirSync('/data/backups',{recursive:true}); const db = new DatabaseSync('/data/jself-files.sqlite'); db.exec(\"VACUUM INTO '/data/backups/manual.sqlite'\"); db.close();"
```

Back up /data/blobs/ alongside the snapshot using rsync or restic. To restore, stop the container, replace /data/jself-files.sqlite and /data/blobs/, and start the container again.

> **Zero-Knowledge E2EE (#k=) keys:** In e2ee_random mode, decryption keys remain exclusively in the URL #k= fragment and never reach the server. Server backups preserve ciphertext, so keep your share links safe.
