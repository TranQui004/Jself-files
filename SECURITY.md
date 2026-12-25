# Security Policy & Threat Model

## Supported Versions

Jself-files follows a rolling release model on the `main` branch. Security fixes are applied directly to `main`.

## Security Controls

- **Private-by-default authentication:** When `ACCESS_MODE=private` (default), missing `OWNER_PASSCODE` fails closed with `503`. Session cookies are `HttpOnly`, `SameSite=Lax`, `Secure` (on HTTPS), and HMAC-SHA256 signed. All secret comparisons use constant-time equality over fixed-length SHA-256 digests.
- **Scoped API keys:** Keys prefixed with `jself_` are stored solely as SHA-256 hashes. API keys can upload files (`POST /api/uploads/*`, `POST /api/v1/upload`) but receive `403` on all owner-only admin routes (`/api/admin/*`).
- **Privacy-preserving rate limiting:** Failed login attempts (`POST /api/auth/login`) and link password attempts (`POST /api/files/:id/unlock`) are rate-limited in D1/SQLite (`10` attempts / `15` minutes -> `429` + `Retry-After`). Only server-peppered SHA-256 bucket keys are stored; raw IP addresses are never persisted.
- **CSRF protection:** Cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) under `/api/*` verify that the `Origin` header matches the request origin.
- **XSS-safe downloads:** Direct download endpoints set `X-Content-Type-Options: nosniff`, `Content-Security-Policy: sandbox; default-src 'none'`, and force `Content-Disposition: attachment` for HTML, SVG, JS, XML, and CSS even when `?inline=1` is requested.
- **Scanner & dotfile blocking:** Requests to `/.env*`, `/.git*`, and `/.dev.vars` are routed to the Worker first and return explicit `404 Not Found` with `Cache-Control: no-store`.
- **Hard Quota Guard:** `MAX_STORAGE_BYTES` defaults to `9,000,000,000` bytes (9.0 GB). The guard sums all `blobs` rows (`ready` and `pending`) with pre-insert, post-insert, and pre-write checks to prevent overages on Cloudflare R2's 10 GB Free Tier.

## Cryptographic Design

- **Zero-Knowledge E2EE (`e2ee_random`):** Client-side chunked `AES-256-GCM` (4 MiB chunks) with a random 256-bit key stored exclusively in the URL `#k=` fragment (never sent to the server). Each chunk nonce XORs the big-endian `uint32` chunk index into a 12-byte base nonce, and 6-byte AAD binds `[version, chunkIndex, isFinal]` to prevent reordering and truncation. Filenames and MIME types are encrypted with random IVs before upload.
- **Vault Convergent E2EE (`e2ee_convergent`):** Derives a master key locally via `PBKDF2-SHA256` (`100,000` iterations) and deterministic per-file key/base-nonce via `HKDF-SHA256` salted with the plaintext SHA-256 digest. Identical files encrypted under the same vault passphrase produce identical ciphertext and deduplicate without uploading duplicate bytes.
- **Password-protected links:** Passwords are hashed server-side with `PBKDF2-SHA256` (`100,000` iterations, random 16-byte salt). Metadata is withheld until unlocked, unlock HMAC tokens are bound to each link's `password_hash`, and invalid password attempts never consume burn-after-reading download slots.

## Reporting a Vulnerability

Please do not open a public issue for security vulnerabilities. Report suspected vulnerabilities privately through your repository host's private security advisory feature with reproduction steps and affected versions.
