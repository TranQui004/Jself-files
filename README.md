<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./public/logo.svg" />
    <img src="./public/logo.svg" alt="Jself-files" width="48" height="48" />
  </picture>
</p>

<p align="left">
  <a href="https://github.com/TranQui004/Jself-files/actions/workflows/ci.yml"><img src="https://github.com/TranQui004/Jself-files/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-000000?style=flat" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20R2%20%2B%20D1-000000?style=flat" alt="Cloudflare Workers" />
  <img src="https://img.shields.io/badge/Docker-Node.js%2022-000000?style=flat" alt="Docker Self-Host" />
</p>

# Jself-files

> **Project Website:** [tranqui004.github.io/Jself-files](https://tranqui004.github.io/Jself-files/) · **[Changelog](./CHANGELOG.md)**

Private-by-default, open-source personal temporary and permanent file hosting with **instant client-side SHA-256 deduplication**, **optional Zero-Knowledge E2EE**, **password-protected links**, and a **`tmpfiles.org`-compatible `curl`/ShareX API**.

Deploy for **$0/month on Cloudflare Workers + D1 + R2**, or self-host in **Docker** with Node.js 22 (`node:sqlite`) and Local Disk or S3-compatible storage (Backblaze B2, MinIO, Garage).

## Why Jself-files?

| Feature | `tmpfiles.org` | `onlyfiles` (defunct) | Gokapi | Send forks | **Jself-files** |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Max file size | 100 MB | ~100 MB | Custom | Custom | **100 MiB** (configurable) |
| Retention | 1h–48h | Relative "forever" | Custom / Forever | Temporary | **15m, 1h, 6h, 24h, 48h, 7d, 30d, Forever** |
| Deduplication | No | Yes | Server-side | No | **Client-side SHA-256 (0 B uploaded)** |
| Zero-Knowledge E2EE | No | No | Optional | Yes | **Yes (`#k=...` + Vault Convergent E2EE)** |
| Built-in web viewer | Basic download | Basic media | Download only | Download only | **Image zoom/pan · Office · PDF · MD · Code** |
| Reload link history | Lost | Lost | Admin login | Temporary | **Local browser history + Stealth toggle** |
| Hosting | Closed SaaS | Closed SaaS | VPS / Docker | VPS / Docker | **Cloudflare $0/mo OR Docker** |

---

## 1-Prompt AI Agent Setup

This repository ships with [`AGENTS.md`](./AGENTS.md), [`CLAUDE.md`](./CLAUDE.md), [`llms.txt`](./llms.txt), and the [`.agents/skills/setup-jself-files/SKILL.md`](./.agents/skills/setup-jself-files/SKILL.md) skill.

Fork or clone the repo, open it in **Antigravity, Claude Code, Cursor, Codex, or GitHub Copilot**, and paste:

```text
Follow .agents/skills/setup-jself-files/SKILL.md to set up, secure, configure billing alerts, and deploy Jself-files for me.
```

Your agent will walk through login verification (ensuring `cf` and `wrangler` use the same account), D1/R2 provisioning, remote migrations, building, deploying, interactive `OWNER_PASSCODE` setup, `$1` + `8 GB` R2 billing email alerts, and post-deploy security verification.

---

## Quickstart: Cloudflare Free Tier ($0/month)

```bash
pnpm install
cp wrangler.example.jsonc wrangler.local.jsonc

# 1. Sign in (both CLIs must use the SAME Cloudflare account)
cf auth login
npx wrangler login

# 2. Create D1 database & R2 bucket (region: apac | wnam | enam | weur | eeur | oc)
cf d1 create --name jself-files-db --primary-location-hint apac
cf r2 buckets create --name jself-files-bucket --location-hint apac
# Paste the returned D1 uuid into wrangler.local.jsonc -> d1_databases[0].database_id

# 3. Apply remote migrations (0001-0005)
cf d1 migrations apply <DATABASE_UUID> --dir ./migrations

# 4. Build, deploy & set owner passcode
pnpm run build
npx wrangler deploy -c wrangler.local.jsonc
npx wrangler secret put OWNER_PASSCODE -c wrangler.local.jsonc

# 5. Configure $1 spend alert, 8 GB R2 alert & 1-day multipart abort rule
node scripts/setup-cf-alerts.mjs --bucket jself-files-bucket

# 6. Verify live deployment & security headers
node scripts/verify-deploy.mjs https://<your-worker>.<subdomain>.workers.dev
```

---

## Quickstart: Docker Self-Host

```bash
cp .env.docker.example .env
# Edit .env and set a strong OWNER_PASSCODE (e.g. openssl rand -hex 24)
# Optionally switch STORAGE_BACKEND=s3 for Backblaze B2 / MinIO / Garage

docker compose up -d --build
node scripts/verify-deploy.mjs http://localhost:8787
```

Data is persisted in the `jself_data` Docker volume (`/data/jself-files.sqlite` + `/data/blobs/`). Database migrations run automatically on startup and garbage collection runs hourly.

---

## Upgrades, Backup & Restore

Existing file blobs are content-addressed (`blobs/<sha256>`) and immutable—version bumps never rewrite or touch existing files.

### Docker / Node.js 22
- **Automatic pre-migration snapshot:** Whenever pending migrations are detected on an existing database, startup runs a WAL-safe `VACUUM INTO` snapshot into `/data/backups/jself-files.pre-*.sqlite` (retaining the 5 most recent) before applying migrations inside per-file `BEGIN ... COMMIT` transactions. If a migration fails, it rolls back and exits before the HTTP server or hourly GC loop starts.
- **Hot backup (no downtime):**
  ```bash
  docker compose exec jself-files node -e \
    "const { DatabaseSync } = require('node:sqlite'); const fs = require('node:fs'); fs.mkdirSync('/data/backups',{recursive:true}); const db = new DatabaseSync('/data/jself-files.sqlite'); db.exec(\"VACUUM INTO '/data/backups/manual.sqlite'\"); db.close();"
  ```
  Back up `/data/blobs/` alongside the snapshot (blobs are immutable, so `rsync` or `restic` works cleanly). To restore, stop the container, replace `/data/jself-files.sqlite` and `/data/blobs/`, and start it again.
- **Zero-Knowledge E2EE caveat:** In `e2ee_random` mode, `#k=` decryption keys live only in the URL fragment and never touch the server. Backups preserve ciphertext, so users must keep their share links.

### Cloudflare Workers + D1 + R2
- Migrations are explicit: run `cf d1 migrations apply <DATABASE_UUID> --dir ./migrations` before `wrangler deploy`.
- Back up D1 with `cf d1 export` or D1 Time Travel; R2 blobs remain untouched during Worker deployments.

---

## Encryption Modes

| Mode | Deduplication | Server Visibility | Best For |
| :--- | :---: | :--- | :--- |
| **Standard** | Yes (0 B upload) | Plaintext on your own R2/disk | Direct media links, `curl`, ShareX |
| **Zero-Knowledge E2EE** | No | Ciphertext + encrypted filename/MIME | Sensitive sharing (`#k=` stays in URL fragment) |
| **Vault Convergent E2EE** | Yes (within vault) | Ciphertext + encrypted filename/MIME | Personal encrypted archive with dedup |

---

## CLI (`curl`) & ShareX API

Create a scoped API key in **API Keys** inside the web UI (API keys can upload, but receive `403` on all `/api/admin/*` endpoints).

```bash
curl -H "Authorization: Bearer jself_your_api_key" \
  -F "file=@screenshot.png" \
  -F "expire=86400" \
  https://your-instance.example/api/v1/upload
```

Optional multipart fields:
- `expire`: seconds (`60`–`31536000`), default `3600` (1h), or `0` / `forever` for permanent storage
- `max_downloads`: integer limit (`1` = burn-after-reading)
- `password`: link unlock password

Export a ready-to-import **ShareX `.sxcu`** profile directly from the **API Keys** tab.

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `APP_NAME` | `Jself-files` | Display name |
| `ACCESS_MODE` | `private` | `private` (passcode/API key required to upload) or `public` |
| `OWNER_PASSCODE` | *(secret)* | Required when `ACCESS_MODE=private` (fails closed with `503` if unset) |
| `MAX_FILE_SIZE_BYTES` | `104857600` | Max single file size (100 MiB) |
| `MAX_STORAGE_BYTES` | `9000000000` | Hard storage ceiling (9.0 GB, leaves 1 GB safety buffer on R2 Free Tier) |
| `UPLOAD_SIGNING_SECRET` | *(derived)* | Optional custom HMAC secret for session & stream tokens |
| `STORAGE_BACKEND` | `local` | Docker only: `local` or `s3` |

---

## Local Development & Tests

```bash
cp .dev.vars.example .dev.vars
pnpm run db:migrate:local
pnpm run dev        # Vite + local Cloudflare Workers/D1/R2
pnpm run typecheck  # Type-check client, worker & node adapter
pnpm test           # Vitest suite inside workerd
pnpm run build:all  # Build Cloudflare + Node.js server bundles
```

## Security

See [SECURITY.md](./SECURITY.md) for the threat model, cryptographic design, hardening controls, and vulnerability reporting instructions.

## License

[MIT](./LICENSE)
