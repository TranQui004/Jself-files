#!/usr/bin/env node
/**
 * Post-deploy smoke test for Jself-files (works for both Cloudflare Workers
 * and Docker self-hosted deployments).
 *
 * Usage:
 *   node scripts/verify-deploy.mjs https://your-worker.workers.dev
 *   node scripts/verify-deploy.mjs http://localhost:8787
 */

const baseUrl = (process.argv[2] || "").replace(/\/+$/, "");
if (!baseUrl) {
  console.error("Usage: node scripts/verify-deploy.mjs <base-url>");
  process.exit(1);
}

let failures = 0;

function assert(cond, label, detail = "") {
  if (cond) {
    console.log(`PASS  ${label}`);
  } else {
    failures++;
    console.error(`FAIL  ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

async function main() {
  // 1. Frontend SPA + security headers
  const root = await fetch(`${baseUrl}/`);
  assert(root.status === 200, "GET / returns 200", `got ${root.status}`);
  assert(
    root.headers.get("x-content-type-options") === "nosniff",
    "GET / has X-Content-Type-Options: nosniff",
  );
  assert(
    root.headers.get("x-frame-options") === "DENY",
    "GET / has X-Frame-Options: DENY",
  );
  assert(
    root.headers.get("referrer-policy") === "no-referrer",
    "GET / has Referrer-Policy: no-referrer",
  );
  const csp = root.headers.get("content-security-policy") || "";
  assert(
    Boolean(csp),
    "GET / has Content-Security-Policy",
  );
  assert(
    csp.includes("'wasm-unsafe-eval'"),
    "GET / CSP allows 'wasm-unsafe-eval' for client-side hash-wasm",
    `got ${csp}`,
  );

  // 2. Health endpoint
  const health = await fetch(`${baseUrl}/api/health`);
  const healthJson = await health.json().catch(() => null);
  assert(
    health.status === 200 && healthJson?.ok === true,
    "GET /api/health returns 200 { ok: true }",
    `got ${health.status}`,
  );
  assert(
    health.headers.get("cache-control") === "no-store",
    "GET /api/health has Cache-Control: no-store",
  );

  // 3. Auth status
  const auth = await fetch(`${baseUrl}/api/auth/status`);
  const authJson = await auth.json().catch(() => null);
  assert(
    auth.status === 200 && authJson?.configured === true,
    "GET /api/auth/status reports configured: true",
    JSON.stringify(authJson),
  );

  // 4. Dotfile / scanner probe blocking
  for (const probe of ["/.env", "/.git/config", "/.dev.vars"]) {
    const res = await fetch(`${baseUrl}${probe}`);
    assert(
      res.status === 404,
      `GET ${probe} blocked with 404`,
      `got ${res.status}`,
    );
  }

  if (failures > 0) {
    console.error(`\n${failures} check(s) failed.`);
    process.exit(1);
  }
  console.log(`\nAll security and health checks passed for ${baseUrl}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
