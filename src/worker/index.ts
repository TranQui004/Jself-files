import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";
import { createSHA256 } from "hash-wasm";
import {
  expectedEncryptedSize,
  validateEncryptionMeta,
  type EncryptionMeta,
} from "../shared/e2ee";
import type {
  AdminFileFilter,
  AdminFilesResponse,
  AdminLinkItem,
  AdminPatchFileRequest,
  ApiKeySummary,
  AuthStatusResponse,
  CreateApiKeyResponse,
  DeleteFileResponse,
  EncryptionMode,
  LinkInfo,
  LockedLinkInfo,
  UnlockLinkResponse,
  UploadCompleteRequest,
  UploadCompleteResponse,
  UploadInitRequest,
  UploadInitResponse,
  V1UploadResponse,
} from "../shared/types";
import { D1Repository } from "./db/d1";
import {
  clearSessionCookie,
  createLinkUnlockToken,
  createSessionToken,
  createUploadStreamToken,
  getAccessMode,
  getSigningSecret,
  isAuthConfigured,
  isRequestAuthenticated,
  LINK_UNLOCK_TTL_SECONDS,
  linkUnlockCookieName,
  requireOwnerAuth,
  requireUploadAuth,
  setLinkUnlockCookie,
  setSessionCookie,
  verifyLinkUnlockToken,
  verifyUploadStreamToken,
} from "./lib/auth";
import {
  bytesToHex,
  hashPassword,
  randomId,
  randomToken,
  sha256Hex,
  timingSafeEqualStr,
  verifyPassword,
} from "./lib/crypto";
import {
  buildRateLimitKey,
  checkRateLimit,
  clearRateLimit,
  getClientIp,
  recordRateLimitFailure,
} from "./lib/ratelimit";
import { runGarbageCollection } from "./services/gc";
import {
  buildDownloadHeaders,
  isInlineSafe,
  normalizeMimeType,
  parseRangeHeader,
  sanitizeFilename,
} from "./lib/headers";
import { blobStorageKey, R2BlobStorage } from "./storage/r2";
import type { LinkWithBlobRecord, WorkerEnv } from "./types";

const SHA256_REGEX = /^[a-f0-9]{64}$/;
const UPLOAD_SESSION_TTL_SECONDS = 15 * 60; // 15 minutes
const MAX_TTL_SECONDS = 365 * 24 * 60 * 60; // 1 year
const MIN_TTL_SECONDS = 60; // 1 minute

const app = new Hono<{ Bindings: WorkerEnv }>();

function getLimits(env: WorkerEnv): {
  maxFileSizeBytes: number;
  maxStorageBytes: number;
} {
  const maxFileSizeBytes = Number(env.MAX_FILE_SIZE_BYTES) || 100 * 1024 * 1024;
  const maxStorageBytes = Number(env.MAX_STORAGE_BYTES) || 9_000_000_000;
  return { maxFileSizeBytes, maxStorageBytes };
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function parseEncryptionMeta(raw: string | null): EncryptionMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return validateEncryptionMeta(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function toLinkInfo(
  origin: string,
  row: LinkWithBlobRecord,
): LinkInfo {
  const remainingDownloads =
    row.max_downloads === null
      ? null
      : Math.max(0, row.max_downloads - row.download_count);

  const encodedName = encodeURIComponent(row.filename);
  const encryptionMeta = parseEncryptionMeta(row.encryption_meta);
  return {
    id: row.id,
    locked: false,
    passwordProtected: row.password_hash !== null,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    sha256: row.blob_hash,
    encryptionMode: row.encryption_mode,
    encryptionMeta,
    maxDownloads: row.max_downloads,
    downloadCount: row.download_count,
    remainingDownloads,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    shareUrl: `${origin}/f/${row.id}`,
    directUrl: `${origin}/d/${row.id}/${encodedName}`,
    inlineSafe:
      row.encryption_mode === "none" &&
      isInlineSafe(row.mime_type, row.filename),
  };
}

function toLockedLinkInfo(row: LinkWithBlobRecord): LockedLinkInfo {
  const remainingDownloads =
    row.max_downloads === null
      ? null
      : Math.max(0, row.max_downloads - row.download_count);
  return {
    id: row.id,
    locked: true,
    passwordProtected: true,
    encryptionMode: row.encryption_mode,
    maxDownloads: row.max_downloads,
    downloadCount: row.download_count,
    remainingDownloads,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

async function isLinkUnlocked(
  c: Context<{ Bindings: WorkerEnv }>,
  row: LinkWithBlobRecord,
): Promise<boolean> {
  if (!row.password_hash) return true;

  const queryToken = c.req.query("unlock");
  if (
    queryToken &&
    (await verifyLinkUnlockToken(c.env, row.id, queryToken, row.password_hash))
  ) {
    return true;
  }

  const cookieToken = getCookie(c, linkUnlockCookieName(row.id));
  if (
    cookieToken &&
    (await verifyLinkUnlockToken(c.env, row.id, cookieToken, row.password_hash))
  ) {
    return true;
  }

  return false;
}

function isLinkActive(row: LinkWithBlobRecord, nowSec: number): boolean {
  if (row.blob_status !== "ready") return false;
  if (row.expires_at !== null && row.expires_at <= nowSec) return false;
  if (row.max_downloads !== null && row.download_count >= row.max_downloads) {
    return false;
  }
  return true;
}

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      message: "unhandled worker error",
      error: err.message,
      path: new URL(c.req.url).pathname,
    }),
  );
  return c.json(
    { error: "Internal server error", code: "INTERNAL_ERROR" },
    500,
  );
});

const AUTH_RATE_LIMIT_MAX = 10;
const AUTH_RATE_LIMIT_WINDOW_SECONDS = 15 * 60; // 15 minutes

// Explicit 404 for dotfile / secret scanner probes (/.env, /.git, /.dev.vars)
app.all("/.env*", (c) =>
  c.text("Not Found", 404, { "Cache-Control": "no-store" }),
);
app.all("/.git*", (c) =>
  c.text("Not Found", 404, { "Cache-Control": "no-store" }),
);
app.all("/.dev.vars", (c) =>
  c.text("Not Found", 404, { "Cache-Control": "no-store" }),
);

// Security headers & defense-in-depth CSRF Origin check for /api/*
app.use("/api/*", async (c, next) => {
  const method = c.req.method.toUpperCase();
  const isStateChanging =
    method === "POST" ||
    method === "PUT" ||
    method === "PATCH" ||
    method === "DELETE";

  if (isStateChanging) {
    const originHeader = c.req.header("Origin");
    const hasExplicitTokenAuth = Boolean(
      c.req.header("Authorization") ||
        c.req.header("X-Passcode") ||
        c.req.header("X-API-Key") ||
        c.req.header("X-Delete-Token") ||
        c.req.query("token"),
    );

    if (originHeader && !hasExplicitTokenAuth) {
      const expectedOrigin = new URL(c.req.url).origin;
      if (originHeader !== expectedOrigin) {
        return c.json(
          {
            error: "Cross-origin state-changing request rejected.",
            code: "CSRF_ORIGIN_MISMATCH",
          },
          403,
        );
      }
    }
  }

  await next();

  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  if (!c.res.headers.has("Cache-Control")) {
    c.header("Cache-Control", "no-store");
  }
});

// ---------------------------------------------------------------------------
// Health & Auth
// ---------------------------------------------------------------------------

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    app: c.env.APP_NAME || "Jself-files",
    timestamp: nowSeconds(),
  });
});

app.get("/api/auth/status", async (c) => {
  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const body: AuthStatusResponse = {
    appName: c.env.APP_NAME || "Jself-files",
    accessMode: getAccessMode(c.env),
    authenticated: await isRequestAuthenticated(c),
    configured: isAuthConfigured(c.env),
    maxFileSizeBytes,
    maxStorageBytes,
  };
  return c.json(body);
});

app.post("/api/auth/login", async (c) => {
  if (getAccessMode(c.env) === "public") {
    return c.json({ authenticated: true });
  }

  if (!isAuthConfigured(c.env)) {
    return c.json(
      {
        error: "OWNER_PASSCODE is not configured on the server.",
        code: "AUTH_NOT_CONFIGURED",
      },
      503,
    );
  }

  const nowSec = nowSeconds();
  const ip = getClientIp(c.req.raw);
  const pepper = (await getSigningSecret(c.env)) ?? "";
  const bucketKey = await buildRateLimitKey("login", ip, "", pepper);
  const rl = await checkRateLimit(
    c.env.DB,
    bucketKey,
    AUTH_RATE_LIMIT_MAX,
    nowSec,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json(
      {
        error: "Too many failed login attempts. Try again later.",
        code: "RATE_LIMITED",
      },
      429,
    );
  }

  let passcode = "";
  try {
    const body = await c.req.json<{ passcode?: unknown }>();
    if (typeof body.passcode === "string") {
      passcode = body.passcode;
    }
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  const expected = c.env.OWNER_PASSCODE ?? "";
  if (!passcode || !(await timingSafeEqualStr(passcode, expected))) {
    await recordRateLimitFailure(
      c.env.DB,
      bucketKey,
      AUTH_RATE_LIMIT_WINDOW_SECONDS,
      nowSec,
    );
    return c.json({ error: "Invalid passcode.", code: "INVALID_PASSCODE" }, 401);
  }

  await clearRateLimit(c.env.DB, bucketKey);
  const token = await createSessionToken(c.env);
  setSessionCookie(c, token);
  return c.json({ authenticated: true });
});

app.post("/api/auth/logout", (c) => {
  clearSessionCookie(c);
  return c.json({ authenticated: false });
});

// ---------------------------------------------------------------------------
// Protected Stats
// ---------------------------------------------------------------------------

app.get("/api/stats", requireUploadAuth, async (c) => {
  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const repo = new D1Repository(c.env.DB);
  const stats = await repo.getStorageStats(
    nowSeconds(),
    maxStorageBytes,
    maxFileSizeBytes,
  );
  return c.json(stats);
});

// ---------------------------------------------------------------------------
// Upload Phase 1: Init (with instant client-side SHA-256 deduplication)
// ---------------------------------------------------------------------------

app.post("/api/uploads/init", requireUploadAuth, async (c) => {
  let payload: UploadInitRequest;
  try {
    payload = await c.req.json<UploadInitRequest>();
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  const sha256 =
    typeof payload.sha256 === "string" ? payload.sha256.toLowerCase().trim() : "";
  if (!SHA256_REGEX.test(sha256)) {
    return c.json(
      { error: "sha256 must be a 64-character lowercase hex string.", code: "INVALID_HASH" },
      400,
    );
  }

  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const size = Number(payload.size);
  if (!Number.isInteger(size) || size <= 0) {
    return c.json(
      { error: "size must be a positive integer byte count.", code: "INVALID_SIZE" },
      400,
    );
  }
  if (size > maxFileSizeBytes) {
    return c.json(
      {
        error: `File exceeds maximum allowed size (${maxFileSizeBytes} bytes).`,
        code: "FILE_TOO_LARGE",
      },
      413,
    );
  }

  const encryptionMode: EncryptionMode =
    payload.encryptionMode === "e2ee_random" ||
    payload.encryptionMode === "e2ee_convergent"
      ? payload.encryptionMode
      : "none";

  let encryptionMetaJson: string | null = null;
  let filename = sanitizeFilename(
    typeof payload.filename === "string" ? payload.filename : "file.bin",
  );
  let mimeType = normalizeMimeType(
    typeof payload.mimeType === "string" ? payload.mimeType : undefined,
  );

  if (encryptionMode !== "none") {
    if (!validateEncryptionMeta(payload.encryptionMeta)) {
      return c.json(
        {
          error: "Valid encryptionMeta is required for E2EE uploads.",
          code: "INVALID_ENCRYPTION_META",
        },
        400,
      );
    }
    const expectedSize = expectedEncryptedSize(
      payload.encryptionMeta.originalSize,
      payload.encryptionMeta.chunkSize,
    );
    if (size !== expectedSize) {
      return c.json(
        {
          error: `Encrypted size mismatch (expected ${expectedSize} bytes).`,
          code: "INVALID_ENCRYPTED_SIZE",
        },
        400,
      );
    }
    encryptionMetaJson = JSON.stringify(payload.encryptionMeta);
    if (encryptionMetaJson.length > 4096) {
      return c.json(
        { error: "encryptionMeta is too large.", code: "INVALID_ENCRYPTION_META" },
        400,
      );
    }
    // Zero-knowledge: never persist plaintext filenames or MIME types for E2EE uploads
    filename = "encrypted.bin";
    mimeType = "application/octet-stream";
  }

  let passwordHash: string | null = null;
  if (typeof payload.password === "string" && payload.password.length > 0) {
    if (payload.password.length > 128) {
      return c.json(
        {
          error: "Link password must be 128 characters or fewer.",
          code: "INVALID_PASSWORD",
        },
        400,
      );
    }
    passwordHash = await hashPassword(payload.password);
  }

  let ttlSeconds: number | null = null;
  if (payload.ttlSeconds !== null && payload.ttlSeconds !== undefined) {
    const parsedTtl = Number(payload.ttlSeconds);
    if (
      !Number.isInteger(parsedTtl) ||
      parsedTtl < MIN_TTL_SECONDS ||
      parsedTtl > MAX_TTL_SECONDS
    ) {
      return c.json(
        {
          error: `ttlSeconds must be null or between ${MIN_TTL_SECONDS} and ${MAX_TTL_SECONDS}.`,
          code: "INVALID_TTL",
        },
        400,
      );
    }
    ttlSeconds = parsedTtl;
  }

  let maxDownloads: number | null = null;
  if (payload.maxDownloads !== null && payload.maxDownloads !== undefined) {
    const parsedMax = Number(payload.maxDownloads);
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 100000) {
      return c.json(
        {
          error: "maxDownloads must be null or an integer >= 1.",
          code: "INVALID_MAX_DOWNLOADS",
        },
        400,
      );
    }
    maxDownloads = parsedMax;
  }

  const nowSec = nowSeconds();
  const repo = new D1Repository(c.env.DB);
  const storage = new R2BlobStorage(c.env);
  const origin = new URL(c.req.url).origin;

  // Check for existing ready blob (Instant Dedup; never cross-dedup across encryption modes)
  const existingBlob = await repo.getBlob(sha256);
  if (
    existingBlob &&
    existingBlob.status === "ready" &&
    existingBlob.encryption_mode === encryptionMode
  ) {
    const head = await storage.head(existingBlob.storage_key);
    if (head && head.size === existingBlob.size_bytes) {
      const linkId = randomId(10);
      const deleteToken = randomToken(24);
      const deleteTokenHash = await sha256Hex(deleteToken);
      const expiresAt = ttlSeconds === null ? null : nowSec + ttlSeconds;

      await repo.clearBlobOrphaned(sha256);
      await repo.createLink({
        id: linkId,
        blob_hash: sha256,
        filename,
        mime_type: mimeType,
        encryption_meta: encryptionMetaJson,
        password_hash: passwordHash,
        max_downloads: maxDownloads,
        download_count: 0,
        expires_at: expiresAt,
        delete_token_hash: deleteTokenHash,
        created_at: nowSec,
      });

      const created = await repo.getLinkWithBlob(linkId);
      if (!created) {
        return c.json(
          { error: "Failed to create deduplicated link.", code: "DB_ERROR" },
          500,
        );
      }

      const body: UploadInitResponse = {
        deduplicated: true,
        link: toLinkInfo(origin, created),
        deleteToken,
      };
      return c.json(body, 200);
    }
  }

  // Strict Quota Guard: blocks any new physical blob once at/over MAX_STORAGE_BYTES
  const reservedBytes = await repo.getQuotaReservedBytes();
  if (!existingBlob && (reservedBytes >= maxStorageBytes || reservedBytes + size > maxStorageBytes)) {
    return c.json(
      {
        error: "Storage quota exceeded. Delete old files to free space.",
        code: "QUOTA_EXCEEDED",
      },
      507,
    );
  }

  const storageKey = blobStorageKey(sha256);
  await repo.upsertPendingBlob({
    hash: sha256,
    storageKey,
    sizeBytes: size,
    encryptionMode,
    nowSec,
  });

  // Post-insert check to close concurrent-upload race window
  if (!existingBlob) {
    const postReserved = await repo.getQuotaReservedBytes();
    if (postReserved > maxStorageBytes) {
      await repo.deletePendingBlobIfUnused(sha256);
      return c.json(
        {
          error: "Storage quota exceeded. Delete old files to free space.",
          code: "QUOTA_EXCEEDED",
        },
        507,
      );
    }
  }

  const uploadId = randomId(16);
  const sessionExpiresAt = nowSec + UPLOAD_SESSION_TTL_SECONDS;
  await repo.createUploadSession({
    id: uploadId,
    blob_hash: sha256,
    filename,
    mime_type: mimeType,
    size_bytes: size,
    ttl_seconds: ttlSeconds,
    max_downloads: maxDownloads,
    encryption_mode: encryptionMode,
    encryption_meta: encryptionMetaJson,
    password_hash: passwordHash,
    expires_at: sessionExpiresAt,
    created_at: nowSec,
  });

  // Prefer direct browser -> R2 Presigned PUT when configured
  const presigned = await storage.createPresignedPutUrl(storageKey, {
    sizeBytes: size,
    contentType: mimeType,
    expiresInSeconds: UPLOAD_SESSION_TTL_SECONDS,
  });

  if (presigned) {
    const body: UploadInitResponse = {
      deduplicated: false,
      uploadId,
      transport: "presigned_r2",
      uploadUrl: presigned.url,
      headers: presigned.headers,
      expiresAt: presigned.expiresAt,
    };
    return c.json(body, 200);
  }

  // Zero-config fallback: authenticated Worker streaming PUT directly to R2
  const streamToken = await createUploadStreamToken(
    c.env,
    uploadId,
    sessionExpiresAt,
  );
  const body: UploadInitResponse = {
    deduplicated: false,
    uploadId,
    transport: "worker_stream",
    uploadUrl: `${origin}/api/uploads/blob/${uploadId}?token=${encodeURIComponent(streamToken)}`,
    headers: {
      "Content-Type": mimeType,
    },
    expiresAt: sessionExpiresAt,
  };
  return c.json(body, 200);
});

// ---------------------------------------------------------------------------
// Upload Stream Endpoint (when R2 S3 presigned URLs are not configured)
// ---------------------------------------------------------------------------

async function finalizeUploadSession(
  repo: D1Repository,
  session: {
    id: string;
    blob_hash: string;
    filename: string;
    mime_type: string;
    ttl_seconds: number | null;
    max_downloads: number | null;
    encryption_meta: string | null;
    password_hash: string | null;
  },
  origin: string,
  nowSec: number,
): Promise<UploadCompleteResponse | null> {
  await repo.markBlobReady(session.blob_hash);

  const linkId = randomId(10);
  const deleteToken = randomToken(24);
  const deleteTokenHash = await sha256Hex(deleteToken);
  const expiresAt =
    session.ttl_seconds === null ? null : nowSec + session.ttl_seconds;

  await repo.createLink({
    id: linkId,
    blob_hash: session.blob_hash,
    filename: session.filename,
    mime_type: session.mime_type,
    encryption_meta: session.encryption_meta,
    password_hash: session.password_hash,
    max_downloads: session.max_downloads,
    download_count: 0,
    expires_at: expiresAt,
    delete_token_hash: deleteTokenHash,
    created_at: nowSec,
  });

  await repo.deleteUploadSession(session.id);

  const created = await repo.getLinkWithBlob(linkId);
  if (!created) return null;

  return {
    deduplicated: false,
    link: toLinkInfo(origin, created),
    deleteToken,
  };
}

app.put("/api/uploads/blob/:uploadId", async (c) => {
  const uploadId = c.req.param("uploadId");
  const token = c.req.query("token");
  const shouldFinalize = c.req.query("finalize") === "1";

  const validToken = await verifyUploadStreamToken(c.env, uploadId, token);
  if (!validToken) {
    return c.json(
      { error: "Invalid or expired upload token.", code: "INVALID_TOKEN" },
      401,
    );
  }

  const repo = new D1Repository(c.env.DB);
  const session = await repo.getUploadSession(uploadId);
  const nowSec = nowSeconds();
  if (!session || session.expires_at <= nowSec) {
    return c.json(
      { error: "Upload session not found or expired.", code: "SESSION_EXPIRED" },
      404,
    );
  }

  const contentLengthHeader = c.req.header("Content-Length");
  if (contentLengthHeader !== undefined) {
    const contentLength = Number(contentLengthHeader);
    if (!Number.isInteger(contentLength) || contentLength !== session.size_bytes) {
      return c.json(
        {
          error: `Content-Length mismatch. Expected ${session.size_bytes} bytes.`,
          code: "SIZE_MISMATCH",
        },
        400,
      );
    }
  }

  if (!c.req.raw.body) {
    return c.json(
      { error: "Missing request body.", code: "EMPTY_BODY" },
      400,
    );
  }

  const storage = new R2BlobStorage(c.env);
  const storageKey = blobStorageKey(session.blob_hash);
  const { maxStorageBytes } = getLimits(c.env);
  const reservedBytes = await repo.getQuotaReservedBytes();
  if (reservedBytes > maxStorageBytes) {
    return c.json(
      {
        error: "Storage quota exceeded. Delete old files to free space.",
        code: "QUOTA_EXCEEDED",
      },
      507,
    );
  }

  try {
    await storage.putStream(storageKey, c.req.raw.body, {
      sizeBytes: session.size_bytes,
      sha256Hex: session.blob_hash,
      contentType: session.mime_type,
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        message: "stream upload verification failed",
        uploadId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    return c.json(
      {
        error: "Uploaded data failed size or SHA-256 integrity verification.",
        code: "INTEGRITY_FAILED",
      },
      400,
    );
  }

  if (shouldFinalize) {
    const finalized = await finalizeUploadSession(
      repo,
      session,
      new URL(c.req.url).origin,
      nowSec,
    );
    if (!finalized) {
      return c.json(
        { error: "Failed to finalize uploaded file.", code: "DB_ERROR" },
        500,
      );
    }
    return c.json(finalized, 201);
  }

  return c.json({ uploaded: true }, 200);
});

// ---------------------------------------------------------------------------
// Upload Phase 2: Complete
// ---------------------------------------------------------------------------

app.post("/api/uploads/complete", requireUploadAuth, async (c) => {
  let payload: UploadCompleteRequest;
  try {
    payload = await c.req.json<UploadCompleteRequest>();
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  const uploadId =
    typeof payload.uploadId === "string" ? payload.uploadId.trim() : "";
  if (!uploadId) {
    return c.json(
      { error: "uploadId is required.", code: "BAD_REQUEST" },
      400,
    );
  }

  const repo = new D1Repository(c.env.DB);
  const session = await repo.getUploadSession(uploadId);
  const nowSec = nowSeconds();
  if (!session || session.expires_at <= nowSec) {
    return c.json(
      { error: "Upload session not found or expired.", code: "SESSION_EXPIRED" },
      404,
    );
  }

  const storage = new R2BlobStorage(c.env);
  const storageKey = blobStorageKey(session.blob_hash);
  const { maxStorageBytes } = getLimits(c.env);
  const reservedBytes = await repo.getQuotaReservedBytes();
  if (reservedBytes > maxStorageBytes) {
    return c.json(
      {
        error: "Storage quota exceeded. Delete old files to free space.",
        code: "QUOTA_EXCEEDED",
      },
      507,
    );
  }
  const head = await storage.head(storageKey);

  if (!head || head.size !== session.size_bytes) {
    return c.json(
      {
        error: "Uploaded object is missing or size does not match session.",
        code: "OBJECT_NOT_READY",
      },
      400,
    );
  }

  const origin = new URL(c.req.url).origin;
  const finalized = await finalizeUploadSession(repo, session, origin, nowSec);
  if (!finalized) {
    return c.json(
      { error: "Failed to load created link.", code: "DB_ERROR" },
      500,
    );
  }
  return c.json(finalized, 201);
});

// ---------------------------------------------------------------------------
// File Metadata & Deletion
// ---------------------------------------------------------------------------

app.get("/api/files/:id", async (c) => {
  const id = c.req.param("id");
  const repo = new D1Repository(c.env.DB);
  const row = await repo.getLinkWithBlob(id);
  if (!row) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }

  if (!isLinkActive(row, nowSeconds())) {
    return c.json(
      { error: "This file has expired or reached its download limit.", code: "GONE" },
      410,
    );
  }

  // Self-heal D1 if the underlying object was deleted directly from R2/storage
  const storage = new R2BlobStorage(c.env);
  const head = await storage.head(row.storage_key);
  if (!head) {
    await repo.purgeMissingBlobs([row.blob_hash]);
    return c.json(
      { error: "This file was removed from storage.", code: "GONE" },
      410,
    );
  }

  if (row.password_hash !== null && !(await isLinkUnlocked(c, row))) {
    return c.json(toLockedLinkInfo(row));
  }

  const origin = new URL(c.req.url).origin;
  return c.json(toLinkInfo(origin, row));
});

app.post("/api/files/:id/unlock", async (c) => {
  const id = c.req.param("id");
  const nowSec = nowSeconds();
  const repo = new D1Repository(c.env.DB);
  const row = await repo.getLinkWithBlob(id);
  if (!row) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }
  if (!isLinkActive(row, nowSec)) {
    return c.json(
      { error: "This file has expired or reached its download limit.", code: "GONE" },
      410,
    );
  }

  const origin = new URL(c.req.url).origin;
  if (!row.password_hash) {
    const body: UnlockLinkResponse = {
      unlocked: true,
      unlockToken: "",
      link: toLinkInfo(origin, row),
    };
    return c.json(body, 200);
  }

  const ip = getClientIp(c.req.raw);
  const pepper = (await getSigningSecret(c.env)) ?? "";
  const bucketKey = await buildRateLimitKey("unlock", ip, id, pepper);
  const rl = await checkRateLimit(
    c.env.DB,
    bucketKey,
    AUTH_RATE_LIMIT_MAX,
    nowSec,
  );
  if (!rl.allowed) {
    c.header("Retry-After", String(rl.retryAfterSeconds));
    return c.json(
      {
        error: "Too many failed password attempts. Try again later.",
        code: "RATE_LIMITED",
      },
      429,
    );
  }

  let password = "";
  try {
    const parsed = await c.req.json<{ password?: unknown }>();
    if (typeof parsed.password === "string") {
      password = parsed.password;
    }
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  if (!password || !(await verifyPassword(password, row.password_hash))) {
    await recordRateLimitFailure(
      c.env.DB,
      bucketKey,
      AUTH_RATE_LIMIT_WINDOW_SECONDS,
      nowSec,
    );
    return c.json(
      { error: "Incorrect password.", code: "INVALID_PASSWORD" },
      401,
    );
  }

  await clearRateLimit(c.env.DB, bucketKey);
  const expiresAt = nowSec + LINK_UNLOCK_TTL_SECONDS;
  const unlockToken = await createLinkUnlockToken(
    c.env,
    id,
    expiresAt,
    row.password_hash,
  );
  setLinkUnlockCookie(c, id, unlockToken);

  const body: UnlockLinkResponse = {
    unlocked: true,
    unlockToken,
    link: toLinkInfo(origin, row),
  };
  return c.json(body, 200);
});

app.delete("/api/files/:id", async (c) => {
  const id = c.req.param("id");
  const repo = new D1Repository(c.env.DB);
  const row = await repo.getLinkWithBlob(id);
  if (!row) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }

  const deleteToken = c.req.header("X-Delete-Token");
  let authorized = false;

  if (deleteToken) {
    const providedHash = await sha256Hex(deleteToken);
    if (await timingSafeEqualStr(providedHash, row.delete_token_hash)) {
      authorized = true;
    }
  }

  if (!authorized && (await isRequestAuthenticated(c))) {
    authorized = true;
  }

  if (!authorized) {
    return c.json(
      { error: "Valid X-Delete-Token or owner authentication required.", code: "FORBIDDEN" },
      403,
    );
  }

  const result = await repo.deleteLinkAndReclaimBlobIfUnused(id);
  let blobReclaimed = false;
  if (result.storageKeyToDelete) {
    const storage = new R2BlobStorage(c.env);
    await storage.delete(result.storageKeyToDelete);
    blobReclaimed = true;
  }

  const body: DeleteFileResponse = {
    deleted: true,
    blobReclaimed,
  };
  return c.json(body, 200);
});

// ---------------------------------------------------------------------------
// Direct Download & Range Streaming (/d/:id and /d/:id/:filename)
// ---------------------------------------------------------------------------

async function handleDownload(
  c: Context<{ Bindings: WorkerEnv }>,
): Promise<Response> {
  const id = c.req.param("id");
  if (!id) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }
  const nowSec = nowSeconds();
  const repo = new D1Repository(c.env.DB);
  const row = await repo.getLinkWithBlob(id);

  if (!row) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }
  if (!isLinkActive(row, nowSec)) {
    return c.json(
      { error: "This file has expired or reached its download limit.", code: "GONE" },
      410,
    );
  }

  // Always check password unlock BEFORE consuming a download slot.
  if (row.password_hash !== null && !(await isLinkUnlocked(c, row))) {
    return c.json(
      { error: "Password required to access this file.", code: "PASSWORD_REQUIRED" },
      401,
    );
  }

  const rangeHeader = c.req.header("Range");
  const parsedRange = parseRangeHeader(rangeHeader, row.size_bytes);
  if (parsedRange === "invalid") {
    return new Response("Range Not Satisfiable", {
      status: 416,
      headers: {
        "Content-Range": `bytes */${row.size_bytes}`,
      },
    });
  }

  const isHead = c.req.method === "HEAD";
  const wantsInline = c.req.query("inline") === "1";
  const isInitialGet = !isHead && (parsedRange === null || parsedRange.start === 0);
  const isPrivateCache =
    row.max_downloads !== null || row.password_hash !== null;

  if (isInitialGet) {
    const consumed = await repo.consumeDownloadSlot(id, nowSec);
    if (!consumed) {
      return c.json(
        { error: "This file has expired or reached its download limit.", code: "GONE" },
        410,
      );
    }
  }

  const storage = new R2BlobStorage(c.env);
  if (isHead) {
    const head = await storage.head(row.storage_key);
    if (!head) {
      await repo.purgeMissingBlobs([row.blob_hash]);
      return c.json(
        { error: "This file was removed from storage.", code: "GONE" },
        410,
      );
    }
    const headers = buildDownloadHeaders({
      filename: row.filename,
      mimeType: row.mime_type,
      etag: head.etag,
      wantsInline: row.encryption_mode === "none" && wantsInline,
      isLimitedDownloads: isPrivateCache,
    });
    headers.set("Content-Length", String(head.size));
    return new Response(null, { status: 200, headers });
  }

  const obj = await storage.get(
    row.storage_key,
    parsedRange ? { offset: parsedRange.offset, length: parsedRange.length } : undefined,
  );
  if (!obj) {
    await repo.purgeMissingBlobs([row.blob_hash]);
    return c.json(
      { error: "This file was removed from storage.", code: "GONE" },
      410,
    );
  }

  const headers = buildDownloadHeaders({
    filename: row.filename,
    mimeType: row.mime_type,
    etag: obj.etag,
    wantsInline: row.encryption_mode === "none" && wantsInline,
    isLimitedDownloads: isPrivateCache,
  });

  if (parsedRange) {
    headers.set(
      "Content-Range",
      `bytes ${parsedRange.start}-${parsedRange.end}/${row.size_bytes}`,
    );
    headers.set("Content-Length", String(parsedRange.length));
    return new Response(obj.body, { status: 206, headers });
  }

  headers.set("Content-Length", String(row.size_bytes));
  return new Response(obj.body, { status: 200, headers });
}

app.on(["GET", "HEAD"], "/d/:id", (c) => handleDownload(c));
app.on(["GET", "HEAD"], "/d/:id/:filename", (c) => handleDownload(c));

// ---------------------------------------------------------------------------
// tmpfiles.org-compatible CLI / curl Upload Endpoint (POST /api/v1/upload)
// ---------------------------------------------------------------------------

app.post("/api/v1/upload", requireUploadAuth, async (c) => {
  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const contentLengthHeader = c.req.header("Content-Length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > maxFileSizeBytes + 1_048_576
    ) {
      return c.json(
        {
          error: `Payload exceeds maximum allowed size (${maxFileSizeBytes} bytes).`,
          code: "FILE_TOO_LARGE",
        },
        413,
      );
    }
  }

  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json(
      { error: "Expected multipart/form-data body.", code: "BAD_REQUEST" },
      400,
    );
  }

  const fileEntry = form.get("file");
  if (!fileEntry || typeof fileEntry === "string") {
    return c.json(
      { error: "Missing 'file' field in multipart form.", code: "MISSING_FILE" },
      400,
    );
  }
  const file = fileEntry as File;
  if (file.size <= 0) {
    return c.json(
      { error: "Empty files cannot be uploaded.", code: "INVALID_SIZE" },
      400,
    );
  }
  if (file.size > maxFileSizeBytes) {
    return c.json(
      {
        error: `File exceeds maximum allowed size (${maxFileSizeBytes} bytes).`,
        code: "FILE_TOO_LARGE",
      },
      413,
    );
  }

  // Default 1h (3600s) like tmpfiles.org; "0" or "forever" => Forever (null)
  let ttlSeconds: number | null = 3600;
  const expireRaw = form.get("expire");
  if (typeof expireRaw === "string" && expireRaw.trim() !== "") {
    const trimmed = expireRaw.trim().toLowerCase();
    if (trimmed === "0" || trimmed === "forever" || trimmed === "never") {
      ttlSeconds = null;
    } else {
      const parsed = Number(trimmed);
      if (
        !Number.isInteger(parsed) ||
        parsed < MIN_TTL_SECONDS ||
        parsed > MAX_TTL_SECONDS
      ) {
        return c.json(
          {
            error: `expire must be 0/forever or between ${MIN_TTL_SECONDS} and ${MAX_TTL_SECONDS} seconds.`,
            code: "INVALID_TTL",
          },
          400,
        );
      }
      ttlSeconds = parsed;
    }
  }

  let maxDownloads: number | null = null;
  const maxDlRaw = form.get("max_downloads");
  if (typeof maxDlRaw === "string" && maxDlRaw.trim() !== "") {
    const parsed = Number(maxDlRaw.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100000) {
      return c.json(
        {
          error: "max_downloads must be an integer between 1 and 100000.",
          code: "INVALID_MAX_DOWNLOADS",
        },
        400,
      );
    }
    maxDownloads = parsed;
  }

  let passwordHash: string | null = null;
  const passwordRaw = form.get("password");
  if (typeof passwordRaw === "string" && passwordRaw.length > 0) {
    if (passwordRaw.length > 128) {
      return c.json(
        {
          error: "password must be 128 characters or fewer.",
          code: "INVALID_PASSWORD",
        },
        400,
      );
    }
    passwordHash = await hashPassword(passwordRaw);
  }

  // Stream SHA-256 via Web Crypto DigestStream (workerd) or hash-wasm fallback (Node.js)
  let sha256: string;
  const cryptoAny = crypto as Crypto & {
    DigestStream?: new (alg: string) => WritableStream<Uint8Array> & {
      digest: Promise<ArrayBuffer>;
    };
  };
  if (typeof cryptoAny.DigestStream === "function") {
    const digestStream = new cryptoAny.DigestStream("SHA-256");
    await file.stream().pipeTo(digestStream);
    sha256 = bytesToHex(new Uint8Array(await digestStream.digest));
  } else {
    const hasher = await createSHA256();
    hasher.init();
    const reader = file.stream().getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      hasher.update(value);
    }
    sha256 = hasher.digest("hex");
  }

  const filename = sanitizeFilename(file.name || "upload.bin");
  const mimeType = normalizeMimeType(file.type || undefined);
  const nowSec = nowSeconds();
  const repo = new D1Repository(c.env.DB);
  const storage = new R2BlobStorage(c.env);
  const origin = new URL(c.req.url).origin;

  let deduplicated = false;
  const existingBlob = await repo.getBlob(sha256);

  if (
    existingBlob &&
    existingBlob.status === "ready" &&
    existingBlob.encryption_mode === "none"
  ) {
    const head = await storage.head(existingBlob.storage_key);
    if (head && head.size === existingBlob.size_bytes) {
      deduplicated = true;
      await repo.clearBlobOrphaned(sha256);
    }
  }

  if (!deduplicated) {
    const reservedBytes = await repo.getQuotaReservedBytes();
    if (
      !existingBlob &&
      (reservedBytes >= maxStorageBytes || reservedBytes + file.size > maxStorageBytes)
    ) {
      return c.json(
        {
          error: "Storage quota exceeded. Delete old files to free space.",
          code: "QUOTA_EXCEEDED",
        },
        507,
      );
    }

    const storageKey = blobStorageKey(sha256);
    await repo.upsertPendingBlob({
      hash: sha256,
      storageKey,
      sizeBytes: file.size,
      encryptionMode: "none",
      nowSec,
    });

    if (!existingBlob) {
      const postReserved = await repo.getQuotaReservedBytes();
      if (postReserved > maxStorageBytes) {
        await repo.deletePendingBlobIfUnused(sha256);
        return c.json(
          {
            error: "Storage quota exceeded. Delete old files to free space.",
            code: "QUOTA_EXCEEDED",
          },
          507,
        );
      }
    }

    await storage.putStream(storageKey, file.stream(), {
      sizeBytes: file.size,
      sha256Hex: sha256,
      contentType: mimeType,
    });

    await repo.markBlobReady(sha256);
  }

  const linkId = randomId(10);
  const deleteToken = randomToken(24);
  const deleteTokenHash = await sha256Hex(deleteToken);
  const expiresAt = ttlSeconds === null ? null : nowSec + ttlSeconds;

  await repo.createLink({
    id: linkId,
    blob_hash: sha256,
    filename,
    mime_type: mimeType,
    encryption_meta: null,
    password_hash: passwordHash,
    max_downloads: maxDownloads,
    download_count: 0,
    expires_at: expiresAt,
    delete_token_hash: deleteTokenHash,
    created_at: nowSec,
  });

  const encodedName = encodeURIComponent(filename);
  const response: V1UploadResponse = {
    status: "success",
    data: {
      id: linkId,
      url: `${origin}/f/${linkId}`,
      direct_url: `${origin}/d/${linkId}/${encodedName}`,
      delete_url: `${origin}/api/files/${linkId}`,
      delete_token: deleteToken,
      deduplicated,
      size_bytes: file.size,
      sha256,
      expires_at: expiresAt,
    },
  };
  return c.json(response, 201);
});

// ---------------------------------------------------------------------------
// Owner Admin Endpoints (strictly requireOwnerAuth — API keys get 403)
// ---------------------------------------------------------------------------

app.get("/api/admin/files", requireOwnerAuth, async (c) => {
  const nowSec = nowSeconds();
  const rawFilter = c.req.query("filter") ?? "all";
  const allowedFilters: AdminFileFilter[] = [
    "all",
    "active",
    "forever",
    "e2ee",
    "expired",
  ];
  const filter: AdminFileFilter = allowedFilters.includes(
    rawFilter as AdminFileFilter,
  )
    ? (rawFilter as AdminFileFilter)
    : "all";

  const query = c.req.query("q") ?? "";
  const limit = Math.min(200, Math.max(1, Number(c.req.query("limit")) || 50));
  const offset = Math.max(0, Number(c.req.query("offset")) || 0);

  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const repo = new D1Repository(c.env.DB);
  const origin = new URL(c.req.url).origin;

  const [{ rows, total }, stats] = await Promise.all([
    repo.listAdminLinks({ nowSec, filter, query, limit, offset }),
    repo.getStorageStats(nowSec, maxStorageBytes, maxFileSizeBytes),
  ]);

  const items: AdminLinkItem[] = rows.map((row) => ({
    ...toLinkInfo(origin, row),
    blobRefCount: Number(row.blob_ref_count ?? 1),
    expired: row.expires_at !== null && row.expires_at <= nowSec,
    exhausted:
      row.max_downloads !== null && row.download_count >= row.max_downloads,
  }));

  const body: AdminFilesResponse = { items, total, stats };
  return c.json(body);
});

app.patch("/api/admin/files/:id", requireOwnerAuth, async (c) => {
  const id = c.req.param("id");
  let patch: AdminPatchFileRequest;
  try {
    patch = await c.req.json<AdminPatchFileRequest>();
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  const hasExpiresAt = "ttlSeconds" in patch;
  let expiresAt: number | null = null;
  if (hasExpiresAt && patch.ttlSeconds !== null && patch.ttlSeconds !== undefined) {
    const ttl = Number(patch.ttlSeconds);
    if (!Number.isInteger(ttl) || ttl < MIN_TTL_SECONDS || ttl > MAX_TTL_SECONDS) {
      return c.json(
        {
          error: `ttlSeconds must be null or between ${MIN_TTL_SECONDS} and ${MAX_TTL_SECONDS}.`,
          code: "INVALID_TTL",
        },
        400,
      );
    }
    expiresAt = nowSeconds() + ttl;
  }

  const hasMaxDownloads = "maxDownloads" in patch;
  let maxDownloads: number | null = null;
  if (
    hasMaxDownloads &&
    patch.maxDownloads !== null &&
    patch.maxDownloads !== undefined
  ) {
    const md = Number(patch.maxDownloads);
    if (!Number.isInteger(md) || md < 1 || md > 100000) {
      return c.json(
        {
          error: "maxDownloads must be null or an integer >= 1.",
          code: "INVALID_MAX_DOWNLOADS",
        },
        400,
      );
    }
    maxDownloads = md;
  }

  if (!hasExpiresAt && !hasMaxDownloads) {
    return c.json(
      { error: "Provide ttlSeconds or maxDownloads to update.", code: "BAD_REQUEST" },
      400,
    );
  }

  const repo = new D1Repository(c.env.DB);
  const updated = await repo.updateLinkLifecycle(id, {
    hasExpiresAt,
    expiresAt,
    hasMaxDownloads,
    maxDownloads,
  });
  if (!updated) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }

  const row = await repo.getLinkWithBlob(id);
  if (!row) {
    return c.json({ error: "File not found.", code: "NOT_FOUND" }, 404);
  }
  return c.json(toLinkInfo(new URL(c.req.url).origin, row));
});

app.post("/api/admin/gc", requireOwnerAuth, async (c) => {
  const { maxFileSizeBytes, maxStorageBytes } = getLimits(c.env);
  const gc = await runGarbageCollection(c.env, { orphanGraceSeconds: 0 });
  const repo = new D1Repository(c.env.DB);
  const stats = await repo.getStorageStats(
    nowSeconds(),
    maxStorageBytes,
    maxFileSizeBytes,
  );
  return c.json({ gc, stats });
});

app.get("/api/admin/keys", requireOwnerAuth, async (c) => {
  const repo = new D1Repository(c.env.DB);
  const rows = await repo.listApiKeys();
  const keys: ApiKeySummary[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.key_prefix,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
  }));
  return c.json({ keys });
});

app.post("/api/admin/keys", requireOwnerAuth, async (c) => {
  let name = "";
  try {
    const body = await c.req.json<{ name?: unknown }>();
    if (typeof body.name === "string") {
      name = body.name.trim();
    }
  } catch {
    return c.json({ error: "Invalid JSON body.", code: "BAD_REQUEST" }, 400);
  }

  if (!name || name.length > 64) {
    return c.json(
      { error: "name must be between 1 and 64 characters.", code: "INVALID_NAME" },
      400,
    );
  }

  const rawKey = `jself_${randomToken(24)}`;
  const keyHash = await sha256Hex(rawKey);
  const keyPrefix = rawKey.slice(0, 14);
  const id = randomId(12);
  const createdAt = nowSeconds();

  const repo = new D1Repository(c.env.DB);
  await repo.createApiKey({
    id,
    name,
    key_hash: keyHash,
    key_prefix: keyPrefix,
    created_at: createdAt,
    last_used_at: null,
  });

  const body: CreateApiKeyResponse = {
    key: {
      id,
      name,
      keyPrefix,
      createdAt,
      lastUsedAt: null,
    },
    rawKey,
  };
  return c.json(body, 201);
});

app.delete("/api/admin/keys/:id", requireOwnerAuth, async (c) => {
  const id = c.req.param("id");
  const repo = new D1Repository(c.env.DB);
  const deleted = await repo.deleteApiKey(id);
  if (!deleted) {
    return c.json({ error: "API key not found.", code: "NOT_FOUND" }, 404);
  }
  return c.json({ deleted: true });
});

export { app };

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runGarbageCollection(env));
  },
} satisfies ExportedHandler<WorkerEnv>;
