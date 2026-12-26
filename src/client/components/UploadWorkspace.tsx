import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, Shield, Upload, X } from "lucide-react";
import {
  TTL_PRESETS,
  type EncryptionMode,
  type LinkInfo,
} from "../../shared/types";
import {
  ApiError,
  completeUpload,
  encryptConvergentInWorker,
  encryptRandomInWorker,
  hashFileInWorker,
  initUpload,
  uploadBlobWithProgress,
} from "../lib/api";
import { formatBytes } from "../lib/format";

interface QueueItem {
  localId: string;
  batchId: string;
  filename: string;
  sizeBytes: number;
  phase:
    | "hashing"
    | "encrypting"
    | "checking"
    | "uploading"
    | "finalizing"
    | "done"
    | "error";
  progress: number;
  deduplicated?: boolean;
  encryptionMode: EncryptionMode;
  passwordProtected?: boolean;
  link?: LinkInfo;
  error?: string;
}

interface UploadWorkspaceProps {
  maxFileSizeBytes: number;
  stealthMode: boolean;
  onToggleStealth: () => void;
  onUploaded: (link: LinkInfo, deleteToken: string, deduplicated: boolean) => void;
}

const DOWNLOAD_LIMIT_OPTIONS: { label: string; value: number | null }[] = [
  { label: "∞", value: null },
  { label: "1x", value: 1 },
  { label: "5x", value: 5 },
  { label: "10x", value: 10 },
];

const ENCRYPTION_OPTIONS: {
  id: EncryptionMode;
  label: string;
  desc: string;
  recommended?: boolean;
}[] = [
  {
    id: "none",
    label: "Standard",
    desc: "Fastest everyday sharing. Saves space with instant 0-byte deduplication and supports direct links & web previews.",
    recommended: true,
  },
  {
    id: "e2ee_random",
    label: "Zero-Knowledge (E2EE)",
    desc: "Maximum privacy. Encrypted in your browser before upload—the server cannot read the file or filename; the key stays in the #k= URL.",
  },
  {
    id: "e2ee_convergent",
    label: "Vault E2EE",
    desc: "Private & space-saving. Encrypted with your personal passphrase so only you can open it, while duplicate files in your vault still save space.",
  },
];

export function UploadWorkspace({
  maxFileSizeBytes,
  stealthMode,
  onToggleStealth,
  onUploaded,
}: UploadWorkspaceProps) {
  const [dragging, setDragging] = useState(false);
  const [ttlSeconds, setTtlSeconds] = useState<number | null>(24 * 60 * 60);
  const [maxDownloads, setMaxDownloads] = useState<number | null>(null);
  const [encryptionMode, setEncryptionMode] = useState<EncryptionMode>("none");
  const [vaultSecret, setVaultSecret] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());

  const updateItem = useCallback((localId: string, patch: Partial<QueueItem>) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item,
      ),
    );
  }, []);

  const processFile = useCallback(
    async (file: File, localId: string) => {
      const controller = new AbortController();
      controllersRef.current.set(localId, controller);

      const activeMode = encryptionMode;
      const activePassword = linkPassword.trim() || null;
      const activeVaultSecret = vaultSecret;

      try {
        if (file.size <= 0) {
          throw new Error("Empty files cannot be uploaded.");
        }
        if (file.size > maxFileSizeBytes) {
          throw new Error(
            `File exceeds the ${formatBytes(maxFileSizeBytes)} limit.`,
          );
        }
        if (activeMode === "e2ee_convergent" && activeVaultSecret.length < 4) {
          throw new Error("Vault passphrase must be at least 4 characters.");
        }

        let sha256: string;
        let uploadBody: Blob = file;
        let encryptionMeta = null;
        let keyBase64Url: string | null = null;
        let uploadFilename = file.name || "pasted-file.bin";
        let uploadMimeType = file.type || "application/octet-stream";

        if (activeMode === "none") {
          sha256 = await hashFileInWorker(
            file,
            (loaded, total) => {
              const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
              updateItem(localId, { phase: "hashing", progress: pct });
            },
            controller.signal,
          );
        } else if (activeMode === "e2ee_random") {
          const enc = await encryptRandomInWorker(
            file,
            (loaded, total) => {
              const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
              updateItem(localId, { phase: "encrypting", progress: pct });
            },
            controller.signal,
          );
          sha256 = enc.sha256;
          uploadBody = enc.encryptedBlob;
          encryptionMeta = enc.encryptionMeta;
          keyBase64Url = enc.keyBase64Url;
          uploadFilename = "encrypted.bin";
          uploadMimeType = "application/octet-stream";
        } else {
          const enc = await encryptConvergentInWorker(
            file,
            activeVaultSecret,
            (loaded, total, phase) => {
              const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
              updateItem(localId, {
                phase: phase === "encrypting" ? "encrypting" : "hashing",
                progress: pct,
              });
            },
            controller.signal,
          );
          sha256 = enc.sha256;
          uploadBody = enc.encryptedBlob;
          encryptionMeta = enc.encryptionMeta;
          keyBase64Url = enc.keyBase64Url;
          uploadFilename = "encrypted.bin";
          uploadMimeType = "application/octet-stream";
        }

        updateItem(localId, { phase: "checking", progress: 100 });

        const initRes = await initUpload({
          sha256,
          size: uploadBody.size,
          filename: uploadFilename,
          mimeType: uploadMimeType,
          ttlSeconds,
          maxDownloads,
          encryptionMode: activeMode,
          encryptionMeta,
          password: activePassword,
        });

        const attachClientMetadata = (link: LinkInfo): LinkInfo => {
          if (!keyBase64Url) return link;
          return {
            ...link,
            filename: file.name || "decrypted-file.bin",
            mimeType: file.type || "application/octet-stream",
            sizeBytes: file.size,
            shareUrl: `${link.shareUrl}#k=${encodeURIComponent(keyBase64Url)}`,
          };
        };

        if (initRes.deduplicated) {
          const finalLink = attachClientMetadata(initRes.link);
          updateItem(localId, {
            phase: "done",
            progress: 100,
            deduplicated: true,
            link: finalLink,
          });
          onUploaded(finalLink, initRes.deleteToken, true);
          return;
        }

        updateItem(localId, { phase: "uploading", progress: 0 });
        const streamUrl =
          initRes.transport === "worker_stream"
            ? `${initRes.uploadUrl}&finalize=1`
            : initRes.uploadUrl;

        const finalizedOnPut = await uploadBlobWithProgress(
          streamUrl,
          uploadBody,
          initRes.headers,
          (loaded, total) => {
            const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
            updateItem(localId, { phase: "uploading", progress: pct });
          },
          controller.signal,
        );

        let completeRes = finalizedOnPut;
        if (!completeRes) {
          updateItem(localId, { phase: "finalizing", progress: 100 });
          completeRes = await completeUpload(initRes.uploadId);
        }

        const finalLink = attachClientMetadata(completeRes.link);
        updateItem(localId, {
          phase: "done",
          progress: 100,
          deduplicated: false,
          link: finalLink,
        });
        onUploaded(finalLink, completeRes.deleteToken, false);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          setQueue((prev) => prev.filter((item) => item.localId !== localId));
          return;
        }
        const message =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : "Upload failed";
        updateItem(localId, { phase: "error", error: message });
      } finally {
        controllersRef.current.delete(localId);
      }
    },
    [
      encryptionMode,
      linkPassword,
      maxFileSizeBytes,
      maxDownloads,
      onUploaded,
      ttlSeconds,
      updateItem,
      vaultSecret,
    ],
  );

  const handleFiles = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const batchId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const activeMode = encryptionMode;
      const activePassword = Boolean(linkPassword.trim());

      const entries = list.map((file, idx) => ({
        file,
        localId: `${batchId}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      }));

      setQueue((prev) => [
        ...entries.map(({ file, localId }) => ({
          localId,
          batchId,
          filename: file.name || "pasted-file.bin",
          sizeBytes: file.size,
          phase:
            activeMode === "e2ee_random"
              ? ("encrypting" as const)
              : ("hashing" as const),
          progress: 0,
          encryptionMode: activeMode,
          passwordProtected: activePassword,
        })),
        ...prev,
      ]);

      for (const { file, localId } of entries) {
        void processFile(file, localId);
      }
    },
    [encryptionMode, linkPassword, processFile],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
        return;
      }
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        e.preventDefault();
        handleFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  const cancelItem = (localId: string) => {
    controllersRef.current.get(localId)?.abort();
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignored
    }
  };

  const toFullUrl = (shareUrl: string) => {
    try {
      return new URL(shareUrl, window.location.origin).href;
    } catch {
      return shareUrl;
    }
  };

  const batches = queue.reduce<{ batchId: string; items: QueueItem[] }[]>(
    (acc, item) => {
      const existing = acc.find((b) => b.batchId === item.batchId);
      if (existing) {
        existing.items.push(item);
      } else {
        acc.push({ batchId: item.batchId, items: [item] });
      }
      return acc;
    },
    [],
  );

  const activeTtlLabel =
    TTL_PRESETS.find((p) => p.seconds === ttlSeconds)?.label ?? "24h";
  const activeEncLabel =
    ENCRYPTION_OPTIONS.find((e) => e.id === encryptionMode)?.label ?? "Standard";

  return (
    <section className="space-y-5">
      {/* 2-Column Upload Studio */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Interactive Drop Canvas */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (e.dataTransfer.files?.length) {
              handleFiles(e.dataTransfer.files);
            }
          }}
          className="bg-dot-grid flex min-h-[280px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition lg:col-span-7 lg:min-h-[380px]"
          style={{
            backgroundColor: dragging
              ? "var(--accent-soft)"
              : "var(--bg-surface)",
            borderColor: dragging ? "var(--accent)" : "var(--border-strong)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                handleFiles(e.target.files);
                e.target.value = "";
              }
            }}
          />

          <div
            className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border transition"
            style={{
              backgroundColor: dragging
                ? "var(--accent)"
                : "var(--bg-well)",
              borderColor: dragging
                ? "var(--accent)"
                : "var(--border-strong)",
              color: dragging ? "var(--accent-fg)" : "var(--text-primary)",
            }}
          >
            <Upload className="h-5 w-5" />
          </div>

          <p className="text-base font-medium tracking-[-0.015em]">
            Drop files to upload
          </p>
          <p
            className="mt-1.5 text-xs"
            style={{ color: "var(--text-secondary)" }}
          >
            Click to browse, or press{" "}
            <kbd
              className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: "var(--bg-well)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Ctrl+V
            </kbd>{" "}
            to paste from clipboard
          </p>

          {/* Active Policy Summary Chips */}
          <div className="mt-7 flex flex-wrap items-center justify-center gap-1.5 font-mono text-[10.5px]">
            <span
              className="rounded-full border px-2.5 py-1"
              style={{
                backgroundColor: "var(--bg-well)",
                borderColor: "var(--border)",
                color: "var(--text-secondary)",
              }}
            >
              MAX {formatBytes(maxFileSizeBytes)}
            </span>
            <span
              className="rounded-full border px-2.5 py-1"
              style={{
                backgroundColor: "var(--bg-well)",
                borderColor: "var(--border)",
                color: "var(--text-secondary)",
              }}
            >
              TTL {activeTtlLabel}
            </span>
            <span
              className="rounded-full border px-2.5 py-1"
              style={{
                backgroundColor:
                  encryptionMode !== "none"
                    ? "var(--accent-soft)"
                    : "var(--bg-well)",
                borderColor:
                  encryptionMode !== "none"
                    ? "color-mix(in srgb, var(--accent) 30%, transparent)"
                    : "var(--border)",
                color:
                  encryptionMode !== "none"
                    ? "var(--accent)"
                    : "var(--text-secondary)",
              }}
            >
              {activeEncLabel}
            </span>
            {maxDownloads !== null && (
              <span
                className="rounded-full border px-2.5 py-1"
                style={{
                  backgroundColor: "var(--warn-soft)",
                  borderColor: "var(--warn-border)",
                  color: "var(--warn)",
                }}
              >
                {maxDownloads}x limit
              </span>
            )}
          </div>
        </div>

        {/* Right: Always-Visible Upload Policy Panel */}
        <div
          className="flex flex-col justify-between gap-5 rounded-2xl border p-5 lg:col-span-5"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            boxShadow: "var(--card-shadow)",
          }}
        >
          {/* Retention */}
          <div className="space-y-2">
            <p
              className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em]"
              style={{ color: "var(--text-muted)" }}
            >
              Retention
            </p>
            <div className="grid grid-cols-4 gap-1.5">
              {TTL_PRESETS.map((preset) => {
                const active = ttlSeconds === preset.seconds;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setTtlSeconds(preset.seconds)}
                    className="h-8 rounded-lg border text-xs transition"
                    style={{
                      backgroundColor: active
                        ? "var(--cta-bg)"
                        : "var(--bg-well)",
                      borderColor: active
                        ? "var(--cta-bg)"
                        : "var(--border)",
                      color: active ? "var(--cta-fg)" : "var(--text-secondary)",
                      fontWeight: active ? 500 : 400,
                    }}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Encryption */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p
                className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em]"
                style={{ color: "var(--text-muted)" }}
              >
                Encryption
              </p>
              {encryptionMode !== "none" && (
                <Shield className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
              )}
            </div>
            <div className="space-y-1.5">
              {ENCRYPTION_OPTIONS.map((opt) => {
                const active = encryptionMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEncryptionMode(opt.id)}
                    className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition"
                    style={{
                      backgroundColor: active
                        ? "var(--accent-soft)"
                        : "var(--bg-well)",
                      borderColor: active ? "var(--accent)" : "var(--border)",
                    }}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="text-xs font-medium"
                          style={{ color: "var(--text-primary)" }}
                        >
                          {opt.label}
                        </span>
                        {opt.recommended && (
                          <span
                            className="rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium uppercase"
                            style={{
                              backgroundColor: "var(--accent-soft)",
                              color: "var(--accent)",
                            }}
                          >
                            Recommended
                          </span>
                        )}
                      </div>
                      <span
                        className="mt-0.5 block text-[11px] leading-relaxed"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {opt.desc}
                      </span>
                    </div>
                    {active && (
                      <Check
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: "var(--accent)" }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
            {encryptionMode === "e2ee_convergent" && (
              <input
                type="password"
                value={vaultSecret}
                onChange={(e) => setVaultSecret(e.target.value)}
                placeholder="Vault passphrase (local only, min 4 chars)"
                className="h-9 w-full rounded-lg border px-3 text-xs outline-none transition"
                style={{
                  backgroundColor: "var(--bg-well)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              />
            )}
          </div>

          {/* Limit & Password */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <div className="space-y-1.5">
              <p
                className="font-mono text-[10.5px] font-medium uppercase tracking-[0.08em]"
                style={{ color: "var(--text-muted)" }}
              >
                Download limit
              </p>
              <div className="grid grid-cols-4 gap-1">
                {DOWNLOAD_LIMIT_OPTIONS.map((opt) => {
                  const active = maxDownloads === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setMaxDownloads(opt.value)}
                      className="h-8 rounded-lg border font-mono text-xs transition"
                      style={{
                        backgroundColor: active
                          ? "var(--cta-bg)"
                          : "var(--bg-well)",
                        borderColor: active
                          ? "var(--cta-bg)"
                          : "var(--border)",
                        color: active
                          ? "var(--cta-fg)"
                          : "var(--text-secondary)",
                        fontWeight: active ? 500 : 400,
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="link-password"
                className="block font-mono text-[10.5px] font-medium uppercase tracking-[0.08em]"
                style={{ color: "var(--text-muted)" }}
              >
                Link password
              </label>
              <input
                id="link-password"
                type="password"
                value={linkPassword}
                onChange={(e) => setLinkPassword(e.target.value)}
                placeholder="Optional"
                className="h-8 w-full rounded-lg border px-2.5 text-xs outline-none transition"
                style={{
                  backgroundColor: "var(--bg-well)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          {maxDownloads === 1 && (
            <p
              className="rounded-lg border px-3 py-2 text-[11px]"
              style={{
                backgroundColor: "var(--warn-soft)",
                borderColor: "var(--warn-border)",
                color: "var(--warn)",
              }}
            >
              Burn after reading: link expires after the first download.
            </p>
          )}

          {/* Stealth / Local History Switch */}
          <div
            className="flex items-center justify-between gap-3 border-t pt-3.5"
            style={{ borderColor: "var(--border)" }}
          >
            <div>
              <p className="text-xs font-medium">Save local history</p>
              <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                {stealthMode
                  ? "Stealth ON — not saved locally"
                  : "Keep links in this browser"}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={!stealthMode}
              onClick={onToggleStealth}
              className="relative h-5 w-9 shrink-0 rounded-full border transition"
              style={{
                backgroundColor: !stealthMode
                  ? "var(--accent)"
                  : "var(--bg-well)",
                borderColor: !stealthMode
                  ? "var(--accent)"
                  : "var(--border-strong)",
              }}
            >
              <span
                className="block h-3.5 w-3.5 rounded-full transition-transform"
                style={{
                  backgroundColor: !stealthMode
                    ? "var(--accent-fg)"
                    : "var(--text-muted)",
                  transform: !stealthMode
                    ? "translateX(17px)"
                    : "translateX(2px)",
                }}
              />
            </button>
          </div>
        </div>
      </div>

      {/* Active Transfer Queue (grouped by upload batch) */}
      {batches.length > 0 && (
        <div className="space-y-3">
          {batches.map((batch) => {
            const doneLinks = batch.items
              .filter((item) => item.phase === "done" && item.link)
              .map((item) => toFullUrl(item.link!.shareUrl));
            const showCopyAll = batch.items.length > 1 && doneLinks.length >= 2;
            const batchCopyKey = `batch:${batch.batchId}`;

            return (
              <div
                key={batch.batchId}
                className="overflow-hidden rounded-xl border"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border)",
                  boxShadow: "var(--card-shadow)",
                }}
              >
                <div className="divide-y" style={{ borderColor: "var(--border)" }}>
                  {batch.items.map((item) => (
                    <div
                      key={item.localId}
                      className="px-4 py-3.5"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className="min-w-0 flex-1 truncate text-xs font-medium"
                              title={item.filename}
                            >
                              {item.filename}
                            </span>
                            <span
                              className="shrink-0 font-mono text-[11px] tabular-nums"
                              style={{ color: "var(--text-muted)" }}
                            >
                              {formatBytes(item.sizeBytes)}
                            </span>
                          </div>
                          {(item.deduplicated ||
                            item.encryptionMode !== "none" ||
                            item.passwordProtected) && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              {item.phase === "done" && item.deduplicated && (
                                <span
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium uppercase"
                                  style={{
                                    backgroundColor: "var(--accent-soft)",
                                    color: "var(--accent)",
                                  }}
                                >
                                  <span
                                    className="h-1.5 w-1.5 rounded-full"
                                    style={{ backgroundColor: "var(--accent)" }}
                                  />
                                  Dedup · 0 B
                                </span>
                              )}
                              {item.encryptionMode !== "none" && (
                                <span
                                  className="font-mono text-[10px] uppercase"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  E2EE
                                </span>
                              )}
                              {item.passwordProtected && (
                                <span
                                  className="font-mono text-[10px] uppercase"
                                  style={{ color: "var(--text-muted)" }}
                                >
                                  Locked
                                </span>
                              )}
                            </div>
                          )}

                          {item.phase !== "done" && item.phase !== "error" && (
                            <div className="mt-2.5 flex items-center gap-2.5">
                              <div
                                className="h-1.5 flex-1 overflow-hidden rounded-full"
                                style={{ backgroundColor: "var(--border)" }}
                              >
                                <div
                                  className="h-full rounded-full transition-all duration-150"
                                  style={{
                                    width: `${Math.max(4, item.progress)}%`,
                                    backgroundColor: "var(--accent)",
                                  }}
                                />
                              </div>
                              <span
                                className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tabular-nums"
                                style={{ color: "var(--text-secondary)" }}
                              >
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {item.phase === "hashing" && `HASH ${item.progress}%`}
                                {item.phase === "encrypting" && `ENC ${item.progress}%`}
                                {item.phase === "checking" && "CHECK"}
                                {item.phase === "uploading" && `PUT ${item.progress}%`}
                                {item.phase === "finalizing" && "COMMIT"}
                              </span>
                            </div>
                          )}

                          {item.phase === "error" && (
                            <p
                              className="mt-1 text-xs"
                              style={{ color: "var(--danger)" }}
                            >
                              {item.error}
                            </p>
                          )}

                          {item.phase === "done" && item.link && (
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <a
                                href={item.link.shareUrl}
                                className="max-w-full truncate font-mono text-[11px] underline underline-offset-2 transition hover:opacity-80"
                                style={{ color: "var(--text-primary)" }}
                              >
                                {toFullUrl(item.link.shareUrl)}
                              </a>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    item.localId,
                                    toFullUrl(item.link!.shareUrl),
                                  )
                                }
                                className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition hover:opacity-90"
                                style={{
                                  backgroundColor: "var(--cta-bg)",
                                  color: "var(--cta-fg)",
                                }}
                              >
                                {copiedId === item.localId ? (
                                  <>
                                    <Check className="h-3 w-3" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            item.phase !== "done" && item.phase !== "error"
                              ? cancelItem(item.localId)
                              : setQueue((prev) =>
                                  prev.filter((x) => x.localId !== item.localId),
                                )
                          }
                          title={
                            item.phase !== "done" && item.phase !== "error"
                              ? "Cancel"
                              : "Dismiss"
                          }
                          className="rounded-md p-1 transition hover:opacity-80"
                          style={{ color: "var(--text-muted)" }}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {showCopyAll && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5"
                    style={{
                      backgroundColor: "var(--bg-rail)",
                      borderColor: "var(--border)",
                    }}
                  >
                    <span
                      className="font-mono text-[11px]"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {doneLinks.length} full links in this upload
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText(batchCopyKey, doneLinks.join("\n"))
                      }
                      className="inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition hover:opacity-90"
                      style={{
                        backgroundColor: "var(--cta-bg)",
                        borderColor: "var(--cta-bg)",
                        color: "var(--cta-fg)",
                      }}
                    >
                      {copiedId === batchCopyKey ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Copied {doneLinks.length} links
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy all links below
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
