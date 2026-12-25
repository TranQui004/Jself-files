import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import { app } from "../src/worker/index";
import { runGarbageCollection } from "../src/worker/services/gc";

const PASSCODE = "test-secret-passcode";
const ORIGIN = "https://jself.local";

function apiFetch(path: string, init?: RequestInit) {
  return app.request(`${ORIGIN}${path}`, init, env);
}

describe("Jself-files security hardening", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM rate_limits"),
      env.DB.prepare("DELETE FROM api_keys"),
      env.DB.prepare("DELETE FROM upload_sessions"),
      env.DB.prepare("DELETE FROM links"),
      env.DB.prepare("DELETE FROM blobs"),
    ]);
  });

  it("blocks dotfile and secret scanner probes with 404", async () => {
    for (const path of ["/.env", "/.env.local", "/.git/config", "/.dev.vars"]) {
      const res = await apiFetch(path);
      expect(res.status).toBe(404);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("sets strict security headers on /api/* responses", async () => {
    const res = await apiFetch("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects cross-origin cookie-authenticated state-changing requests (CSRF)", async () => {
    const loginRes = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: ORIGIN,
      },
      body: JSON.stringify({ passcode: PASSCODE }),
    });
    expect(loginRes.status).toBe(200);
    const cookie = loginRes.headers.get("Set-Cookie")!.split(";")[0];

    const evilRes = await apiFetch("/api/admin/keys", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: "https://evil.example",
      },
      body: JSON.stringify({ name: "attacker-key" }),
    });
    expect(evilRes.status).toBe(403);

    const sameOriginRes = await apiFetch("/api/admin/keys", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: ORIGIN,
      },
      body: JSON.stringify({ name: "legit-key" }),
    });
    expect(sameOriginRes.status).toBe(201);
  });

  it("rate-limits brute-force login attempts with 429 and Retry-After", async () => {
    const ip = "203.0.113.10";
    for (let i = 0; i < 10; i++) {
      const res = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "CF-Connecting-IP": ip,
        },
        body: JSON.stringify({ passcode: "wrong-pass" }),
      });
      expect(res.status).toBe(401);
    }

    const blocked = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": ip,
      },
      body: JSON.stringify({ passcode: PASSCODE }),
    });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);

    // Distinct IP is not blocked
    const otherIp = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "203.0.113.11",
      },
      body: JSON.stringify({ passcode: PASSCODE }),
    });
    expect(otherIp.status).toBe(200);
  });

  it("cleans expired rate_limits rows during GC", async () => {
    const now = Math.floor(Date.now() / 1000);
    await env.DB.prepare(
      "INSERT INTO rate_limits (bucket_key, count, reset_at) VALUES (?, 5, ?)",
    )
      .bind("login:expired", now - 10)
      .run();

    await runGarbageCollection(env, { nowSec: now });

    const remaining = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM rate_limits WHERE bucket_key = 'login:expired'",
    ).first<{ cnt: number }>();
    expect(remaining?.cnt).toBe(0);
  });

  it("blocks even a 1-byte new upload once pending+ready blobs hit MAX_STORAGE_BYTES", async () => {
    const now = Math.floor(Date.now() / 1000);
    // Insert an expired-session pending blob occupying 100% of the 2 MiB test quota
    await env.DB.prepare(
      `INSERT INTO blobs (hash, storage_key, size_bytes, status, encryption_mode, orphaned_at, created_at)
       VALUES (?, ?, ?, 'pending', 'none', NULL, ?)`,
    )
      .bind("a".repeat(64), "blobs/aa/aa/" + "a".repeat(64), 2097152, now - 7200)
      .run();

    const initRes = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${PASSCODE}`,
      },
      body: JSON.stringify({
        sha256: "b".repeat(64),
        size: 1,
        filename: "tiny.txt",
        mimeType: "text/plain",
        ttlSeconds: 3600,
        maxDownloads: null,
      }),
    });
    expect(initRes.status).toBe(507);

    const form = new FormData();
    form.append("file", new File(["x"], "tiny.txt", { type: "text/plain" }));
    const v1Res = await apiFetch("/api/v1/upload", {
      method: "POST",
      headers: { Authorization: `Bearer ${PASSCODE}` },
      body: form,
    });
    expect(v1Res.status).toBe(507);
  });

  it("allows safe inline preview for markdown/json while blocking html/svg/js", async () => {
    const { buildDownloadHeaders, isInlineSafe } = await import(
      "../src/worker/lib/headers"
    );

    expect(isInlineSafe("text/markdown", "README.md")).toBe(true);
    expect(isInlineSafe("application/json", "config.json")).toBe(true);
    expect(isInlineSafe("text/html", "evil.html")).toBe(false);
    expect(isInlineSafe("image/svg+xml", "icon.svg")).toBe(false);
    expect(isInlineSafe("application/javascript", "app.js")).toBe(false);

    const mdHeaders = buildDownloadHeaders({
      filename: "notes.md",
      mimeType: "text/markdown",
      etag: '"abc"',
      wantsInline: true,
      isLimitedDownloads: false,
    });
    expect(mdHeaders.get("Content-Disposition")).toContain("inline");
    expect(mdHeaders.get("X-Content-Type-Options")).toBe("nosniff");
    expect(mdHeaders.get("Content-Security-Policy")).toBe(
      "sandbox; default-src 'none'",
    );

    const htmlHeaders = buildDownloadHeaders({
      filename: "page.html",
      mimeType: "text/html",
      etag: '"def"',
      wantsInline: true,
      isLimitedDownloads: false,
    });
    expect(htmlHeaders.get("Content-Disposition")).toContain("attachment");
  });
});
