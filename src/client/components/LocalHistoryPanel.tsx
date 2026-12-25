import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  File,
  FileCode2,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Trash2,
} from "lucide-react";
import { formatBytes, formatTimeRemaining, isExpired } from "../lib/format";
import type { LocalHistoryItem } from "../lib/history";

interface LocalHistoryPanelProps {
  items: LocalHistoryItem[];
  stealthMode: boolean;
  onDeleteRemote: (item: LocalHistoryItem) => Promise<void>;
  onClearAll: () => void;
  onNavigateShare: (urlOrId: string) => void;
}

function getFileIcon(mimeType: string, filename: string) {
  const mime = (mimeType || "").toLowerCase();
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
    return ImageIcon;
  }
  if (mime.startsWith("video/") || ["mp4", "webm", "mov"].includes(ext)) {
    return Film;
  }
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "flac"].includes(ext)) {
    return Music;
  }
  if (
    ["ts", "tsx", "js", "jsx", "json", "py", "go", "rs", "sql", "sh", "yaml", "yml"].includes(
      ext,
    )
  ) {
    return FileCode2;
  }
  if (mime.startsWith("text/") || ["md", "txt", "log", "pdf"].includes(ext)) {
    return FileText;
  }
  return File;
}

export function LocalHistoryPanel({
  items,
  stealthMode,
  onDeleteRemote,
  onClearAll,
  onNavigateShare,
}: LocalHistoryPanelProps) {
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, []);

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore
    }
  };

  const handleDelete = async (item: LocalHistoryItem) => {
    setDeletingId(item.id);
    try {
      await onDeleteRemote(item);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2
            className="font-mono text-[11px] font-medium uppercase tracking-[0.08em]"
            style={{ color: "var(--text-muted)" }}
          >
            Recent on this device
          </h2>
          <span
            className="rounded-full border px-2 py-0.5 font-mono text-[10px] tabular-nums"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
              color: "var(--text-secondary)",
            }}
          >
            {items.length}
          </span>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="text-xs transition hover:opacity-80"
            style={{ color: "var(--text-muted)" }}
          >
            Clear history
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div
          className="rounded-xl border px-4 py-10 text-center text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            color: "var(--text-muted)",
          }}
        >
          {stealthMode
            ? "Stealth mode active — new uploads are not saved locally."
            : "No uploads saved on this device yet."}
        </div>
      ) : (
        <div
          className="divide-y overflow-hidden rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          {items.map((item) => {
            const expired = isExpired(item.expiresAt, nowSec);
            const isE2ee =
              item.encryptionMode !== undefined && item.encryptionMode !== "none";
            const Icon = getFileIcon(item.mimeType, item.filename);
            const sharePath = (() => {
              try {
                const u = new URL(item.shareUrl);
                return `${u.pathname}${u.hash}`;
              } catch {
                return `/f/${item.id}`;
              }
            })();

            return (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 px-4 py-3.5 transition-colors sm:flex-row sm:items-center ${
                  expired ? "opacity-50" : ""
                }`}
                style={{ borderColor: "var(--border)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--row-hover)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "";
                }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border"
                    style={{
                      backgroundColor: "var(--bg-well)",
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onNavigateShare(sharePath)}
                      title={item.filename}
                      className="block w-full truncate text-left text-sm font-medium transition hover:underline hover:underline-offset-2"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {item.filename}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className="font-mono text-[11px] tabular-nums"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {formatBytes(item.sizeBytes)} ·{" "}
                        {formatTimeRemaining(item.expiresAt, nowSec)} · {item.id}
                      </span>
                      {item.deduplicated && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase"
                          style={{
                            backgroundColor: "var(--accent-soft)",
                            color: "var(--accent)",
                          }}
                        >
                          Dedup
                        </span>
                      )}
                      {isE2ee && (
                        <span
                          className="rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            borderColor: "var(--border)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          E2EE
                        </span>
                      )}
                      {item.requiresUnlock && (
                        <span
                          className="rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase"
                          style={{
                            backgroundColor: "var(--bg-well)",
                            borderColor: "var(--border)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          Locked
                        </span>
                      )}
                      {item.maxDownloads === 1 && (
                        <span
                          className="rounded border px-1.5 py-0.5 font-mono text-[9.5px] uppercase"
                          style={{
                            backgroundColor: "var(--warn-soft)",
                            borderColor: "var(--warn-border)",
                            color: "var(--warn)",
                          }}
                        >
                          1x
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copy(`share-${item.id}`, item.shareUrl)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-85"
                    style={{
                      backgroundColor: "var(--bg-well)",
                      borderColor: "var(--border)",
                      color:
                        copiedKey === `share-${item.id}`
                          ? "var(--accent)"
                          : "var(--text-primary)",
                    }}
                  >
                    {copiedKey === `share-${item.id}` ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Share
                  </button>
                  {!isE2ee && (
                    <button
                      type="button"
                      onClick={() => copy(`direct-${item.id}`, item.directUrl)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs transition hover:opacity-85"
                      style={{
                        backgroundColor: "var(--bg-well)",
                        borderColor: "var(--border)",
                        color:
                          copiedKey === `direct-${item.id}`
                            ? "var(--accent)"
                            : "var(--text-secondary)",
                      }}
                    >
                      {copiedKey === `direct-${item.id}` ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      Direct
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigateShare(sharePath)}
                    title="Open share page"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition hover:opacity-85"
                    style={{
                      backgroundColor: "var(--bg-well)",
                      borderColor: "var(--border)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => void handleDelete(item)}
                    title="Delete from server"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border transition hover:opacity-85 disabled:opacity-40"
                    style={{
                      backgroundColor: "var(--bg-well)",
                      borderColor: "var(--border)",
                      color: "var(--danger)",
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
