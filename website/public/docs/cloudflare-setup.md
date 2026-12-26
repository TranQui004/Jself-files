# Cloudflare Workers + D1 + R2 ($0/mo)

Complete A–Z manual deployment guide with dual-CLI auth verification, remote migrations, billing alerts, and verification.

Source: https://github.com/TranQui004/Jself-files/blob/main/README.md

## 1. Prerequisites & Clone

Make sure you have Node.js 22+, pnpm 10+, a free Cloudflare account, and the official cf CLI installed.

*bash / PowerShell*

```bash
git clone https://github.com/TranQui004/Jself-files.git
cd Jself-files
pnpm install
```

## 2. Sign In & Verify Both CLIs

> **Critical Lesson: Separate OAuth Tokens:** cf and wrangler store separate OAuth tokens and can point to different Cloudflare accounts. Always verify both account IDs match before creating resources or deploying.

*Verify matching Cloudflare accounts*

```bash
cf auth login
npx wrangler login

cf auth whoami
npx wrangler whoami
```

## 3. Create D1 Database & R2 Bucket

Choose the location hint closest to you: apac, wnam, enam, weur, eeur, or oc.

*Provision D1 & R2*

```bash
cf d1 create --name jself-files-db --primary-location-hint apac
cf r2 buckets create --name jself-files-bucket --location-hint apac
```

> **Keep your real D1 UUID out of git:** Copy wrangler.example.jsonc to wrangler.local.jsonc (gitignored) and paste the returned D1 UUID there. Leave wrangler.jsonc with the placeholder 00000000-0000-0000-0000-000000000000 so CI and forks stay clean.

## 4. Migrate, Build & Deploy

*Diagram: Sequential SQL migrations (0001–0005) applied identically to Cloudflare D1 or local SQLite.*

*Apply migrations 0001–0005 & deploy*

```bash
cf d1 migrations apply <DATABASE_UUID> --dir ./migrations

pnpm run build
npx wrangler deploy -c wrangler.local.jsonc
npx wrangler secret put OWNER_PASSCODE -c wrangler.local.jsonc
```

## 5. Billing Alerts & Lifecycle Guard

On Windows PowerShell 5.1, passing raw JSON flags directly to cf can corrupt payloads. Use the bundled cross-platform script instead—it invokes cf with argv arrays and shell: false.

*Configure $1 spend alert, 8 GB R2 alert & 1-day multipart abort*

```bash
node scripts/setup-cf-alerts.mjs --bucket jself-files-bucket
```

## 6. Verify Live Deployment

*Post-deploy smoke & security check*

```bash
node scripts/verify-deploy.mjs https://<your-worker>.<subdomain>.workers.dev
```

The script checks /api/health, confirms private-mode auth enforcement, verifies strict CSP and nosniff headers, and checks that /.env, /.git/config, and /.dev.vars return explicit 404 responses.

## 7. Upgrades, Backup & Rollback

- Content-addressed R2 blobs (blobs/<sha256>) are immutable and never touched during Worker deploys.
- Run cf d1 migrations apply <DATABASE_UUID> --dir ./migrations explicitly before wrangler deploy.
- Use cf d1 export or Cloudflare D1 Time Travel to snapshot or restore database state before schema changes.
