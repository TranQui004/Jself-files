# Contributing to Jself-files

Thank you for contributing to **Jself-files**! This guide covers local setup, quality gates, and conventions for submitting pull requests.

## Prerequisites

- **Node.js 22+**
- **pnpm 10+**
- **Git**

## Local Setup

```bash
git clone https://github.com/TranQui004/Jself-files.git
cd Jself-files
pnpm install

cp .dev.vars.example .dev.vars
pnpm run db:migrate:local
pnpm run dev
```

`pnpm install` automatically configures `git config core.hooksPath .githooks` via the `prepare` script so the pre-commit gate runs on every commit.

## Pre-Commit & CI Checks

Every commit and pull request must pass:

1. **Secret & Hygiene Check:** `pnpm run check:secrets` (blocks `.env`, `.dev.vars`, `wrangler.local.jsonc`, private keys, tokens, and personal Cloudflare UUIDs).
2. **TypeScript Typecheck:** `pnpm run typecheck` (checks `tsconfig.client.json`, `tsconfig.worker.json`, `tsconfig.node.json`, and `tsconfig.website.json`).
3. **Test Suite:** `pnpm test` (Vitest inside `workerd`).
4. **Full Build:** `pnpm run build:all` (Cloudflare Worker + Client SPA + Node.js 22 self-host bundle).

Run the complete local check suite anytime with:

```bash
pnpm run check
pnpm run build:all
```

## Guidelines

- **Keep secrets out of git:** Never commit `.dev.vars`, `.env`, passcodes, API keys, or real D1 `database_id` values. Keep your personal production config in `wrangler.local.jsonc` (gitignored).
- **Security invariants:** Follow the critical rules in [AGENTS.md](./AGENTS.md) (never log raw IPs or credentials, preserve `MAX_STORAGE_BYTES <= 9000000000` for R2 Free Tier, keep `public/_headers` CSP compatible with E2EE & previews, and never auto-preview burn-after-reading links).
- **UI style:** Keep the interface minimal, monochrome, and technical (Vercel / Geist aesthetic) without unnecessary gradients or clutter.
- **Database changes:** Add sequential migrations in `migrations/` (`0005_*.sql`, etc.). Do not modify existing applied migrations.
- **Tests:** Add or update Vitest tests in `test/` for any new API route, security control, or crypto behavior.

## Pull Request Process

1. Fork the repository and create a feature branch from `main`.
2. Make focused, minimal commits with clear messages.
3. Ensure `pnpm run check` and `pnpm run build:all` pass locally.
4. Open a pull request using the PR template and link any related issue.

## Security Vulnerabilities

Do not open public issues for security vulnerabilities. Please report them privately via [GitHub Security Advisories](https://github.com/TranQui004/Jself-files/security/advisories/new).
