import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Pin,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  AdminFileFilter,
  AdminLinkItem,
  ApiKeySummary,
  GcResult,
  StorageStats,
} from "../../shared/types";
import {
  ApiError,
  createApiKey,
  deleteRemoteFile,
  fetchAdminFiles,
  fetchApiKeys,
  patchAdminFile,
  revokeApiKey,
  triggerAdminGc,
} from "../lib/api";
import {
  formatBytes,
  formatDateShort,
  formatStorageBytes,
  formatTimeRemaining,
} from "../lib/format";

interface DashboardPageProps {
  activeTab: "files" | "keys" | "storage";
  onStatsUpdated: (stats: StorageStats) => void;
  onNavigateShare: (path: string) => void;
}

const FILTER_OPTIONS: { id: AdminFileFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "forever", label: "Forever" },
  { id: "e2ee", label: "E2EE" },
  { id: "expired", label: "Expired" },
];

export function DashboardPage({
  activeTab,
  onStatsUpdated,
  onNavigateShare,
}: DashboardPageProps) {
  const [filter, setFilter] = useState<AdminFileFilter>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [items, setItems] = useState<AdminLinkItem[]>([]);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [keys, setKeys] = useState<ApiKeySummary[]>([]);
  const [newKeyName, setNewKeyName] = useState("");
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [creatingKey, setCreatingKey] = useState(false);

  const [runningGc, setRunningGc] = useState(false);
  const [gcResult, setGcResult] = useState<GcResult | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const hasStatsRef = useRef(false);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const loadFiles = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminFiles({
        filter,
        q: debouncedSearch || undefined,
        limit: 100,
      });
      if (seq !== loadSeqRef.current) return;
      setItems(res.items);
      setStats(res.stats);
      hasStatsRef.current = true;
      onStatsUpdated(res.stats);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setError(err instanceof ApiError ? err.message : "Failed to load files.");
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [filter, onStatsUpdated, debouncedSearch]);

  const loadKeys = useCallback(async () => {
    try {
      const res = await fetchApiKeys();
      setKeys(res.keys);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    if (activeTab === "files") {
      void loadFiles();
    } else if (activeTab === "storage" && !hasStatsRef.current) {
      void loadFiles();
    }
  }, [activeTab, loadFiles]);

  useEffect(() => {
    if (activeTab === "keys") {
      void loadKeys();
    }
  }, [activeTab, loadKeys]);

  const copy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore
    }
  };

  const handlePinToggle = async (item: AdminLinkItem) => {
    setBusyFileId(item.id);
    try {
      await patchAdminFile(item.id, {
        ttlSeconds: item.expiresAt === null ? 24 * 60 * 60 : null,
      });
      await loadFiles();
    } finally {
      setBusyFileId(null);
    }
  };

  const handleDeleteFile = async (id: string) => {
    setBusyFileId(id);
    try {
      await deleteRemoteFile(id);
      await loadFiles();
    } finally {
      setBusyFileId(null);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim() || creatingKey) return;
    setCreatingKey(true);
    try {
      const res = await createApiKey(newKeyName.trim());
      setCreatedRawKey(res.rawKey);
      setNewKeyName("");
      await loadKeys();
    } finally {
      setCreatingKey(false);
    }
  };

  const handleRevokeKey = async (id: string) => {
    await revokeApiKey(id);
    await loadKeys();
  };

  const handleRunGc = async () => {
    setRunningGc(true);
    setSyncNotice(null);
    try {
      const res = await triggerAdminGc();
      setGcResult(res.gc);
      setStats(res.stats);
      hasStatsRef.current = true;
      onStatsUpdated(res.stats);
      if (res.gc.missingLinksPurged > 0 || res.gc.missingBlobsPurged > 0) {
        setSyncNotice(
          `Synced R2: removed ${res.gc.missingLinksPurged} missing file(s).`,
        );
      } else {
        setSyncNotice("Synced R2: everything is up to date.");
      }
      if (activeTab === "files") {
        await loadFiles();
      }
    } finally {
      setRunningGc(false);
    }
  };

  const downloadShareXConfig = () => {
    const origin = window.location.origin;
    const config = {
      Version: "15.0.0",
      Name: "Jself-files",
      DestinationType: "ImageUploader, FileUploader",
      RequestMethod: "POST",
      RequestURL: `${origin}/api/v1/upload`,
      Headers: {
        Authorization: `Bearer ${createdRawKey || "YOUR_API_KEY"}`,
      },
      Body: "MultipartFormData",
      FileFormName: "file",
      Arguments: {
        expire: "86400",
      },
      URL: "{json:data.url}",
      DeletionURL: "{json:data.delete_url}",
    };
    const blob = new Blob([JSON.stringify(config, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "jself-files.sxcu";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const origin = window.location.origin;
  const curlExample = `curl -H "Authorization: Bearer ${createdRawKey || "YOUR_API_KEY"}" \\\n  -F "file=@example.png" \\\n  -F "expire=86400" \\\n  ${origin}/api/v1/upload`;
  const usagePct =
    stats && stats.maxStorageBytes > 0
      ? Math.min(100, (stats.usedBytes / stats.maxStorageBytes) * 100)
      : 0;

  if (activeTab === "files") {
    return (
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border p-0.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
            }}
          >
            {FILTER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className="shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs transition"
                style={{
                  backgroundColor:
                    filter === opt.id ? "var(--cta-bg)" : "transparent",
                  color:
                    filter === opt.id
                      ? "var(--cta-fg)"
                      : "var(--text-secondary)",
                  fontWeight: filter === opt.id ? 500 : 400,
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
                style={{ color: "var(--text-muted)" }}
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name, id, hash…"
                className="h-9 w-full rounded-lg border pl-8 pr-3 text-xs outline-none transition"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
            <button
              type="button"
              disabled={runningGc}
              onClick={() => void handleRunGc()}
              title="Sync D1 metadata with R2 (removes files deleted directly in R2)"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition hover:opacity-85 disabled:opacity-40"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${runningGc ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Sync R2</span>
            </button>
          </div>
        </div>

        {syncNotice && (
          <p className="font-mono text-[11px]" style={{ color: "var(--accent)" }}>
            {syncNotice}
          </p>
        )}

        {error && (
          <p className="text-xs" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}

        {loading ? (
          <div
            className="flex items-center justify-center gap-2 py-12 font-mono text-xs"
            style={{ color: "var(--text-muted)" }}
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading files…
          </div>
        ) : items.length === 0 ? (
          <div
            className="rounded-xl border py-12 text-center text-xs"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
              color: "var(--text-muted)",
            }}
          >
            No files match this filter.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div
              className="hidden overflow-hidden rounded-xl border md:block"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                boxShadow: "var(--card-shadow)",
              }}
            >
              <table className="w-full text-left text-xs">
                <thead
                  className="border-b font-mono text-[10px] uppercase tracking-wider"
                  style={{
                    backgroundColor: "var(--bg-rail)",
                    borderColor: "var(--border)",
                    color: "var(--text-muted)",
                  }}
                >
                  <tr>
                    <th className="px-4 py-3 font-medium">File</th>
                    <th className="px-3 py-3 font-medium">Size</th>
                    <th className="px-3 py-3 font-medium">Expires</th>
                    <th className="px-3 py-3 font-medium">Downloads</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {items.map((item) => {
                    const busy = busyFileId === item.id;
                    return (
                      <tr
                        key={item.id}
                        className={`transition-colors ${item.expired || item.exhausted ? "opacity-50" : ""}`}
                        style={{ borderColor: "var(--border)" }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = "var(--row-hover)";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = "";
                        }}
                      >
                        <td className="max-w-[300px] px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onNavigateShare(`/f/${item.id}`)}
                            title={item.filename}
                            className="block w-full truncate text-left font-medium hover:underline hover:underline-offset-2"
                            style={{ color: "var(--text-primary)" }}
                          >
                            {item.filename}
                          </button>
                          <div
                            className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]"
                            style={{ color: "var(--text-muted)" }}
                          >
                            <span>{item.id}</span>
                            {item.blobRefCount > 1 && (
                              <span
                                className="inline-flex items-center gap-1"
                                style={{ color: "var(--accent)" }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-full"
                                  style={{ backgroundColor: "var(--accent)" }}
                                />
                                {item.blobRefCount}x refs
                              </span>
                            )}
                            {item.encryptionMode !== "none" && (
                              <span className="uppercase">E2EE</span>
                            )}
                            {item.passwordProtected && (
                              <span className="uppercase">Locked</span>
                            )}
                          </div>
                        </td>
                        <td
                          className="whitespace-nowrap px-3 py-3 font-mono tabular-nums"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {formatBytes(item.sizeBytes)}
                        </td>
                        <td
                          className="whitespace-nowrap px-3 py-3 font-mono tabular-nums"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {formatTimeRemaining(item.expiresAt)}
                        </td>
                        <td
                          className="whitespace-nowrap px-3 py-3 font-mono tabular-nums"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {item.downloadCount}
                          {item.maxDownloads !== null
                            ? ` / ${item.maxDownloads}`
                            : " / ∞"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePinToggle(item)}
                              title={
                                item.expiresAt === null
                                  ? "Set 24h expiry"
                                  : "Pin Forever"
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-85 disabled:opacity-40"
                              style={{
                                backgroundColor:
                                  item.expiresAt === null
                                    ? "var(--cta-bg)"
                                    : "var(--bg-well)",
                                borderColor:
                                  item.expiresAt === null
                                    ? "var(--cta-bg)"
                                    : "var(--border)",
                                color:
                                  item.expiresAt === null
                                    ? "var(--cta-fg)"
                                    : "var(--text-secondary)",
                              }}
                            >
                              <Pin className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void copy(item.id, item.shareUrl)}
                              title="Copy share URL"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-85"
                              style={{
                                backgroundColor: "var(--bg-well)",
                                borderColor: "var(--border)",
                                color:
                                  copiedId === item.id
                                    ? "var(--accent)"
                                    : "var(--text-secondary)",
                              }}
                            >
                              {copiedId === item.id ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteFile(item.id)}
                              title="Delete link"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-85 disabled:opacity-40"
                              style={{
                                backgroundColor: "var(--bg-well)",
                                borderColor: "var(--border)",
                                color: "var(--danger)",
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div
              className="divide-y overflow-hidden rounded-xl border md:hidden"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
              }}
            >
              {items.map((item) => {
                const busy = busyFileId === item.id;
                return (
                  <div
                    key={item.id}
                    className={`space-y-2.5 px-4 py-3 ${
                      item.expired || item.exhausted ? "opacity-50" : ""
                    }`}
                    style={{ borderColor: "var(--border)" }}
                  >
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onNavigateShare(`/f/${item.id}`)}
                        title={item.filename}
                        className="block w-full truncate text-left text-sm font-medium"
                        style={{ color: "var(--text-primary)" }}
                      >
                        {item.filename}
                      </button>
                      <p
                        className="mt-0.5 font-mono text-[11px] tabular-nums"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {formatBytes(item.sizeBytes)} ·{" "}
                        {formatTimeRemaining(item.expiresAt)} ·{" "}
                        {item.downloadCount}
                        {item.maxDownloads !== null
                          ? `/${item.maxDownloads}`
                          : "/∞"}
                        {item.blobRefCount > 1 ? ` · ${item.blobRefCount}x` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handlePinToggle(item)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs transition disabled:opacity-40"
                        style={{
                          backgroundColor:
                            item.expiresAt === null
                              ? "var(--cta-bg)"
                              : "var(--bg-well)",
                          borderColor:
                            item.expiresAt === null
                              ? "var(--cta-bg)"
                              : "var(--border)",
                          color:
                            item.expiresAt === null
                              ? "var(--cta-fg)"
                              : "var(--text-secondary)",
                        }}
                      >
                        <Pin className="h-3 w-3" />
                        {item.expiresAt === null ? "Pinned" : "Pin"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copy(item.id, item.shareUrl)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs"
                        style={{
                          backgroundColor: "var(--bg-well)",
                          borderColor: "var(--border)",
                          color:
                            copiedId === item.id
                              ? "var(--accent)"
                              : "var(--text-primary)",
                        }}
                      >
                        {copiedId === item.id ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        Copy
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteFile(item.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-xs disabled:opacity-40"
                        style={{
                          backgroundColor: "var(--bg-well)",
                          borderColor: "var(--border)",
                          color: "var(--danger)",
                        }}
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    );
  }

  if (activeTab === "keys") {
    return (
      <section className="space-y-6">
        <form
          onSubmit={handleCreateKey}
          className="flex flex-col gap-2 rounded-xl border p-4 sm:flex-row"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          <input
            type="text"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            placeholder="Key name (e.g. ShareX Desktop, Laptop CLI)"
            className="h-9 flex-1 rounded-lg border px-3 text-xs outline-none transition"
            style={{
              backgroundColor: "var(--bg-well)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
          <button
            type="submit"
            disabled={!newKeyName.trim() || creatingKey}
            className="h-9 shrink-0 rounded-lg px-4 text-xs font-medium transition hover:opacity-90 disabled:opacity-40"
            style={{
              backgroundColor: "var(--cta-bg)",
              color: "var(--cta-fg)",
            }}
          >
            Create Key
          </button>
        </form>

        {createdRawKey && (
          <div
            className="rounded-xl border p-4 text-xs"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderColor: "var(--accent)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium" style={{ color: "var(--accent)" }}>
                Save this key now — it will only be shown once.
              </p>
              <button
                type="button"
                onClick={() => setCreatedRawKey(null)}
                style={{ color: "var(--text-muted)" }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code
                className="flex-1 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-[11px]"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              >
                {createdRawKey}
              </code>
              <button
                type="button"
                onClick={() => void copy("rawkey", createdRawKey)}
                className="h-9 shrink-0 rounded-lg border px-3.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              >
                {copiedId === "rawkey" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        <div
          className="divide-y overflow-hidden rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          {keys.length === 0 ? (
            <p
              className="px-4 py-8 text-center text-xs"
              style={{ color: "var(--text-muted)" }}
            >
              No API keys created.
            </p>
          ) : (
            keys.map((k) => (
              <div
                key={k.id}
                className="flex flex-col justify-between gap-2 px-4 py-3.5 text-xs sm:flex-row sm:items-center"
                style={{ borderColor: "var(--border)" }}
              >
                <div>
                  <p className="font-medium">{k.name}</p>
                  <p
                    className="mt-0.5 font-mono text-[11px]"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {k.keyPrefix}… · Last used: {formatDateShort(k.lastUsedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRevokeKey(k.id)}
                  className="h-7 w-fit rounded-md border px-2.5 text-xs transition hover:opacity-85"
                  style={{
                    backgroundColor: "var(--bg-well)",
                    borderColor: "var(--border)",
                    color: "var(--danger)",
                  }}
                >
                  Revoke
                </button>
              </div>
            ))
          )}
        </div>

        {/* CLI & ShareX */}
        <div
          className="overflow-hidden rounded-xl border"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"
            style={{
              backgroundColor: "var(--bg-rail)",
              borderColor: "var(--border)",
            }}
          >
            <div>
              <h3 className="text-xs font-semibold">CLI &amp; ShareX</h3>
              <p
                className="font-mono text-[11px]"
                style={{ color: "var(--text-muted)" }}
              >
                POST /api/v1/upload
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copy("curl", curlExample)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                  color:
                    copiedId === "curl"
                      ? "var(--accent)"
                      : "var(--text-primary)",
                }}
              >
                {copiedId === "curl" ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                Copy curl
              </button>
              <button
                type="button"
                onClick={downloadShareXConfig}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition hover:opacity-85"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              >
                <Download className="h-3.5 w-3.5" />
                Export .sxcu
              </button>
            </div>
          </div>

          <pre
            className="overflow-x-auto p-4 font-mono text-[11.5px] leading-relaxed"
            style={{
              backgroundColor: "var(--bg-code)",
              color: "var(--text-primary)",
            }}
          >
            {curlExample}
          </pre>

          <div
            className="grid grid-cols-1 gap-px border-t text-[11px] sm:grid-cols-2 lg:grid-cols-4"
            style={{
              backgroundColor: "var(--border)",
              borderColor: "var(--border)",
            }}
          >
            {[
              ["file", "Required multipart file"],
              ["expire", "Seconds or 0 (forever)"],
              ["max_downloads", "Optional integer limit"],
              ["password", "Optional link lock"],
            ].map(([param, desc]) => (
              <div
                key={param}
                className="px-4 py-2.5"
                style={{ backgroundColor: "var(--bg-surface)" }}
              >
                <code className="font-medium">{param}</code>
                <p className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                  {desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      {stats && (
        <div
          className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border sm:grid-cols-3"
          style={{
            backgroundColor: "var(--border)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          <div className="p-5" style={{ backgroundColor: "var(--bg-surface)" }}>
            <p
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              Physical Storage
            </p>
            <p className="mt-2 font-mono text-2xl font-medium tabular-nums">
              {formatStorageBytes(stats.usedBytes)}
            </p>
            <div
              className="mt-3 h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--border)" }}
            >
              <div
                className="h-full rounded-full"
                style={{
                  width: `${Math.max(usagePct > 0 ? 3 : 0, usagePct)}%`,
                  backgroundColor: "var(--accent)",
                }}
              />
            </div>
            <p
              className="mt-1.5 font-mono text-[11px] tabular-nums"
              style={{ color: "var(--text-muted)" }}
            >
              of {formatStorageBytes(stats.maxStorageBytes)} ({usagePct.toFixed(1)}%)
            </p>
          </div>
          <div className="p-5" style={{ backgroundColor: "var(--bg-surface)" }}>
            <p
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              Deduplication Saved
            </p>
            <p
              className="mt-2 font-mono text-2xl font-medium tabular-nums"
              style={{ color: "var(--accent)" }}
            >
              {formatStorageBytes(stats.savedBytes)}
            </p>
            <p
              className="mt-1.5 font-mono text-[11px] tabular-nums"
              style={{ color: "var(--text-muted)" }}
            >
              {(stats.dedupRatio * 100).toFixed(1)}% storage reduction
            </p>
          </div>
          <div className="p-5" style={{ backgroundColor: "var(--bg-surface)" }}>
            <p
              className="font-mono text-[10px] uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              Objects
            </p>
            <p className="mt-2 font-mono text-2xl font-medium tabular-nums">
              {stats.totalBlobs}{" "}
              <span
                className="text-sm font-normal"
                style={{ color: "var(--text-muted)" }}
              >
                / {stats.totalLinks}
              </span>
            </p>
            <p
              className="mt-1.5 font-mono text-[11px]"
              style={{ color: "var(--text-muted)" }}
            >
              Unique blobs / active links
            </p>
          </div>
        </div>
      )}

      <div
        className="rounded-xl border p-5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          boxShadow: "var(--card-shadow)",
        }}
      >
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-sm font-semibold">Garbage Collection</p>
            <p
              className="mt-1 text-xs"
              style={{ color: "var(--text-secondary)" }}
            >
              Runs automatically every hour (
              <code>0 * * * *</code>) with a 10-minute orphan grace window.
            </p>
          </div>
          <button
            type="button"
            disabled={runningGc}
            onClick={() => void handleRunGc()}
            className="inline-flex h-9 w-fit shrink-0 items-center gap-1.5 rounded-lg px-4 text-xs font-medium transition hover:opacity-90 disabled:opacity-40"
            style={{
              backgroundColor: "var(--cta-bg)",
              color: "var(--cta-fg)",
            }}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${runningGc ? "animate-spin" : ""}`}
            />
            Sync R2 &amp; Run GC
          </button>
        </div>
        {gcResult && (
          <div
            className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border font-mono text-[11px] sm:grid-cols-5"
            style={{
              backgroundColor: "var(--border)",
              borderColor: "var(--border)",
            }}
          >
            <div className="px-3 py-2" style={{ backgroundColor: "var(--bg-well)" }}>
              <p style={{ color: "var(--text-muted)" }}>sessions</p>
              <p className="tabular-nums">{gcResult.expiredSessionsDeleted}</p>
            </div>
            <div className="px-3 py-2" style={{ backgroundColor: "var(--bg-well)" }}>
              <p style={{ color: "var(--text-muted)" }}>links</p>
              <p className="tabular-nums">{gcResult.expiredLinksDeleted}</p>
            </div>
            <div className="px-3 py-2" style={{ backgroundColor: "var(--bg-well)" }}>
              <p style={{ color: "var(--text-muted)" }}>reclaimed</p>
              <p className="tabular-nums">{gcResult.blobsReclaimed}</p>
            </div>
            <div className="px-3 py-2" style={{ backgroundColor: "var(--bg-well)" }}>
              <p style={{ color: "var(--text-muted)" }}>missing synced</p>
              <p className="tabular-nums">{gcResult.missingBlobsPurged}</p>
            </div>
            <div className="px-3 py-2" style={{ backgroundColor: "var(--bg-well)" }}>
              <p style={{ color: "var(--text-muted)" }}>freed</p>
              <p className="tabular-nums" style={{ color: "var(--accent)" }}>
                {formatStorageBytes(gcResult.reclaimedBytes)}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
