# AGENTS.md — Jself-files

Guidance for AI coding agents working in this repository (Antigravity, Claude Code, Cursor, Codex, GitHub Copilot, etc.).

## Overview

**Jself-files** is a private-by-default, open-source personal temporary and permanent file-hosting platform built with **TypeScript + Hono + React + Tailwind v4**.

It runs from a single codebase on **two deployment targets**:
1. **Cloudflare Workers + Static Assets + D1 + R2** (primary, $0/month Free Tier with 9.0 GB hard Quota Guard).
2. **Docker / Node.js 22** (`node:sqlite` + Local Disk or S3-compatible storage such as Backblaze B2 / MinIO).

If the user asks you to set up, configure, secure, or deploy Jself-files, read and follow **`.agents/skills/setup-jself-files/SKILL.md`**.

## Architecture

- `src/shared/` — Shared DTOs, TTL presets (`15m`, `1h`, `6h`, `24h`, `48h`, `7d`, `30d`, `Forever`), and Web Crypto E2EE primitives (`src/shared/e2ee.ts`).
- `src/worker/` — Hono API, auth, rate limiter, download/Range handler, XSS headers, and Cron GC (`src/worker/services/gc.ts`).
- `src/node/` — Node.js 22 adapters (`d1-sqlite.ts`, `storage-local.ts`, `storage-s3.ts`, `server.ts`) for Docker self-hosting.
- `src/client/` — React SPA + Web Worker (`src/client/workers/crypto.worker.ts`) for streaming SHA-256 and chunked AES-256-GCM encryption/decryption.
- `migrations/` — Sequential D1/SQLite migrations (`0001`–`0005`).
- `CHANGELOG.md` — Canonical non-UI release history (mirrored in `website/src/data/changelog.ts`).
- `public/_headers` — Security headers & CSP for Cloudflare Workers Static Assets.
- `scripts/setup-cf-alerts.mjs` — Cross-platform Cloudflare billing alert & R2 lifecycle script.
- `scripts/verify-deploy.mjs` — Post-deploy health & security smoke test.

## Commands

```bash
pnpm install              # Install dependencies
pnpm run dev              # Local Vite + Cloudflare Workers dev server
pnpm run typecheck        # Type-check client, worker, and node configs
pnpm test                 # Run all Vitest tests inside workerd
pnpm run build            # Build Cloudflare Worker + Client SPA
pnpm run build:node       # Bundle Node.js 22 self-host server
pnpm run build:all        # Build both targets
pnpm run cf-typegen       # Regenerate worker-configuration.d.ts from wrangler.jsonc
pnpm run db:migrate:local # Apply D1 migrations locally
```

## Critical Lessons Learned (Do Not Violate)

1. **Always check BOTH `cf auth whoami` and `npx wrangler whoami` before deploying.** They store separate OAuth tokens and can easily point to different Cloudflare accounts. Never run `wrangler deploy` unless both account IDs match the user's intended account.
2. **Never ask the user to paste secrets in chat.** Always have them run `npx wrangler secret put OWNER_PASSCODE` directly in their terminal.
3. **Never pass raw JSON flags to `cf` through PowerShell 5.1.** Quoting differences corrupt JSON payloads. Always use `node scripts/setup-cf-alerts.mjs` (which spawns `cf` with argv arrays and `shell: false`).
4. **Never remove `server.watch.ignored: ["**/.wrangler/**"]` in `vite.config.ts`.** Local D1/R2 writes inside `.wrangler/` otherwise trigger a full-page reload mid-upload and leave blobs stuck in `pending`.
5. **Keep `MAX_STORAGE_BYTES` below 10 GB on Cloudflare R2 Free Tier** (default: `9000000000`, leaving 1.0 GB margin). `getQuotaReservedBytes()` must count all `blobs` rows (`ready` + `pending`) until GC physically deletes them.
6. **Keep `public/_headers` CSP compatible with E2EE, hashing & previews:** `'wasm-unsafe-eval'` in `script-src` for `hash-wasm` Web Worker SHA-256 hashing (keeps JS `eval()` blocked), `blob:` for `img-src`/`media-src`/`worker-src`, `frame-src 'self'` for inline PDF previews, and `object-src 'none'`.
7. **Never log raw IPs, passcodes, API keys, or link passwords.** Rate-limit buckets store SHA-256 hashes only.
8. **Never auto-preview limited-download (burn-after-reading) files on `/f/:id`**, or opening the share page will consume the download slot before the user clicks Download.
9. **Keep `CHANGELOG.md` and `website/src/data/changelog.ts` updated** for every notable non-UI change (features, security hardening, DB migrations, storage/sync, backup/upgrade safety, or API/CLI changes). Pure visual/CSS restyles are excluded.
