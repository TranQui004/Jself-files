import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import worker, { app } from "../src/worker/index";
import { runGarbageCollection } from "../src/worker/services/gc";
import { sha256Hex } from "../src/worker/lib/crypto";
import type {
  AdminFilesResponse,
  CreateApiKeyResponse,
  GcResult,
  LinkInfo,
  V1UploadResponse,
} from "../src/shared/types";

const PASSCODE = "test-secret-passcode";
const ORIGIN = "https://jself.local";

function apiFetch(path: string, init?: RequestInit) {
  return app.request(`${ORIGIN}${path}`, init, env);
}

function ownerHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${PASSCODE}`,
    ...extra,
  };
}

async function v1Upload(
  content: string | Uint8Array,
  opts: {
    filename?: string;
    mimeType?: string;
    expire?: string;
    maxDownloads?: string;
    password?: string;
    authHeader?: string;
  } = {},
) {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const form = new FormData();
  form.append(
    "file",
    new File([bytes], opts.filename ?? "cli.txt", {
      type: opts.mimeType ?? "text/plain",
    }),
  );
  if (opts.expire !== undefined) form.append("expire", opts.expire);
  if (opts.maxDownloads !== undefined) {
    form.append("max_downloads", opts.maxDownloads);
  }
  if (opts.password !== undefined) form.append("password", opts.password);

  return apiFetch("/api/v1/upload", {
    method: "POST",
    headers: { Authorization: opts.authHeader ?? `Bearer ${PASSCODE}` },
    body: form,
  });
}

describe("Jself-files Phase 3 (GC, Admin, API Keys, v1 curl upload)", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM api_keys"),
      env.DB.prepare("DELETE FROM upload_sessions"),
      env.DB.prepare("DELETE FROM links"),
      env.DB.prepare("DELETE FROM blobs"),
    ]);
  });

  it("uploads via tmpfiles.org-compatible /api/v1/upload and deduplicates", async () => {
    const res1 = await v1Upload("hello from curl", {
      filename: "note.txt",
      expire: "7200",
    });
    expect(res1.status).toBe(201);
    const data1 = (await res1.json()) as V1UploadResponse;
    expect(data1.status).toBe("success");
    expect(data1.data.deduplicated).toBe(false);
    expect(data1.data.expires_at).not.toBeNull();

    // Download returns exact bytes
    const dl = await app.request(data1.data.direct_url, {}, env);
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("hello from curl");

    // Duplicate upload with expire=0 (Forever) hits dedup
    const res2 = await v1Upload("hello from curl", {
      filename: "note-forever.txt",
      expire: "0",
    });
    expect(res2.status).toBe(201);
    const data2 = (await res2.json()) as V1UploadResponse;
    expect(data2.data.deduplicated).toBe(true);
    expect(data2.data.expires_at).toBeNull();
    expect(data2.data.sha256).toBe(data1.data.sha256);
  });

  it("enforces scoped API key privileges (upload allowed, admin 403, revoke 401)", async () => {
    const createRes = await apiFetch("/api/admin/keys", {
      method: "POST",
      headers: ownerHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ name: "CLI Laptop" }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as CreateApiKeyResponse;
    expect(created.rawKey.startsWith("jself_")).toBe(true);

    // API key CAN upload via /api/v1/upload
    const uploadRes = await v1Upload("api-key-upload", {
      authHeader: `Bearer ${created.rawKey}`,
    });
    expect(uploadRes.status).toBe(201);

    // API key CANNOT access admin endpoints (403)
    const adminFiles = await apiFetch("/api/admin/files", {
      headers: { Authorization: `Bearer ${created.rawKey}` },
    });
    expect(adminFiles.status).toBe(403);

    const adminGc = await apiFetch("/api/admin/gc", {
      method: "POST",
      headers: { Authorization: `Bearer ${created.rawKey}` },
    });
    expect(adminGc.status).toBe(403);

    // Revoke key -> upload now returns 401
    const revokeRes = await apiFetch(`/api/admin/keys/${created.key.id}`, {
      method: "DELETE",
      headers: ownerHeaders(),
    });
    expect(revokeRes.status).toBe(200);

    const afterRevoke = await v1Upload("after-revoke", {
      authHeader: `Bearer ${created.rawKey}`,
    });
    expect(afterRevoke.status).toBe(401);
  });

  it("supports admin file listing, blobRefCount, filtering, and pinning to Forever", async () => {
    const r1 = (await (
      await v1Upload("shared-admin-payload", {
        filename: "temp-copy.txt",
        expire: "3600",
      })
    ).json()) as V1UploadResponse;
    await v1Upload("shared-admin-payload", {
      filename: "pinned-copy.txt",
      expire: "0",
    });

    const listAll = (await (
      await apiFetch("/api/admin/files", { headers: ownerHeaders() })
    ).json()) as AdminFilesResponse;
    expect(listAll.total).toBe(2);
    expect(listAll.items[0].blobRefCount).toBe(2);

    const listForever = (await (
      await apiFetch("/api/admin/files?filter=forever", {
        headers: ownerHeaders(),
      })
    ).json()) as AdminFilesResponse;
    expect(listForever.total).toBe(1);
    expect(listForever.items[0].filename).toBe("pinned-copy.txt");

    // Pin the temporary link to Forever
    const patchRes = await apiFetch(`/api/admin/files/${r1.data.id}`, {
      method: "PATCH",
      headers: ownerHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ ttlSeconds: null }),
    });
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()) as LinkInfo;
    expect(patched.expiresAt).toBeNull();
  });

  it("runs Cron GC with grace period and preserves referenced blobs", async () => {
    const now = Math.floor(Date.now() / 1000);
    const uploaded = (await (
      await v1Upload("gc-target-bytes", { filename: "expire-me.txt" })
    ).json()) as V1UploadResponse;
    const sha256 = uploaded.data.sha256;
    const storageKey = `blobs/${sha256.slice(0, 2)}/${sha256.slice(2, 4)}/${sha256}`;

    // Force link expired
    await env.DB.prepare("UPDATE links SET expires_at = ? WHERE id = ?")
      .bind(now - 60, uploaded.data.id)
      .run();

    // Pass 1: link deleted, blob marked orphaned (NOT deleted yet due to 10-min grace window)
    const gc1: GcResult = await runGarbageCollection(env, {
      nowSec: now,
      orphanGraceSeconds: 600,
    });
    expect(gc1.expiredLinksDeleted).toBe(1);
    expect(gc1.blobsMarkedOrphaned).toBe(1);
    expect(gc1.blobsReclaimed).toBe(0);
    expect(await env.BUCKET.head(storageKey)).not.toBeNull();

    // Pass 2 (after grace window): blob reclaimed from D1 and R2
    const gc2: GcResult = await runGarbageCollection(env, {
      nowSec: now + 601,
      orphanGraceSeconds: 600,
    });
    expect(gc2.blobsReclaimed).toBe(1);
    expect(await env.BUCKET.head(storageKey)).toBeNull();

    // Verify scheduled handler runs cleanly via ctx.waitUntil
    const promises: Promise<unknown>[] = [];
    await worker.scheduled(
      {} as ScheduledController,
      env,
      { waitUntil: (p: Promise<unknown>) => promises.push(p) } as unknown as ExecutionContext,
    );
    await Promise.all(promises);
  });

  it("protects /api/v1/upload with quota guard (507) and file size limit (413)", async () => {
    const hash = await sha256Hex("ok");
    expect(hash.length).toBe(64);

    // > 1 MiB test limit => 413
    const big = new Uint8Array(1_100_000).fill(7);
    const bigRes = await v1Upload(big, { filename: "too-big.bin" });
    expect(bigRes.status).toBe(413);

    // Fill 2 MiB quota
    await v1Upload(new Uint8Array(1024 * 1024).fill(1), { filename: "q1.bin" });
    await v1Upload(new Uint8Array(1024 * 1024).fill(2), { filename: "q2.bin" });

    // New unique file => 507
    const overRes = await v1Upload(new Uint8Array(1024).fill(3), {
      filename: "q3.bin",
    });
    expect(overRes.status).toBe(507);
  });

  it("reconciles and self-heals D1 when objects are deleted directly from R2", async () => {
    const up1 = (await (
      await v1Upload("manual-r2-delete-access", { filename: "ghost-access.txt" })
    ).json()) as V1UploadResponse;
    const key1 = `blobs/${up1.data.sha256.slice(0, 2)}/${up1.data.sha256.slice(2, 4)}/${up1.data.sha256}`;
    await env.BUCKET.delete(key1);

    // Accessing the share metadata self-heals D1 and returns 410 Gone
    const metaRes = await apiFetch(`/api/files/${up1.data.id}`);
    expect(metaRes.status).toBe(410);
    const listAfterAccess = (await (
      await apiFetch("/api/admin/files", { headers: ownerHeaders() })
    ).json()) as AdminFilesResponse;
    expect(listAfterAccess.total).toBe(0);

    // GC reconciliation purges missing objects without needing access first
    const up2 = (await (
      await v1Upload("manual-r2-delete-gc", { filename: "ghost-gc.txt" })
    ).json()) as V1UploadResponse;
    const key2 = `blobs/${up2.data.sha256.slice(0, 2)}/${up2.data.sha256.slice(2, 4)}/${up2.data.sha256}`;
    await env.BUCKET.delete(key2);

    const gcRes = await runGarbageCollection(env);
    expect(gcRes.missingBlobsPurged).toBe(1);
    expect(gcRes.missingLinksPurged).toBe(1);

    const listAfterGc = (await (
      await apiFetch("/api/admin/files", { headers: ownerHeaders() })
    ).json()) as AdminFilesResponse;
    expect(listAfterGc.total).toBe(0);
  });
});
