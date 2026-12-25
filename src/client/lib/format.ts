export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

/**
 * Decimal SI byte formatting (base 1000) matching Cloudflare R2 storage billing
 * so 9_000_000_000 displays cleanly as "9.0 GB".
 */
export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1000)),
    units.length - 1,
  );
  const value = bytes / Math.pow(1000, idx);
  return `${idx === 0 ? value.toFixed(0) : value.toFixed(value >= 100 ? 0 : 1)} ${units[idx]}`;
}

export function formatTimeRemaining(
  expiresAt: number | null,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  if (expiresAt === null) return "Forever";
  const diff = expiresAt - nowSec;
  if (diff <= 0) return "Expired";

  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = diff % 60;

  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function isExpired(
  expiresAt: number | null,
  nowSec = Math.floor(Date.now() / 1000),
): boolean {
  return expiresAt !== null && expiresAt <= nowSec;
}

export function shortenHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}…${hash.slice(-8)}`;
}

export function formatDateShort(unixSec: number | null): string {
  if (unixSec === null) return "Never";
  const date = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
