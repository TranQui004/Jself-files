import type { EncryptionMode, LinkInfo } from "../../shared/types";

const HISTORY_KEY = "jself_files_history_v1";
const STEALTH_KEY = "jself_files_stealth_v1";

export interface LocalHistoryItem {
  id: string;
  filename: string;
  sizeBytes: number;
  mimeType: string;
  sha256: string;
  shareUrl: string;
  directUrl: string;
  deleteToken: string;
  expiresAt: number | null;
  maxDownloads: number | null;
  encryptionMode?: EncryptionMode;
  requiresUnlock?: boolean;
  deduplicated: boolean;
  createdAt: number;
}

export function getStealthMode(): boolean {
  try {
    return localStorage.getItem(STEALTH_KEY) === "1";
  } catch {
    return false;
  }
}

export function setStealthMode(enabled: boolean): void {
  try {
    localStorage.setItem(STEALTH_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors (private browsing, quota)
  }
}

export function loadHistory(): LocalHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((entry) => {
      if (!entry || typeof entry !== "object") return entry;
      const obj = entry as Record<string, unknown>;
      const normalized = { ...obj } as unknown as LocalHistoryItem;
      normalized.requiresUnlock = Boolean(
        obj.requiresUnlock || obj.passwordProtected,
      );
      delete (normalized as unknown as Record<string, unknown>).passwordProtected;
      return normalized;
    });
  } catch {
    return [];
  }
}

export function saveHistory(items: LocalHistoryItem[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // Ignore storage errors
  }
}

export function appendHistoryItem(
  link: LinkInfo,
  deleteToken: string,
  deduplicated: boolean,
): LocalHistoryItem[] {
  if (getStealthMode()) {
    return loadHistory();
  }
  let requiresUnlock = false;
  if (link.passwordProtected) {
    requiresUnlock = true;
  }
  const item: LocalHistoryItem = {
    id: link.id,
    filename: link.filename,
    sizeBytes: link.sizeBytes,
    mimeType: link.mimeType,
    sha256: link.sha256,
    shareUrl: link.shareUrl,
    directUrl: link.directUrl,
    deleteToken,
    expiresAt: link.expiresAt,
    maxDownloads: link.maxDownloads,
    encryptionMode: link.encryptionMode,
    requiresUnlock,
    deduplicated,
    createdAt: link.createdAt,
  };
  const next = [item, ...loadHistory().filter((x) => x.id !== item.id)];
  saveHistory(next);
  return next;
}

export function removeHistoryItem(id: string): LocalHistoryItem[] {
  const next = loadHistory().filter((x) => x.id !== id);
  saveHistory(next);
  return next;
}

export function clearHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
}
