import { sha256Hex } from "./crypto";

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "local"
  );
}

/**
 * Privacy-preserving D1-backed fixed-window rate limiter.
 * Stores only a salted SHA-256 bucket key (never raw IP addresses).
 */
export async function buildRateLimitKey(
  action: string,
  ip: string,
  extra = "",
  pepper = "",
): Promise<string> {
  const hash = await sha256Hex(`jself-rl:${pepper}:${action}:${ip}:${extra}`);
  return `${action}:${hash.slice(0, 32)}`;
}

export async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  maxAttempts: number,
  nowSec: number,
): Promise<RateLimitDecision> {
  const row = await db
    .prepare("SELECT count, reset_at FROM rate_limits WHERE bucket_key = ?")
    .bind(bucketKey)
    .first<{ count: number; reset_at: number }>();

  if (!row || row.reset_at <= nowSec) {
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: maxAttempts,
    };
  }

  if (row.count >= maxAttempts) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, row.reset_at - nowSec),
      remaining: 0,
    };
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxAttempts - row.count),
  };
}

export async function recordRateLimitFailure(
  db: D1Database,
  bucketKey: string,
  windowSeconds: number,
  nowSec: number,
): Promise<void> {
  const newReset = nowSec + windowSeconds;
  await db
    .prepare(
      `INSERT INTO rate_limits (bucket_key, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END`,
    )
    .bind(bucketKey, newReset, nowSec, nowSec, newReset)
    .run();
}

export async function clearRateLimit(
  db: D1Database,
  bucketKey: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM rate_limits WHERE bucket_key = ?")
    .bind(bucketKey)
    .run();
}
