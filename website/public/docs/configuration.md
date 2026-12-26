# Configuration & Local Development

Environment variables, TTL presets, local dev workflow, and pre-commit quality gates.

Source: https://github.com/TranQui004/Jself-files/blob/main/AGENTS.md

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| APP_NAME | Jself-files | Display name in UI and responses |
| ACCESS_MODE | private | private (passcode/API key required) or public |
| OWNER_PASSCODE | (secret) | Required when ACCESS_MODE=private (503 if missing) |
| MAX_FILE_SIZE_BYTES | 104857600 | Max single file size (100 MiB) |
| MAX_STORAGE_BYTES | 9000000000 | Hard storage ceiling (9.0 GB) |
| UPLOAD_SIGNING_SECRET | (derived) | Optional custom HMAC secret for sessions |
| STORAGE_BACKEND | local | Docker only: local or s3 |

## Local Development Workflow

*Local dev server*

```bash
cp .dev.vars.example .dev.vars
pnpm run db:migrate:local
pnpm run dev
```

> **Why .wrangler/ is ignored in vite.config.ts:** Never remove server.watch.ignored: ["**/.wrangler/**"]. Local D1/R2 writes inside .wrangler/ otherwise trigger a full-page Vite reload mid-upload and leave blobs stuck in pending.

## R2 ↔ D1 Sync & Free-Tier Efficiency

- R2 ↔ D1 reconciliation: hourly Cron GC scans bucket keys under blobs/ and removes D1 rows whose objects were manually deleted in R2.
- Lazy self-healing: opening or downloading a link whose backing object no longer exists purges the stale row and returns HTTP 410 Gone.
- 1-click Sync R2: Dashboard includes a manual Sync R2 button (and Sync R2 & Run GC) to refresh workspace state immediately.
- D1 Free-Tier tuning: indexed queries (0005_d1_indexes.sql), batched write transactions, 5-minute API key last_used_at throttling, 300ms debounced search, and coalesced stats refreshes keep read/write usage minimal.

## Quality Gates & Pre-Commit Hook

*Run all checks locally*

```bash
pnpm run check:secrets   # Scan staged/repo files for leaks
pnpm run typecheck       # Check client, worker, node, website
pnpm test                # Run Vitest suite inside workerd
pnpm run build:all       # Build Worker, Client, Node, Website
```
