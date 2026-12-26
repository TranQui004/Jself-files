# Security & E2EE Cryptography

Threat model, Zero-Knowledge chunked AES-256-GCM format, Vault Convergent E2EE, rate limiting, and CSP headers.

Source: https://github.com/TranQui004/Jself-files/blob/main/SECURITY.md

## Security Controls

- Private-by-default auth: HttpOnly, SameSite=Lax, Secure HMAC-SHA256 session cookies with constant-time digest equality checks.
- Scoped API keys: jself_ keys are stored as SHA-256 hashes only and receive 403 on all /api/admin/* endpoints.
- Privacy-preserving rate limiting: 10 failed login or unlock attempts per 15 minutes trigger 429 + Retry-After using server-peppered SHA-256 bucket keys (no raw IPs stored).
- Unlock token binding: password-protected link unlock HMAC tokens are bound to each link's password_hash, so changing or removing a password invalidates prior tokens.
- CSRF protection: cookie-authenticated mutating requests verify Origin matches the request origin.
- XSS-safe downloads: X-Content-Type-Options: nosniff, sandbox CSP, and forced attachment disposition for HTML, SVG, JS, XML, and CSS.
- Dotfile blocking: /.env*, /.git*, and /.dev.vars run through the Worker first and return explicit 404 Not Found with Cache-Control: no-store.

## E2EE Cryptographic Design

*Diagram: Client-side 4 MiB AES-256-GCM sealing—only the #k= URL fragment can open the encrypted blob.*

| Mode | Key Derivation | Dedup | Server Visibility |
| --- | --- | --- | --- |
| e2ee_random | Random 256-bit key in #k= fragment | No | Ciphertext + encrypted name/MIME |
| e2ee_convergent | PBKDF2 (100k) + HKDF-SHA256 | Yes (within vault) | Ciphertext + encrypted name/MIME |

Both E2EE modes encrypt files client-side in 4 MiB AES-256-GCM chunks inside a Web Worker. Each chunk nonce XORs the big-endian uint32 chunk index into a 12-byte base nonce, and 6-byte AAD binds [version, chunkIndex, isFinal] to prevent reordering or truncation.

## Content Security Policy (public/_headers)

Keep 'wasm-unsafe-eval' in script-src (required for hash-wasm Web Worker SHA-256 hashing while keeping JS eval() blocked), serve theme initialization from external /theme-init.js, allow blob: for img-src, media-src, and worker-src for client-side E2EE decryption and previews, keep frame-src 'self' for inline PDF previews, and keep object-src 'none' to block legacy plugins. Inline PDF responses use a dedicated default-src 'self'; object-src 'self'; script-src 'none' CSP.
