import { describe, it, expect, beforeEach } from "vitest";
import { env } from "cloudflare:workers";
import { app } from "../src/worker/index";
import { sha256Hex } from "../src/worker/lib/crypto";
import type {
  AuthStatusResponse,
  DeleteFileResponse,
  FileInfoResponse,
  LinkInfo,
  StorageStats,
  UnlockLinkResponse,
  UploadCompleteResponse,
  UploadInitResponse,
} from "../src/shared/types";
import {
  bytesToBase64Url,
  decryptBlobChunked,
  decryptUtf8Field,
  deriveConvergentKeyAndNonce,
  deriveVaultMasterKey,
  E2EE_VERSION,
  encryptBlobChunked,
  encryptUtf8Field,
  generateRandomFileKey,
  importFileKey,
  type EncryptionMeta,
} from "../src/shared/e2ee";

const PASSCODE = "test-secret-passcode";
const ORIGIN = "https://jself.local";

function apiFetch(path: string, init?: RequestInit) {
  return app.request(`${ORIGIN}${path}`, init, env);
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    Authorization: `Bearer ${PASSCODE}`,
    ...extra,
  };
}

async function uploadFullFile(
  content: string | Uint8Array,
  opts: {
    filename?: string;
    mimeType?: string;
    ttlSeconds?: number | null;
    maxDownloads?: number | null;
  } = {},
) {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const sha256 = await sha256Hex(bytes);

  const initRes = await apiFetch("/api/uploads/init", {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      sha256,
      size: bytes.byteLength,
      filename: opts.filename ?? "hello.txt",
      mimeType: opts.mimeType ?? "text/plain",
      ttlSeconds: opts.ttlSeconds === undefined ? 3600 : opts.ttlSeconds,
      maxDownloads: opts.maxDownloads === undefined ? null : opts.maxDownloads,
    }),
  });
  expect(initRes.status).toBe(200);
  const initData = (await initRes.json()) as UploadInitResponse;

  if (initData.deduplicated) {
    return {
      deduplicated: true as const,
      link: initData.link,
      deleteToken: initData.deleteToken,
      sha256,
      bytes,
    };
  }

  const putRes = await app.request(
    initData.uploadUrl,
    {
      method: "PUT",
      headers: {
        ...initData.headers,
        "Content-Length": String(bytes.byteLength),
      },
      body: bytes,
    },
    env,
  );
  expect(putRes.status).toBe(200);

  const completeRes = await apiFetch("/api/uploads/complete", {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ uploadId: initData.uploadId }),
  });
  expect(completeRes.status).toBe(201);
  const completeData = (await completeRes.json()) as UploadCompleteResponse;

  return {
    deduplicated: false as const,
    link: completeData.link,
    deleteToken: completeData.deleteToken,
    sha256,
    bytes,
  };
}

describe("Jself-files Phase 1 Worker API", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM upload_sessions"),
      env.DB.prepare("DELETE FROM links"),
      env.DB.prepare("DELETE FROM blobs"),
    ]);
  });

  it("returns health and protects private endpoints", async () => {
    const healthRes = await apiFetch("/api/health");
    expect(healthRes.status).toBe(200);

    const statusRes = await apiFetch("/api/auth/status");
    const status = (await statusRes.json()) as AuthStatusResponse;
    expect(status.accessMode).toBe("private");
    expect(status.authenticated).toBe(false);
    expect(status.configured).toBe(true);

    const unauthStats = await apiFetch("/api/stats");
    expect(unauthStats.status).toBe(401);

    const wrongLogin = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: "wrong" }),
    });
    expect(wrongLogin.status).toBe(401);

    const okLogin = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode: PASSCODE }),
    });
    expect(okLogin.status).toBe(200);
    const cookie = okLogin.headers.get("Set-Cookie");
    expect(cookie).toContain("jself_session=");

    const cookieStats = await apiFetch("/api/stats", {
      headers: { Cookie: cookie!.split(";")[0] },
    });
    expect(cookieStats.status).toBe(200);
  });

  it("uploads, verifies checksum, deduplicates, and downloads exact bytes", async () => {
    const payload = "Hello Jself-files! Private deduplicated storage.";

    // 1st upload (new blob)
    const first = await uploadFullFile(payload, {
      filename: "first.txt",
      ttlSeconds: 3600,
    });
    expect(first.deduplicated).toBe(false);

    // 2nd upload (identical bytes, different filename & forever TTL)
    const second = await uploadFullFile(payload, {
      filename: "second-forever.txt",
      ttlSeconds: null,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.link.id).not.toBe(first.link.id);
    expect(second.link.expiresAt).toBeNull();

    // Stats show 1 physical blob, 2 links, savedBytes == payload length
    const statsRes = await apiFetch("/api/stats", { headers: authHeaders() });
    const stats = (await statsRes.json()) as StorageStats;
    expect(stats.totalBlobs).toBe(1);
    expect(stats.totalLinks).toBe(2);
    expect(stats.usedBytes).toBe(first.bytes.byteLength);
    expect(stats.savedBytes).toBe(first.bytes.byteLength);

    // Both links download identical bytes
    const dl1 = await apiFetch(`/d/${first.link.id}/first.txt`);
    expect(dl1.status).toBe(200);
    expect(await dl1.text()).toBe(payload);

    const dl2 = await apiFetch(`/d/${second.link.id}/second-forever.txt`);
    expect(dl2.status).toBe(200);
    expect(await dl2.text()).toBe(payload);
  });

  it("rejects tampered upload whose bytes do not match declared sha256", async () => {
    const declaredBytes = new TextEncoder().encode("original-content");
    const declaredHash = await sha256Hex(declaredBytes);

    const initRes = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256: declaredHash,
        size: declaredBytes.byteLength,
        filename: "tampered.txt",
        mimeType: "text/plain",
        ttlSeconds: 3600,
        maxDownloads: null,
      }),
    });
    const initData = (await initRes.json()) as Extract<
      UploadInitResponse,
      { deduplicated: false }
    >;

    const tamperedBytes = new TextEncoder().encode("tampered-content");
    const putRes = await app.request(
      initData.uploadUrl,
      {
        method: "PUT",
        headers: {
          ...initData.headers,
          "Content-Length": String(tamperedBytes.byteLength),
        },
        body: tamperedBytes,
      },
      env,
    );
    expect(putRes.status).toBe(400);
  });

  it("performs reference-counted deletion and protects with X-Delete-Token", async () => {
    const first = await uploadFullFile("shared-blob-data", {
      filename: "copy1.txt",
    });
    const second = await uploadFullFile("shared-blob-data", {
      filename: "copy2.txt",
    });
    const storageKey = `blobs/${first.sha256.slice(0, 2)}/${first.sha256.slice(2, 4)}/${first.sha256}`;

    // Wrong delete token rejected
    const forbidden = await apiFetch(`/api/files/${first.link.id}`, {
      method: "DELETE",
      headers: { "X-Delete-Token": "wrong-token" },
    });
    expect(forbidden.status).toBe(403);

    // Delete 1st link -> blob must stay alive for 2nd link
    const del1Res = await apiFetch(`/api/files/${first.link.id}`, {
      method: "DELETE",
      headers: { "X-Delete-Token": first.deleteToken },
    });
    expect(del1Res.status).toBe(200);
    const del1 = (await del1Res.json()) as DeleteFileResponse;
    expect(del1.blobReclaimed).toBe(false);
    expect(await env.BUCKET.head(storageKey)).not.toBeNull();

    // 2nd link still works
    const dl2 = await apiFetch(`/d/${second.link.id}`);
    expect(dl2.status).toBe(200);

    // Delete 2nd link -> blob must be reclaimed from R2 immediately
    const del2Res = await apiFetch(`/api/files/${second.link.id}`, {
      method: "DELETE",
      headers: { "X-Delete-Token": second.deleteToken },
    });
    expect(del2Res.status).toBe(200);
    const del2 = (await del2Res.json()) as DeleteFileResponse;
    expect(del2.blobReclaimed).toBe(true);
    expect(await env.BUCKET.head(storageKey)).toBeNull();
  });

  it("enforces burn-after-reading (maxDownloads: 1) without burning on HEAD", async () => {
    const uploaded = await uploadFullFile("one-time-secret", {
      filename: "secret.txt",
      maxDownloads: 1,
    });

    const headRes = await apiFetch(`/d/${uploaded.link.id}`, {
      method: "HEAD",
    });
    expect(headRes.status).toBe(200);

    const metaBefore = (await (
      await apiFetch(`/api/files/${uploaded.link.id}`)
    ).json()) as LinkInfo;
    expect(metaBefore.remainingDownloads).toBe(1);

    // 1st GET consumes the slot
    const get1 = await apiFetch(`/d/${uploaded.link.id}`);
    expect(get1.status).toBe(200);
    expect(await get1.text()).toBe("one-time-secret");

    // 2nd GET and metadata return 410 Gone
    const get2 = await apiFetch(`/d/${uploaded.link.id}`);
    expect(get2.status).toBe(410);

    const metaAfter = await apiFetch(`/api/files/${uploaded.link.id}`);
    expect(metaAfter.status).toBe(410);
  });

  it("serves expired links as 410 Gone", async () => {
    const uploaded = await uploadFullFile("short-lived-file");
    await env.DB.prepare("UPDATE links SET expires_at = ? WHERE id = ?")
      .bind(Math.floor(Date.now() / 1000) - 60, uploaded.link.id)
      .run();

    expect((await apiFetch(`/api/files/${uploaded.link.id}`)).status).toBe(410);
    expect((await apiFetch(`/d/${uploaded.link.id}`)).status).toBe(410);
  });

  it("supports HTTP Range requests and rejects invalid ranges with 416", async () => {
    const uploaded = await uploadFullFile("0123456789ABCDEF");

    const part1 = await apiFetch(`/d/${uploaded.link.id}`, {
      headers: { Range: "bytes=0-4" },
    });
    expect(part1.status).toBe(206);
    expect(part1.headers.get("Content-Range")).toBe("bytes 0-4/16");
    expect(await part1.text()).toBe("01234");

    const part2 = await apiFetch(`/d/${uploaded.link.id}`, {
      headers: { Range: "bytes=10-15" },
    });
    expect(part2.status).toBe(206);
    expect(await part2.text()).toBe("ABCDEF");

    const bad = await apiFetch(`/d/${uploaded.link.id}`, {
      headers: { Range: "bytes=50-60" },
    });
    expect(bad.status).toBe(416);
  });

  it("enforces XSS-safe headers for HTML and SVG uploads even with ?inline=1", async () => {
    const html = await uploadFullFile("<script>alert(1)</script>", {
      filename: "evil.html",
      mimeType: "text/html",
    });
    const res = await apiFetch(`/d/${html.link.id}/evil.html?inline=1`);
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toBe(
      "sandbox; default-src 'none'",
    );
    expect(res.headers.get("Content-Disposition")).toContain("attachment");
  });

  it("enforces MAX_FILE_SIZE_BYTES (413) and MAX_STORAGE_BYTES quota guard (507)", async () => {
    // 1.5 MiB > 1 MiB test limit -> 413
    const tooLargeHash = await sha256Hex("big-file");
    const tooLarge = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256: tooLargeHash,
        size: 1500000,
        filename: "big.bin",
        mimeType: "application/octet-stream",
        ttlSeconds: 3600,
        maxDownloads: null,
      }),
    });
    expect(tooLarge.status).toBe(413);

    // Fill 1 MiB of the 2 MiB test quota
    const chunkA = new Uint8Array(1024 * 1024).fill(65);
    await uploadFullFile(chunkA, { filename: "a.bin" });

    // Fill another 1 MiB -> now at 2 MiB / 2 MiB
    const chunkB = new Uint8Array(1024 * 1024).fill(66);
    await uploadFullFile(chunkB, { filename: "b.bin" });

    // New unique blob -> 507 Quota Exceeded
    const chunkC = new Uint8Array(1024).fill(67);
    const hashC = await sha256Hex(chunkC);
    const overQuota = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256: hashC,
        size: chunkC.byteLength,
        filename: "c.bin",
        mimeType: "application/octet-stream",
        ttlSeconds: 3600,
        maxDownloads: null,
      }),
    });
    expect(overQuota.status).toBe(507);

    // Deduplicated upload of existing chunkA STILL succeeds even at 100% quota!
    const dedupNearQuota = await uploadFullFile(chunkA, {
      filename: "a-copy.bin",
    });
    expect(dedupNearQuota.deduplicated).toBe(true);
  });

  it("protects links with password without burning maxDownloads on wrong password", async () => {
    const bytes = new TextEncoder().encode("password-protected-secret");
    const sha256 = await sha256Hex(bytes);

    const initRes = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256,
        size: bytes.byteLength,
        filename: "secret-doc.txt",
        mimeType: "text/plain",
        ttlSeconds: 3600,
        maxDownloads: 1,
        password: "open-sesame",
      }),
    });
    const initData = (await initRes.json()) as Extract<
      UploadInitResponse,
      { deduplicated: false }
    >;

    const putRes = await app.request(
      initData.uploadUrl,
      {
        method: "PUT",
        headers: {
          ...initData.headers,
          "Content-Length": String(bytes.byteLength),
        },
        body: bytes,
      },
      env,
    );
    expect(putRes.status).toBe(200);

    const completeRes = await apiFetch("/api/uploads/complete", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ uploadId: initData.uploadId }),
    });
    const completeData = (await completeRes.json()) as UploadCompleteResponse;
    const linkId = completeData.link.id;

    // Locked metadata must hide sensitive fields
    const lockedRes = await apiFetch(`/api/files/${linkId}`);
    expect(lockedRes.status).toBe(200);
    const lockedInfo = (await lockedRes.json()) as FileInfoResponse;
    expect(lockedInfo.locked).toBe(true);
    expect("filename" in lockedInfo).toBe(false);
    expect("directUrl" in lockedInfo).toBe(false);

    // Direct download without password returns 401 and does NOT burn download slot
    const unauthDl = await apiFetch(`/d/${linkId}`);
    expect(unauthDl.status).toBe(401);

    // Wrong password returns 401
    const badUnlock = await apiFetch(`/api/files/${linkId}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(badUnlock.status).toBe(401);

    // Valid unlock succeeds and returns unlockToken + full metadata
    const okUnlock = await apiFetch(`/api/files/${linkId}/unlock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "open-sesame" }),
    });
    expect(okUnlock.status).toBe(200);
    const unlockData = (await okUnlock.json()) as UnlockLinkResponse;
    expect(unlockData.link.locked).toBe(false);
    expect(unlockData.link.filename).toBe("secret-doc.txt");
    expect(unlockData.link.remainingDownloads).toBe(1);

    // Download with unlock token succeeds once, then burns (410)
    const dl1 = await apiFetch(
      `/d/${linkId}?unlock=${encodeURIComponent(unlockData.unlockToken)}`,
    );
    expect(dl1.status).toBe(200);
    expect(await dl1.text()).toBe("password-protected-secret");

    const dl2 = await apiFetch(
      `/d/${linkId}?unlock=${encodeURIComponent(unlockData.unlockToken)}`,
    );
    expect(dl2.status).toBe(410);
  });

  it("supports zero-knowledge convergent E2EE with instant deduplication", async () => {
    const plaintext = new TextEncoder().encode("vault-dedup-secret-content");
    const ptHash = await sha256Hex(plaintext);
    const masterKey = await deriveVaultMasterKey("personal-vault-key");
    const { keyBase64Url, cryptoKey, baseNonce } =
      await deriveConvergentKeyAndNonce(masterKey, ptHash);

    const encParts = (
      await encryptBlobChunked(plaintext, {
        cryptoKey,
        baseNonce,
        chunkSize: 1024,
      })
    ).encryptedParts;
    const totalLen = encParts.reduce((s, p) => s + p.byteLength, 0);
    const ciphertext = new Uint8Array(totalLen);
    let offset = 0;
    for (const p of encParts) {
      ciphertext.set(p, offset);
      offset += p.byteLength;
    }
    const ctHash = await sha256Hex(ciphertext);

    const meta1: EncryptionMeta = {
      v: E2EE_VERSION,
      alg: "AES-256-GCM",
      chunkSize: 1024,
      baseNonce: bytesToBase64Url(baseNonce),
      originalSize: plaintext.byteLength,
      encryptedFilename: await encryptUtf8Field(
        cryptoKey,
        "notes-v1.txt",
        "filename",
      ),
      encryptedMimeType: await encryptUtf8Field(
        cryptoKey,
        "text/plain",
        "mimeType",
      ),
    };

    // 1st convergent E2EE upload -> stores ciphertext
    const init1Res = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256: ctHash,
        size: ciphertext.byteLength,
        filename: "ignored.txt",
        mimeType: "text/plain",
        ttlSeconds: 3600,
        maxDownloads: null,
        encryptionMode: "e2ee_convergent",
        encryptionMeta: meta1,
      }),
    });
    const init1 = (await init1Res.json()) as Extract<
      UploadInitResponse,
      { deduplicated: false }
    >;
    expect(init1.deduplicated).toBe(false);

    await app.request(
      init1.uploadUrl,
      {
        method: "PUT",
        headers: {
          ...init1.headers,
          "Content-Length": String(ciphertext.byteLength),
        },
        body: ciphertext,
      },
      env,
    );
    const complete1 = (await (
      await apiFetch("/api/uploads/complete", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ uploadId: init1.uploadId }),
      })
    ).json()) as UploadCompleteResponse;
    expect(complete1.link.filename).toBe("encrypted.bin");

    // 2nd upload of same file with different encrypted filename -> DEDUPLICATED!
    const meta2: EncryptionMeta = {
      ...meta1,
      encryptedFilename: await encryptUtf8Field(
        cryptoKey,
        "notes-v2-renamed.txt",
        "filename",
      ),
    };
    const init2 = (await (
      await apiFetch("/api/uploads/init", {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          sha256: ctHash,
          size: ciphertext.byteLength,
          filename: "ignored-2.txt",
          mimeType: "text/plain",
          ttlSeconds: null,
          maxDownloads: null,
          encryptionMode: "e2ee_convergent",
          encryptionMeta: meta2,
        }),
      })
    ).json()) as UploadInitResponse;
    expect(init2.deduplicated).toBe(true);

    // Download & decrypt 2nd link using only the fragment key
    const dl = await apiFetch(`/d/${init2.deduplicated ? init2.link.id : ""}`);
    expect(dl.status).toBe(200);
    const downloadedCt = new Uint8Array(await dl.arrayBuffer());
    const importedKey = await importFileKey(keyBase64Url);
    const decryptedParts = await decryptBlobChunked(downloadedCt, {
      cryptoKey: importedKey,
      meta: meta2,
    });
    expect(new TextDecoder().decode(decryptedParts[0])).toBe(
      "vault-dedup-secret-content",
    );
    expect(
      await decryptUtf8Field(
        importedKey,
        meta2.encryptedFilename!,
        "filename",
      ),
    ).toBe("notes-v2-renamed.txt");
  });

  it("finalizes atomically via PUT ?finalize=1 with 48h TTL and hides pending blobs from stats", async () => {
    const bytes = new TextEncoder().encode("atomic-finalize-48h");
    const sha256 = await sha256Hex(bytes);

    const initRes = await apiFetch("/api/uploads/init", {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        sha256,
        size: bytes.byteLength,
        filename: "jditherkit.txt",
        mimeType: "text/plain",
        ttlSeconds: 48 * 60 * 60, // 48h = 172800s
        maxDownloads: null,
      }),
    });
    expect(initRes.status).toBe(200);
    const initData = (await initRes.json()) as Extract<
      UploadInitResponse,
      { deduplicated: false }
    >;

    // Pending blob must NOT inflate displayed usedBytes
    const statsPending = (await (
      await apiFetch("/api/stats", { headers: authHeaders() })
    ).json()) as StorageStats;
    expect(statsPending.usedBytes).toBe(0);
    expect(statsPending.totalBlobs).toBe(0);

    // PUT with ?finalize=1 creates link & marks blob ready in one request
    const putRes = await app.request(
      `${initData.uploadUrl}&finalize=1`,
      {
        method: "PUT",
        headers: {
          ...initData.headers,
          "Content-Length": String(bytes.byteLength),
        },
        body: bytes,
      },
      env,
    );
    expect(putRes.status).toBe(201);
    const done = (await putRes.json()) as UploadCompleteResponse;
    expect(done.link.filename).toBe("jditherkit.txt");
    expect(done.link.expiresAt).not.toBeNull();

    // Immediately visible in /api/files/:id, /d/:id, and /api/stats
    const statsReady = (await (
      await apiFetch("/api/stats", { headers: authHeaders() })
    ).json()) as StorageStats;
    expect(statsReady.usedBytes).toBe(bytes.byteLength);
    expect(statsReady.totalBlobs).toBe(1);
    expect(statsReady.totalLinks).toBe(1);

    const dl = await apiFetch(`/d/${done.link.id}`);
    expect(dl.status).toBe(200);
    expect(await dl.text()).toBe("atomic-finalize-48h");
  });
});
