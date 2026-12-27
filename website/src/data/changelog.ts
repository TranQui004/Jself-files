export interface ChangelogRelease {
  version: string;
  slug: string;
  githubAnchor: string;
  date: string;
  displayDate: string;
  title: string;
  summary: string;
  migration?: string;
  keywords: string[];
}

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: "0.1.2",
    slug: "v0-1-2",
    githubAnchor: "v012",
    date: "2026-12-26",
    displayDate: "December 26, 2026",
    title: "Pre-Migration SQLite Auto-Backups",
    summary:
      "Docker and Node.js 22 upgrades now take an automatic WAL-safe **`VACUUM INTO` snapshot** in `/data/backups/` (keeping the 5 most recent) before running pending migrations, with **`pnpm run test:node`** in CI. Also fixes the Workspace **Files** tab infinite reload loop, adds batch-scoped **Copy all links**, and fixes the **`setup-cf-alerts.mjs`** R2 alert threshold unit (bytes instead of GB).",
    migration: "None",
    keywords: [
      "backup",
      "snapshot",
      "sqlite",
      "vacuum",
      "rollback",
      "upgrade",
      "docker",
      "migration",
      "ci",
      "wal",
    ],
  },
  {
    version: "0.1.1",
    slug: "v0-1-1",
    githubAnchor: "v011",
    date: "2026-12-25",
    displayDate: "December 25, 2026",
    title: "R2 ↔ D1 Sync & Security Hardening",
    summary:
      "Adds **R2 ↔ D1 reconciliation** during hourly GC plus lazy **`410 Gone`** self-healing and 1-click **Sync R2**, cuts D1 usage with **`0005_d1_indexes.sql`** and 5-minute API key throttling, binds unlock tokens to **`password_hash`**, peppers rate-limit keys, and adds client-side **Office previews** (`.docx`, `.xlsx`, `.pptx`, `.csv`).",
    migration: "0005_d1_indexes.sql",
    keywords: [
      "r2",
      "d1",
      "sync",
      "0005",
      "index",
      "security",
      "csp",
      "wasm",
      "office",
      "docx",
      "xlsx",
      "pptx",
      "csv",
      "pdf",
      "rate limit",
      "throttle",
      "9.0 gb",
    ],
  },
  {
    version: "0.1.0",
    slug: "v0-1-0",
    githubAnchor: "v010",
    date: "2026-12-25",
    displayDate: "December 25, 2026",
    title: "Initial Dual-Runtime Release",
    summary:
      "First public release running one TypeScript codebase on **Cloudflare Workers + D1 + R2** ($0/month Free Tier) or **Docker / Node.js 22**. Ships with streaming **SHA-256 deduplication**, **Zero-Knowledge** and **Vault Convergent E2EE**, scoped **`jself_`** API keys, ShareX `.sxcu` export, and a hard **9.0 GB Quota Guard**.",
    migration: "0001_init.sql – 0004_rate_limits.sql",
    keywords: [
      "initial",
      "cloudflare",
      "docker",
      "e2ee",
      "dedup",
      "sha-256",
      "sharex",
      "curl",
      "api",
      "quota",
      "0001",
      "0004",
    ],
  },
];

export const LATEST_VERSION = CHANGELOG_RELEASES[0]?.version ?? "0.1.0";
