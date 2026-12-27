# Changelog

All notable **non-UI** changes to **Jself-files** are documented in this file (backend features, security hardening, database migrations, storage/sync, backup/upgrade safety, and API/CLI updates). Pure visual or CSS restyles are intentionally excluded so self-hosters and AI agents can spot operational changes quickly.

Interactive view: [tranqui004.github.io/Jself-files/#/changelog](https://tranqui004.github.io/Jself-files/#/changelog)

---

## v0.1.2

*December 26, 2026 · Migration: None*

**Pre-Migration SQLite Auto-Backups & Upgrade Safety**

Hardens self-hosted Docker and Node.js 22 upgrades by snapshotting SQLite before applying pending migrations and adding automated migration/rollback verification in CI.

### Added
- Automatic WAL-safe `VACUUM INTO` snapshot written to `/data/backups/jself-files.pre-*.sqlite` (retaining the 5 most recent) whenever pending migrations exist on an existing SQLite database.
- Automated Node.js SQLite migration, backup, rollback, and retention test suite (`pnpm run test:node` via `scripts/test-node-sqlite.mjs`), wired into `pnpm run check` and GitHub Actions CI.
- Batch-scoped **Copy all links** action in the Upload workspace for multi-file uploads (copies only full URLs from the same upload batch).

### Fixed
- Fixed an infinite re-fetch/loading flicker loop in the Workspace **Files** tab (`DashboardPage.tsx`) caused by `stats` in the load effect dependency array, preventing unnecessary D1 reads.
- Fixed `scripts/setup-cf-alerts.mjs` passing raw GB (`"8"`) instead of bytes (`"8000000000"`) to Cloudflare `billing_usage_alert` (`r2_storage`), and added automatic in-place updates for existing misconfigured policies.

### Upgrade & Ops
- Failed startup migrations execute `ROLLBACK`, close the SQLite handle cleanly, and exit before the HTTP server or hourly GC loop starts so a broken schema can never run GC.
- Documented WAL-safe hot backup (`VACUUM INTO`), restore steps, Cloudflare `cf d1 export` / D1 Time Travel, and Zero-Knowledge E2EE `#k=` fragment caveats in `README.md`, Docs, and `llms-full.txt`.

---

## v0.1.1

*December 25, 2026 · Migration: `0005_d1_indexes.sql`*

**R2 ↔ D1 Sync, D1 Free-Tier Efficiency & Security Hardening**

> **Upgrade note:** Cloudflare — run `cf d1 migrations apply <DATABASE_UUID> --dir ./migrations` before `wrangler deploy`. Docker — applied automatically on startup with a pre-migration snapshot.

### Storage & Sync
- Hourly Cron GC scans objects under `blobs/` via `BUCKET.list()` (with `head()` fallback) and purges D1 rows whose backing objects were manually deleted in R2.
- Lazy self-healing removes stale D1 rows and returns `HTTP 410 Gone` when accessing or downloading a link whose object is missing from storage.
- Added 1-click **Sync R2** and **Sync R2 & Run GC** actions to reconcile workspace state immediately.
- Added migration `0005_d1_indexes.sql` (`idx_links_created_at`, `idx_upload_sessions_blob_hash`), batched write transactions, 5-minute API key `last_used_at` throttling, and coalesced stats queries to preserve Cloudflare D1 Free-Tier quota.

### Security
- Bound link unlock HMAC tokens to each link's `password_hash` (changing or removing a password invalidates prior tokens) and removed the un-rate-limited `X-Link-Password` header path.
- Added a server-side pepper to SHA-256 rate-limit bucket keys so raw IPs are never stored.
- Added `.css` to forced-attachment `DANGEROUS_EXTENSIONS` and isolated inline PDF responses with `default-src 'self'; object-src 'self'; script-src 'none'`.
- Added `'wasm-unsafe-eval'` to `script-src` for `hash-wasm` Web Worker SHA-256 hashing (keeping JS `eval()` blocked) and moved theme initialization to external `/theme-init.js`.

### Added
- Pure client-side Office document preview parser (`.docx`, `.xlsx`, `.pptx`, `.csv`/`.tsv`) powered by `fflate` and `DOMParser` with zero `dangerouslySetInnerHTML`.

### Fixed
- Switched storage quota formatting to decimal SI units so `9,000,000,000` bytes displays as `9.0 GB` matching Cloudflare R2 billing.

---

## v0.1.0

*December 25, 2026 · Migration: `0001_init.sql` – `0004_rate_limits.sql`*

**Initial Release: Dual-Runtime Core, E2EE & 9.0 GB Quota Guard**

### Added
- Dual-runtime architecture sharing one Hono API and React SPA across Cloudflare Workers + D1 + R2 ($0/month Free Tier) and Docker / Node.js 22 (`node:sqlite` + Local Disk or S3-compatible storage).
- Client-side streaming SHA-256 deduplication inside a Web Worker creating instant share links with 0 bytes uploaded on duplicate hits.
- TTL presets (`15m`, `1h`, `6h`, `24h`, `48h`, `7d`, `30d`, `Forever`), password-protected links (`PBKDF2-SHA256`), and burn-after-reading `max_downloads` limits.
- Three encryption modes: Standard (`none`), Zero-Knowledge E2EE (`e2ee_random`, 4 MiB AES-256-GCM chunks, `#k=` URL fragment), and Vault Convergent E2EE (`e2ee_convergent`, PBKDF2 + HKDF).
- Scoped `jself_` API keys (`403` on `/api/admin/*`), `tmpfiles.org`-compatible `POST /api/v1/upload`, and ShareX `.sxcu` profile export.
- Hard `9.0 GB` Quota Guard (`MAX_STORAGE_BYTES=9000000000` counting `ready` + `pending` blobs), hourly Cron GC with 10-minute grace period, `scripts/setup-cf-alerts.mjs`, and `scripts/verify-deploy.mjs`.
