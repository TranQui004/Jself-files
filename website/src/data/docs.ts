import type { DiagramId } from "../components/DiagramFrame";

export type DocBlock =
  | { type: "paragraph"; text: string }
  | { type: "code"; label?: string; code: string }
  | { type: "callout"; tone: "note" | "warning" | "tip"; title: string; text: string }
  | { type: "list"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "diagram"; name: DiagramId; caption: string };

export interface DocSection {
  id: string;
  title: string;
  blocks: DocBlock[];
}

export interface DocPage {
  slug: string;
  group: "Getting Started" | "Deployment" | "Security & API";
  title: string;
  description: string;
  readTime: string;
  sourcePath: string;
  sections: DocSection[];
}

export const DOC_GROUPS: DocPage["group"][] = [
  "Getting Started",
  "Deployment",
  "Security & API",
];

export const DOC_PAGES: DocPage[] = [
  {
    slug: "introduction",
    group: "Getting Started",
    title: "Introduction & Architecture",
    description:
      "How Jself-files runs from a single TypeScript codebase on Cloudflare Workers ($0/month) or Docker / Node.js 22.",
    readTime: "3 min read",
    sourcePath: "README.md",
    sections: [
      {
        id: "overview",
        title: "Overview",
        blocks: [
          {
            type: "paragraph",
            text: "Jself-files is a private-by-default, open-source personal file-hosting platform built for fast temporary and permanent sharing without trusting third-party SaaS hosts. It combines instant client-side SHA-256 deduplication, optional Zero-Knowledge AES-256-GCM encryption, password-protected links, and a tmpfiles.org-compatible curl/ShareX API.",
          },
        ],
      },
      {
        id: "targets",
        title: "Two Deployment Targets",
        blocks: [
          {
            type: "table",
            headers: ["Component", "Cloudflare Free Tier ($0/mo)", "Docker / Node.js 22"],
            rows: [
              ["API Runtime", "Cloudflare Workers (Hono)", "Node.js 22 (@hono/node-server)"],
              ["Database", "Cloudflare D1 (SQLite)", "Built-in node:sqlite"],
              ["Object Storage", "Cloudflare R2 (9.0 GB guard)", "Local Disk or S3 (B2 / MinIO / Garage)"],
              ["Scheduled GC", "Cron Trigger (0 * * * *)", "Hourly setInterval"],
              ["Static SPA", "Workers Static Assets", "Served by Node.js with CSP headers"],
            ],
          },
        ],
      },
      {
        id: "invariants",
        title: "Core Repository Invariants",
        blocks: [
          {
            type: "list",
            items: [
              "Private by default: when ACCESS_MODE=private and OWNER_PASSCODE is unset, the server fails closed with HTTP 503.",
              "Hard Quota Guard: MAX_STORAGE_BYTES defaults to 9,000,000,000 bytes (9.0 GB), counting both ready and pending blobs to leave a 1.0 GB safety margin on Cloudflare R2 Free Tier.",
              "Never auto-preview burn-after-reading links on /f/:id so opening a share page does not consume its download slot.",
              "Never log raw IP addresses, passcodes, API keys, or link passwords. Rate-limit buckets store salted SHA-256 hashes only.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "ai-agent-setup",
    group: "Getting Started",
    title: "Automatic AI Agent Setup",
    description:
      "Let your coding agent handle the entire setup automatically—no manual provisioning required. Prefer full control? Use the manual guides instead.",
    readTime: "2 min read",
    sourcePath: ".agents/skills/setup-jself-files/SKILL.md",
    sections: [
      {
        id: "supported-agents",
        title: "Automatic Setup (Zero Manual Steps)",
        blocks: [
          {
            type: "callout",
            tone: "tip",
            title: "Recommended: Let the Agent Do Everything",
            text: "You do not need to create databases, buckets, migrations, or billing alerts by hand. Clone or fork the repo, paste the single prompt below, and let your AI agent run the entire setup automatically from start to finish.",
          },
          {
            type: "paragraph",
            text: "Jself-files ships with AGENTS.md, CLAUDE.md, and the .agents/skills/setup-jself-files/SKILL.md skill. Any agent that reads workspace instructions can follow the full end-to-end deployment workflow without skipping critical security steps.",
          },
          {
            type: "list",
            items: [
              "Antigravity",
              "Claude Code",
              "Cursor",
              "Codex",
              "GitHub Copilot",
            ],
          },
        ],
      },
      {
        id: "prompt",
        title: "Copy-Paste Setup Prompt",
        blocks: [
          {
            type: "code",
            label: "Prompt",
            code: "Follow .agents/skills/setup-jself-files/SKILL.md to set up, secure, configure billing alerts, and deploy Jself-files for me.",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Never paste secrets into chat",
            text: "A properly behaving agent will never ask for your OWNER_PASSCODE or Cloudflare API tokens in chat. Run npx wrangler secret put OWNER_PASSCODE directly in your own terminal when prompted.",
          },
        ],
      },
      {
        id: "what-the-agent-does",
        title: "What the Skill Automates",
        blocks: [
          {
            type: "list",
            items: [
              "Checks both cf auth whoami and npx wrangler whoami to verify both CLIs target the exact same Cloudflare account.",
              "Creates the D1 database and R2 bucket in your chosen region hint (apac, wnam, enam, weur, eeur, oc).",
              "Applies sequential D1 migrations (0001 through 0005).",
              "Builds and deploys the Worker + Static Assets bundle.",
              "Runs node scripts/setup-cf-alerts.mjs to configure $1 spend alert, 8 GB R2 storage alert, and 1-day multipart abort lifecycle rule.",
              "Runs node scripts/verify-deploy.mjs against your live URL to verify health, CSP, auth fail-closed, and dotfile blocking.",
            ],
          },
          {
            type: "callout",
            tone: "note",
            title: "Machine-Readable Context: llms.txt",
            text: "For AI agents reading docs over HTTP, share ./llms.txt (index) or ./llms-full.txt (complete plain-Markdown reference).",
          },
          {
            type: "callout",
            tone: "note",
            title: "Prefer Manual Setup?",
            text: "If you prefer to configure every resource yourself instead of using an AI agent, follow the step-by-step Manual Cloudflare ($0/mo) guide or the Manual Docker Self-Host guide in the Deployment section.",
          },
        ],
      },
    ],
  },
  {
    slug: "cloudflare-setup",
    group: "Deployment",
    title: "Cloudflare Workers + D1 + R2 ($0/mo)",
    description:
      "Complete A–Z manual deployment guide with dual-CLI auth verification, remote migrations, billing alerts, and verification.",
    readTime: "6 min read",
    sourcePath: "README.md",
    sections: [
      {
        id: "prerequisites",
        title: "1. Prerequisites & Clone",
        blocks: [
          {
            type: "paragraph",
            text: "Make sure you have Node.js 22+, pnpm 10+, a free Cloudflare account, and the official cf CLI installed.",
          },
          {
            type: "code",
            label: "bash / PowerShell",
            code: `git clone https://github.com/TranQui004/Jself-files.git
cd Jself-files
pnpm install`,
          },
        ],
      },
      {
        id: "dual-cli-auth",
        title: "2. Sign In & Verify Both CLIs",
        blocks: [
          {
            type: "callout",
            tone: "warning",
            title: "Critical Lesson: Separate OAuth Tokens",
            text: "cf and wrangler store separate OAuth tokens and can point to different Cloudflare accounts. Always verify both account IDs match before creating resources or deploying.",
          },
          {
            type: "code",
            label: "Verify matching Cloudflare accounts",
            code: `cf auth login
npx wrangler login

cf auth whoami
npx wrangler whoami`,
          },
        ],
      },
      {
        id: "provision",
        title: "3. Create D1 Database & R2 Bucket",
        blocks: [
          {
            type: "paragraph",
            text: "Choose the location hint closest to you: apac, wnam, enam, weur, eeur, or oc.",
          },
          {
            type: "code",
            label: "Provision D1 & R2",
            code: `cf d1 create --name jself-files-db --primary-location-hint apac
cf r2 buckets create --name jself-files-bucket --location-hint apac`,
          },
          {
            type: "callout",
            tone: "tip",
            title: "Keep your real D1 UUID out of git",
            text: "Copy wrangler.example.jsonc to wrangler.local.jsonc (gitignored) and paste the returned D1 UUID there. Leave wrangler.jsonc with the placeholder 00000000-0000-0000-0000-000000000000 so CI and forks stay clean.",
          },
        ],
      },
      {
        id: "migrate-deploy",
        title: "4. Migrate, Build & Deploy",
        blocks: [
          {
            type: "diagram",
            name: "migrations",
            caption:
              "Sequential SQL migrations (0001–0005) applied identically to Cloudflare D1 or local SQLite.",
          },
          {
            type: "code",
            label: "Apply migrations 0001–0005 & deploy",
            code: `cf d1 migrations apply <DATABASE_UUID> --dir ./migrations

pnpm run build
npx wrangler deploy -c wrangler.local.jsonc
npx wrangler secret put OWNER_PASSCODE -c wrangler.local.jsonc`,
          },
        ],
      },
      {
        id: "billing-alerts",
        title: "5. Billing Alerts & Lifecycle Guard",
        blocks: [
          {
            type: "paragraph",
            text: "On Windows PowerShell 5.1, passing raw JSON flags directly to cf can corrupt payloads. Use the bundled cross-platform script instead—it invokes cf with argv arrays and shell: false.",
          },
          {
            type: "code",
            label: "Configure $1 spend alert, 8 GB R2 alert & 1-day multipart abort",
            code: `node scripts/setup-cf-alerts.mjs --bucket jself-files-bucket`,
          },
        ],
      },
      {
        id: "verify",
        title: "6. Verify Live Deployment",
        blocks: [
          {
            type: "code",
            label: "Post-deploy smoke & security check",
            code: `node scripts/verify-deploy.mjs https://<your-worker>.<subdomain>.workers.dev`,
          },
          {
            type: "paragraph",
            text: "The script checks /api/health, confirms private-mode auth enforcement, verifies strict CSP and nosniff headers, and checks that /.env, /.git/config, and /.dev.vars return explicit 404 responses.",
          },
        ],
      },
      {
        id: "upgrades-and-backups",
        title: "7. Upgrades, Backup & Rollback",
        blocks: [
          {
            type: "list",
            items: [
              "Content-addressed R2 blobs (blobs/<sha256>) are immutable and never touched during Worker deploys.",
              "Run cf d1 migrations apply <DATABASE_UUID> --dir ./migrations explicitly before wrangler deploy.",
              "Use cf d1 export or Cloudflare D1 Time Travel to snapshot or restore database state before schema changes.",
            ],
          },
        ],
      },
    ],
  },
  {
    slug: "docker-setup",
    group: "Deployment",
    title: "Docker & Node.js 22 Self-Hosting",
    description:
      "Self-host Jself-files in a single Node.js 22 container using built-in node:sqlite and Local Disk or S3-compatible storage.",
    readTime: "4 min read",
    sourcePath: "docker-compose.yml",
    sections: [
      {
        id: "quickstart",
        title: "1. Quickstart with Docker Compose",
        blocks: [
          {
            type: "code",
            label: "Start container",
            code: `cp .env.docker.example .env
# Edit .env and set a strong OWNER_PASSCODE (e.g. openssl rand -hex 24)

docker compose up -d --build
node scripts/verify-deploy.mjs http://localhost:8787`,
          },
          {
            type: "paragraph",
            text: "Data is persisted inside the jself_data Docker volume (/data/jself-files.sqlite and /data/blobs/). Sequential SQL migrations run automatically on startup and garbage collection runs every hour.",
          },
        ],
      },
      {
        id: "s3-backend",
        title: "2. Optional S3-Compatible Storage",
        blocks: [
          {
            type: "paragraph",
            text: "Switch from local disk to Backblaze B2, MinIO, or Garage by setting these variables in .env before starting Docker Compose:",
          },
          {
            type: "code",
            label: ".env (S3 mode)",
            code: `STORAGE_BACKEND=s3
S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
S3_BUCKET=my-jself-bucket
S3_REGION=us-west-004
S3_ACCESS_KEY_ID=<your-key-id>
S3_SECRET_ACCESS_KEY=<your-secret-key>`,
          },
        ],
      },
      {
        id: "reverse-proxy",
        title: "3. Reverse Proxy (Nginx / Caddy)",
        blocks: [
          {
            type: "paragraph",
            text: "Because default MAX_FILE_SIZE_BYTES is 100 MiB (104857600 bytes), configure your reverse proxy to allow at least 110 MB request bodies.",
          },
          {
            type: "code",
            label: "Caddyfile",
            code: `files.example.com {
  request_body {
    max_size 110MB
  }
  reverse_proxy 127.0.0.1:8787
}`,
          },
        ],
      },
      {
        id: "upgrades-and-backups",
        title: "4. Upgrades, Backup & Restore",
        blocks: [
          {
            type: "paragraph",
            text: "Existing blobs live in /data/blobs/ as immutable SHA-256-addressed files and are never rewritten on upgrades. Whenever pending SQL migrations are detected on an existing database, startup automatically creates a WAL-safe VACUUM INTO snapshot in /data/backups/jself-files.pre-*.sqlite (keeping the 5 most recent) before running each migration inside a BEGIN ... COMMIT transaction. If a migration fails, it rolls back and exits before the HTTP server or hourly GC loop starts.",
          },
          {
            type: "code",
            label: "On-demand hot SQLite backup (WAL-safe)",
            code: `docker compose exec jself-files node -e \\
  "const { DatabaseSync } = require('node:sqlite'); const fs = require('node:fs'); fs.mkdirSync('/data/backups',{recursive:true}); const db = new DatabaseSync('/data/jself-files.sqlite'); db.exec(\\"VACUUM INTO '/data/backups/manual.sqlite'\\"); db.close();"`,
          },
          {
            type: "paragraph",
            text: "Back up /data/blobs/ alongside the snapshot using rsync or restic. To restore, stop the container, replace /data/jself-files.sqlite and /data/blobs/, and start the container again.",
          },
          {
            type: "callout",
            tone: "warning",
            title: "Zero-Knowledge E2EE (#k=) keys",
            text: "In e2ee_random mode, decryption keys remain exclusively in the URL #k= fragment and never reach the server. Server backups preserve ciphertext, so keep your share links safe.",
          },
        ],
      },
    ],
  },
  {
    slug: "configuration",
    group: "Deployment",
    title: "Configuration & Local Development",
    description:
      "Environment variables, TTL presets, local dev workflow, and pre-commit quality gates.",
    readTime: "3 min read",
    sourcePath: "AGENTS.md",
    sections: [
      {
        id: "env-vars",
        title: "Environment Variables",
        blocks: [
          {
            type: "table",
            headers: ["Variable", "Default", "Description"],
            rows: [
              ["APP_NAME", "Jself-files", "Display name in UI and responses"],
              ["ACCESS_MODE", "private", "private (passcode/API key required) or public"],
              ["OWNER_PASSCODE", "(secret)", "Required when ACCESS_MODE=private (503 if missing)"],
              ["MAX_FILE_SIZE_BYTES", "104857600", "Max single file size (100 MiB)"],
              ["MAX_STORAGE_BYTES", "9000000000", "Hard storage ceiling (9.0 GB)"],
              ["UPLOAD_SIGNING_SECRET", "(derived)", "Optional custom HMAC secret for sessions"],
              ["STORAGE_BACKEND", "local", "Docker only: local or s3"],
            ],
          },
        ],
      },
      {
        id: "local-dev",
        title: "Local Development Workflow",
        blocks: [
          {
            type: "code",
            label: "Local dev server",
            code: `cp .dev.vars.example .dev.vars
pnpm run db:migrate:local
pnpm run dev`,
          },
          {
            type: "callout",
            tone: "note",
            title: "Why .wrangler/ is ignored in vite.config.ts",
            text: "Never remove server.watch.ignored: [\"**/.wrangler/**\"]. Local D1/R2 writes inside .wrangler/ otherwise trigger a full-page Vite reload mid-upload and leave blobs stuck in pending.",
          },
        ],
      },
      {
        id: "sync-and-efficiency",
        title: "R2 ↔ D1 Sync & Free-Tier Efficiency",
        blocks: [
          {
            type: "list",
            items: [
              "R2 ↔ D1 reconciliation: hourly Cron GC scans bucket keys under blobs/ and removes D1 rows whose objects were manually deleted in R2.",
              "Lazy self-healing: opening or downloading a link whose backing object no longer exists purges the stale row and returns HTTP 410 Gone.",
              "1-click Sync R2: Dashboard includes a manual Sync R2 button (and Sync R2 & Run GC) to refresh workspace state immediately.",
              "D1 Free-Tier tuning: indexed queries (0005_d1_indexes.sql), batched write transactions, 5-minute API key last_used_at throttling, 300ms debounced search, and coalesced stats refreshes keep read/write usage minimal.",
            ],
          },
        ],
      },
      {
        id: "quality-gates",
        title: "Quality Gates & Pre-Commit Hook",
        blocks: [
          {
            type: "code",
            label: "Run all checks locally",
            code: `pnpm run check:secrets   # Scan staged/repo files for leaks
pnpm run typecheck       # Check client, worker, node, website
pnpm test                # Run Vitest suite inside workerd
pnpm run build:all       # Build Worker, Client, Node, Website`,
          },
        ],
      },
    ],
  },
  {
    slug: "security-e2ee",
    group: "Security & API",
    title: "Security & E2EE Cryptography",
    description:
      "Threat model, Zero-Knowledge chunked AES-256-GCM format, Vault Convergent E2EE, rate limiting, and CSP headers.",
    readTime: "4 min read",
    sourcePath: "SECURITY.md",
    sections: [
      {
        id: "controls",
        title: "Security Controls",
        blocks: [
          {
            type: "list",
            items: [
              "Private-by-default auth: HttpOnly, SameSite=Lax, Secure HMAC-SHA256 session cookies with constant-time digest equality checks.",
              "Scoped API keys: jself_ keys are stored as SHA-256 hashes only and receive 403 on all /api/admin/* endpoints.",
              "Privacy-preserving rate limiting: 10 failed login or unlock attempts per 15 minutes trigger 429 + Retry-After using server-peppered SHA-256 bucket keys (no raw IPs stored).",
              "Unlock token binding: password-protected link unlock HMAC tokens are bound to each link's password_hash, so changing or removing a password invalidates prior tokens.",
              "CSRF protection: cookie-authenticated mutating requests verify Origin matches the request origin.",
              "XSS-safe downloads: X-Content-Type-Options: nosniff, sandbox CSP, and forced attachment disposition for HTML, SVG, JS, XML, and CSS.",
              "Dotfile blocking: /.env*, /.git*, and /.dev.vars run through the Worker first and return explicit 404 Not Found with Cache-Control: no-store.",
            ],
          },
        ],
      },
      {
        id: "e2ee-modes",
        title: "E2EE Cryptographic Design",
        blocks: [
          {
            type: "diagram",
            name: "security-e2ee",
            caption:
              "Client-side 4 MiB AES-256-GCM sealing—only the #k= URL fragment can open the encrypted blob.",
          },
          {
            type: "table",
            headers: ["Mode", "Key Derivation", "Dedup", "Server Visibility"],
            rows: [
              ["e2ee_random", "Random 256-bit key in #k= fragment", "No", "Ciphertext + encrypted name/MIME"],
              ["e2ee_convergent", "PBKDF2 (100k) + HKDF-SHA256", "Yes (within vault)", "Ciphertext + encrypted name/MIME"],
            ],
          },
          {
            type: "paragraph",
            text: "Both E2EE modes encrypt files client-side in 4 MiB AES-256-GCM chunks inside a Web Worker. Each chunk nonce XORs the big-endian uint32 chunk index into a 12-byte base nonce, and 6-byte AAD binds [version, chunkIndex, isFinal] to prevent reordering or truncation.",
          },
        ],
      },
      {
        id: "csp",
        title: "Content Security Policy (public/_headers)",
        blocks: [
          {
            type: "paragraph",
            text: "Keep 'wasm-unsafe-eval' in script-src (required for hash-wasm Web Worker SHA-256 hashing while keeping JS eval() blocked), serve theme initialization from external /theme-init.js, allow blob: for img-src, media-src, and worker-src for client-side E2EE decryption and previews, keep frame-src 'self' for inline PDF previews, and keep object-src 'none' to block legacy plugins. Inline PDF responses use a dedicated default-src 'self'; object-src 'self'; script-src 'none' CSP.",
          },
        ],
      },
    ],
  },
  {
    slug: "api-cli",
    group: "Security & API",
    title: "CLI (curl), ShareX & REST API",
    description:
      "Upload from scripts, CI pipelines, or ShareX using scoped jself_ API keys and the tmpfiles.org-compatible v1 endpoint.",
    readTime: "3 min read",
    sourcePath: "README.md",
    sections: [
      {
        id: "create-key",
        title: "1. Create a Scoped API Key",
        blocks: [
          {
            type: "paragraph",
            text: "Open the API Keys tab inside your Jself-files web UI to create a scoped key prefixed with jself_. Keys are shown once and stored solely as SHA-256 hashes. API keys can upload files but are blocked (403) from all /api/admin/* endpoints.",
          },
        ],
      },
      {
        id: "curl-upload",
        title: "2. Upload via curl",
        blocks: [
          {
            type: "code",
            label: "POST /api/v1/upload",
            code: `curl -H "Authorization: Bearer jself_your_api_key" \\
  -F "file=@screenshot.png" \\
  -F "expire=86400" \\
  https://your-instance.example/api/v1/upload`,
          },
          {
            type: "table",
            headers: ["Multipart Field", "Values", "Description"],
            rows: [
              ["file", "(binary)", "File payload to upload (max MAX_FILE_SIZE_BYTES)"],
              ["expire", "60–31536000 | 0 | forever", "TTL in seconds (default 3600 / 1h)"],
              ["max_downloads", "integer >= 1", "1 enables burn-after-reading"],
              ["password", "string", "Optional link unlock password (PBKDF2-SHA256)"],
            ],
          },
        ],
      },
      {
        id: "sharex",
        title: "3. ShareX Custom Uploader (.sxcu)",
        blocks: [
          {
            type: "paragraph",
            text: "Inside the API Keys tab of your deployed instance, click Export .sxcu to download a pre-configured ShareX uploader profile pointing to your instance and key.",
          },
        ],
      },
    ],
  },
];

export function getDocPage(slug: string): DocPage {
  return DOC_PAGES.find((p) => p.slug === slug) ?? DOC_PAGES[0];
}
