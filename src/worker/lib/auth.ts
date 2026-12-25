import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { AccessMode } from "../../shared/types";
import { D1Repository } from "../db/d1";
import type { WorkerEnv } from "../types";
import { sha256Hex, signHmac, timingSafeEqualStr, verifyHmac } from "./crypto";

export const SESSION_COOKIE_NAME = "jself_session";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const LINK_UNLOCK_TTL_SECONDS = 15 * 60; // 15 minutes

export function linkUnlockCookieName(linkId: string): string {
  return `jself_unlock_${linkId}`;
}

export async function createLinkUnlockToken(
  env: WorkerEnv,
  linkId: string,
  expiresAt: number,
  passwordHash: string,
): Promise<string> {
  const secret = await getSigningSecret(env);
  const signingKey = await sha256Hex(
    `${secret ?? "jself-link-unlock"}:${passwordHash}`,
  );
  const payload = `unlock:${linkId}:${expiresAt}`;
  const sig = await signHmac(signingKey, payload);
  return `${expiresAt}.${sig}`;
}

export async function verifyLinkUnlockToken(
  env: WorkerEnv,
  linkId: string,
  token: string | undefined,
  passwordHash: string,
): Promise<boolean> {
  if (!token) return false;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;

  const expiresAt = Number(token.slice(0, dotIdx));
  const sig = token.slice(dotIdx + 1);
  if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const secret = await getSigningSecret(env);
  const signingKey = await sha256Hex(
    `${secret ?? "jself-link-unlock"}:${passwordHash}`,
  );
  const payload = `unlock:${linkId}:${expiresAt}`;
  return verifyHmac(signingKey, payload, sig);
}

export function setLinkUnlockCookie(
  c: Context<{ Bindings: WorkerEnv }>,
  linkId: string,
  token: string,
): void {
  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, linkUnlockCookieName(linkId), token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: isHttps,
    maxAge: LINK_UNLOCK_TTL_SECONDS,
  });
}

export function getAccessMode(env: WorkerEnv): AccessMode {
  return env.ACCESS_MODE === "public" ? "public" : "private";
}

export function isAuthConfigured(env: WorkerEnv): boolean {
  if (getAccessMode(env) === "public") return true;
  return Boolean(env.OWNER_PASSCODE && env.OWNER_PASSCODE.length > 0);
}

export async function getSigningSecret(env: WorkerEnv): Promise<string | null> {
  if (env.UPLOAD_SIGNING_SECRET && env.UPLOAD_SIGNING_SECRET.length > 0) {
    return env.UPLOAD_SIGNING_SECRET;
  }
  if (env.OWNER_PASSCODE && env.OWNER_PASSCODE.length > 0) {
    return sha256Hex(`jself-files-signing:${env.OWNER_PASSCODE}`);
  }
  return null;
}

export async function createSessionToken(env: WorkerEnv): Promise<string> {
  const secret = await getSigningSecret(env);
  if (!secret) {
    throw new Error("Signing secret not configured");
  }
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `v1.${expiresAt}`;
  const sig = await signHmac(secret, payload);
  return `${payload}.${sig}`;
}

export async function verifySessionToken(
  env: WorkerEnv,
  token: string | undefined,
): Promise<boolean> {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;

  const expiresAt = Number(parts[1]);
  if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const secret = await getSigningSecret(env);
  if (!secret) return false;

  const payload = `${parts[0]}.${parts[1]}`;
  return verifyHmac(secret, payload, parts[2]);
}

export async function createUploadStreamToken(
  env: WorkerEnv,
  uploadId: string,
  expiresAt: number,
): Promise<string> {
  const secret = await getSigningSecret(env);
  const signingKey = secret ?? (await sha256Hex("public-mode-upload-token"));
  const payload = `upload:${uploadId}:${expiresAt}`;
  const sig = await signHmac(signingKey, payload);
  return `${expiresAt}.${sig}`;
}

export async function verifyUploadStreamToken(
  env: WorkerEnv,
  uploadId: string,
  token: string | undefined,
): Promise<boolean> {
  if (!token) return false;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return false;

  const expiresAt = Number(token.slice(0, dotIdx));
  const sig = token.slice(dotIdx + 1);
  if (!Number.isFinite(expiresAt) || expiresAt <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const secret = await getSigningSecret(env);
  const signingKey = secret ?? (await sha256Hex("public-mode-upload-token"));
  const payload = `upload:${uploadId}:${expiresAt}`;
  return verifyHmac(signingKey, payload, sig);
}

function extractApiKey(c: Context<{ Bindings: WorkerEnv }>): string | null {
  const xApiKey = c.req.header("X-API-Key");
  if (xApiKey && xApiKey.startsWith("jself_")) {
    return xApiKey.trim();
  }
  const authHeader = c.req.header("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith("jself_")) {
      return token;
    }
  }
  return null;
}

export async function isApiKeyAuthenticated(
  c: Context<{ Bindings: WorkerEnv }>,
): Promise<boolean> {
  const rawKey = extractApiKey(c);
  if (!rawKey) return false;

  const keyHash = await sha256Hex(rawKey);
  const repo = new D1Repository(c.env.DB);
  const record = await repo.findApiKeyByHash(keyHash);
  if (!record) return false;

  const ok = await timingSafeEqualStr(record.key_hash, keyHash);
  if (!ok) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  // Throttle last_used_at writes (once per 5 min) to conserve D1 Free Tier writes
  if (record.last_used_at === null || nowSec - record.last_used_at >= 300) {
    try {
      c.executionCtx.waitUntil(repo.touchApiKeyLastUsed(record.id, nowSec));
    } catch {
      await repo.touchApiKeyLastUsed(record.id, nowSec);
    }
  }
  return true;
}

export async function isRequestAuthenticated(
  c: Context<{ Bindings: WorkerEnv }>,
): Promise<boolean> {
  const env = c.env;
  if (getAccessMode(env) === "public") return true;

  const passcode = env.OWNER_PASSCODE;
  if (!passcode) return false;

  const authHeader = c.req.header("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const provided = authHeader.slice(7).trim();
    if (provided && !provided.startsWith("jself_") && (await timingSafeEqualStr(provided, passcode))) {
      return true;
    }
  }

  const xPasscode = c.req.header("X-Passcode");
  if (xPasscode && (await timingSafeEqualStr(xPasscode, passcode))) {
    return true;
  }

  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken && (await verifySessionToken(env, cookieToken))) {
    return true;
  }

  return false;
}

export function setSessionCookie(
  c: Context<{ Bindings: WorkerEnv }>,
  token: string,
): void {
  const isHttps = new URL(c.req.url).protocol === "https:";
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: isHttps,
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(c: Context<{ Bindings: WorkerEnv }>): void {
  deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
}

export const requireOwnerAuth: MiddlewareHandler<{ Bindings: WorkerEnv }> =
  async (c, next) => {
    if (!isAuthConfigured(c.env)) {
      return c.json(
        {
          error:
            "Server is running in private mode without OWNER_PASSCODE configured.",
          code: "AUTH_NOT_CONFIGURED",
        },
        503,
      );
    }

    if (await isRequestAuthenticated(c)) {
      await next();
      return;
    }

    if (await isApiKeyAuthenticated(c)) {
      return c.json(
        {
          error: "Owner session or passcode required for admin endpoints.",
          code: "FORBIDDEN",
        },
        403,
      );
    }

    return c.json(
      {
        error: "Authentication required. Provide a valid passcode or session.",
        code: "UNAUTHORIZED",
      },
      401,
    );
  };

export const requireUploadAuth: MiddlewareHandler<{ Bindings: WorkerEnv }> =
  async (c, next) => {
    if (!isAuthConfigured(c.env)) {
      return c.json(
        {
          error:
            "Server is running in private mode without OWNER_PASSCODE configured.",
          code: "AUTH_NOT_CONFIGURED",
        },
        503,
      );
    }

    if (
      (await isRequestAuthenticated(c)) ||
      (await isApiKeyAuthenticated(c))
    ) {
      await next();
      return;
    }

    return c.json(
      {
        error: "Authentication required. Provide a valid passcode, session, or API key.",
        code: "UNAUTHORIZED",
      },
      401,
    );
  };
