---
name: setup-jself-files
description: End-to-end A-Z setup, security hardening, billing-alert configuration, and deployment guide for Jself-files on Cloudflare Workers + D1 + R2 ($0/month free tier) or Docker self-hosting. Use when a user clones or forks this repository and asks to set up, configure, or deploy it.
---

# Setup Jself-files (A–Z)

Guide the user from a fresh clone/fork to a working, hardened deployment with minimal friction. Never ask the user to paste secrets, passcodes, or API keys into chat.

## Step 1: Choose Deployment Target

Ask the user which target they want if not already stated:
1. **Cloudflare Free Tier ($0/month)** — Workers + Static Assets + D1 + R2 + Cron GC. Requires a Cloudflare account with R2 enabled (credit card required by Cloudflare to activate R2, protected by our 9.0 GB hard Quota Guard + email alerts).
2. **Docker Self-Host** — Node.js 22 + built-in `node:sqlite` + Local Disk or S3-compatible storage (e.g., Backblaze B2 10 GB free with no credit card).

## Step 2: Local Install & Verification

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. If `.dev.vars` does not exist, copy `.dev.vars.example` to `.dev.vars` for local development.
3. If `wrangler.local.jsonc` does not exist, copy `wrangler.example.jsonc` to `wrangler.local.jsonc` (gitignored). Leave `wrangler.jsonc` with its placeholder `database_id`.
4. Run local migrations and verify tests pass:
   ```bash
   pnpm run db:migrate:local
   pnpm run typecheck
   pnpm test
   ```

## Step 3A: Cloudflare Free Tier Deployment

1. **Verify CLI logins match the SAME account!**
   - Run `cf auth whoami` and `npx wrangler whoami`.
   - If either is unauthenticated, ask the user to run `cf auth login` and/or `npx wrangler login` in their terminal.
   - **CRITICAL:** `cf` and `wrangler` keep separate OAuth tokens. Confirm both print the **exact same Account ID** before creating resources or deploying. If they differ, have the user run `npx wrangler logout && npx wrangler login` to switch.
2. **Confirm R2 is enabled** on the target Cloudflare account (and ask which region hint they prefer: `apac`, `wnam`, `enam`, `weur`, `eeur`, or `oc`).
3. **Provision D1 database & R2 bucket** via `cf`:
   ```bash
   cf d1 create --name jself-files-db --primary-location-hint <region>
   cf r2 buckets create --name jself-files-bucket --location-hint <region>
   ```
   Copy the returned D1 `uuid` into `wrangler.local.jsonc` under `d1_databases[0].database_id`.
4. **Apply remote D1 migrations** (`0001`–`0005`):
   ```bash
   cf d1 migrations apply <DATABASE_UUID> --dir ./migrations
   ```
5. **Verify & build**:
   ```bash
   pnpm run cf-typegen
   pnpm run typecheck
   pnpm test
   pnpm run build
   ```
6. **Deploy Worker + Static Assets + Cron GC**:
   ```bash
   npx wrangler deploy -c wrangler.local.jsonc
   ```
   Record the live `https://<worker>.<subdomain>.workers.dev` URL.
7. **Set `OWNER_PASSCODE` interactively** (instruct the user to run this themselves in their terminal — never collect secrets in chat):
   ```bash
   npx wrangler secret put OWNER_PASSCODE -c wrangler.local.jsonc
   ```
   Note: `ACCESS_MODE="private"` fails closed (`503`) until `OWNER_PASSCODE` is set.
8. **Configure billing & R2 usage alerts + 1-day multipart abort rule**:
   ```bash
   node scripts/setup-cf-alerts.mjs --bucket jself-files-bucket --spend-limit 1 --r2-gb-limit 8
   ```
   This script avoids PowerShell JSON quoting bugs and is idempotent.
9. **Run post-deploy smoke test**:
   ```bash
   node scripts/verify-deploy.mjs https://<worker>.<subdomain>.workers.dev
   ```
   Confirm all checks pass (security headers, health, auth configured, and `/.env` / `/.git/config` / `/.dev.vars` returning `404`).

## Step 3B: Docker Self-Host Deployment

1. Copy `.env.docker.example` to `.env`.
2. Instruct the user to set a strong random `OWNER_PASSCODE` in `.env` (e.g., `openssl rand -hex 24`).
3. Leave `STORAGE_BACKEND=local` for disk storage inside the Docker volume, or set `STORAGE_BACKEND=s3` plus `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` for Backblaze B2 / MinIO / Garage.
4. Start the container:
   ```bash
   docker compose up -d --build
   ```
5. Run the smoke test:
   ```bash
   node scripts/verify-deploy.mjs http://localhost:8787
   ```

## Step 4: Final Check

Report to the user:
- Live URL (or `http://localhost:8787` for Docker)
- How to unlock the UI and create a scoped API key under **API Keys** for `curl` / ShareX
- Summary of quota guard (`9.0 GB` hard ceiling), billing alerts, and cron GC (`0 * * * *`)
- Remind them to keep `wrangler.jsonc`'s personal `database_id` out of public forks if publishing changes back to GitHub.
