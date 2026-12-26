# Introduction & Architecture

How Jself-files runs from a single TypeScript codebase on Cloudflare Workers ($0/month) or Docker / Node.js 22.

Source: https://github.com/TranQui004/Jself-files/blob/main/README.md

## Overview

Jself-files is a private-by-default, open-source personal file-hosting platform built for fast temporary and permanent sharing without trusting third-party SaaS hosts. It combines instant client-side SHA-256 deduplication, optional Zero-Knowledge AES-256-GCM encryption, password-protected links, and a tmpfiles.org-compatible curl/ShareX API.

## Two Deployment Targets

| Component | Cloudflare Free Tier ($0/mo) | Docker / Node.js 22 |
| --- | --- | --- |
| API Runtime | Cloudflare Workers (Hono) | Node.js 22 (@hono/node-server) |
| Database | Cloudflare D1 (SQLite) | Built-in node:sqlite |
| Object Storage | Cloudflare R2 (9.0 GB guard) | Local Disk or S3 (B2 / MinIO / Garage) |
| Scheduled GC | Cron Trigger (0 * * * *) | Hourly setInterval |
| Static SPA | Workers Static Assets | Served by Node.js with CSP headers |

## Core Repository Invariants

- Private by default: when ACCESS_MODE=private and OWNER_PASSCODE is unset, the server fails closed with HTTP 503.
- Hard Quota Guard: MAX_STORAGE_BYTES defaults to 9,000,000,000 bytes (9.0 GB), counting both ready and pending blobs to leave a 1.0 GB safety margin on Cloudflare R2 Free Tier.
- Never auto-preview burn-after-reading links on /f/:id so opening a share page does not consume its download slot.
- Never log raw IP addresses, passcodes, API keys, or link passwords. Rate-limit buckets store salted SHA-256 hashes only.
