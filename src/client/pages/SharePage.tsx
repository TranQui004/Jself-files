import { useEffect, useState } from "react";
import { ArrowLeft, Check, Copy, Download, Eye, Loader2 } from "lucide-react";
import { decryptUtf8Field, importFileKey } from "../../shared/e2ee";
import type { FileInfoResponse, LinkInfo } from "../../shared/types";
import {
  ApiError,
  decryptInWorker,
  downloadBlobWithProgress,
  fetchFileInfo,
  unlockFileLink,
} from "../lib/api";
import { formatBytes, formatTimeRemaining, shortenHash } from "../lib/format";
import { FilePreviewer, getPreviewKind } from "../components/FilePreviewer";

interface SharePageProps {
  fileId: string;
  onBackHome: () => void;
}

function getKeyFromHash(): string {
  const hash = window.location.hash.replace(/^#/, "");
  if (!hash) return "";
  const params = new URLSearchParams(hash);
  return params.get("k") || "";
}

export function SharePage({ fileId, onBackHome }: SharePageProps) {
  const [info, setInfo] = useState<FileInfoResponse | null>(null);
  const [unlockToken, setUnlockToken] = useState<string>("");
  const [passwordInput, setPasswordInput] = useState("");
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  const [keyInput, setKeyInput] = useState<string>(() => getKeyFromHash());
  const [decryptedMeta, setDecryptedMeta] = useState<{
    filename: string;
    mimeType: string;
  } | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);

  const [e2eeState, setE2eeState] = useState<
    "idle" | "downloading" | "decrypting" | "error"
  >("idle");
  const [e2eeProgress, setE2eeProgress] = useState(0);
  const [e2eeError, setE2eeError] = useState<string | null>(null);
  const [manualPreviewApproved, setManualPreviewApproved] = useState(false);
  const [decryptedPreview, setDecryptedPreview] = useState<{
    blob: Blob;
    url: string;
    filename: string;
    mimeType: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (decryptedPreview?.url) {
        URL.revokeObjectURL(decryptedPreview.url);
      }
    };
  }, [decryptedPreview]);

  const [error, setError] = useState<{ status: number; message: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setUnlockToken("");
    setKeyInput(getKeyFromHash());
    setDecryptedMeta(null);
    setKeyError(null);
    setManualPreviewApproved(false);
    setDecryptedPreview(null);

    fetchFileInfo(fileId)
      .then((data) => {
        if (active) setInfo(data);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError) {
          setError({ status: err.status, message: err.message });
        } else {
          setError({ status: 500, message: "Failed to load file metadata." });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fileId]);

  useEffect(() => {
    const timer = window.setInterval(
      () => setNowSec(Math.floor(Date.now() / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!info || info.locked || info.encryptionMode === "none") return;
    if (!keyInput.trim() || !info.encryptionMeta) {
      setDecryptedMeta(null);
      setKeyError(null);
      return;
    }

    let active = true;
    (async () => {
      try {
        const cryptoKey = await importFileKey(keyInput);
        const filename = info.encryptionMeta?.encryptedFilename
          ? await decryptUtf8Field(
              cryptoKey,
              info.encryptionMeta.encryptedFilename,
              "filename",
            )
          : "decrypted-file.bin";
        const mimeType = info.encryptionMeta?.encryptedMimeType
          ? await decryptUtf8Field(
              cryptoKey,
              info.encryptionMeta.encryptedMimeType,
              "mimeType",
            )
          : "application/octet-stream";
        if (active) {
          setDecryptedMeta({ filename, mimeType });
          setKeyError(null);
        }
      } catch {
        if (active) {
          setDecryptedMeta(null);
          setKeyError("Invalid decryption key.");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [info, keyInput]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput || unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await unlockFileLink(fileId, passwordInput);
      setUnlockToken(res.unlockToken);
      setInfo(res.link);
      setPasswordInput("");
    } catch (err) {
      setUnlockError(
        err instanceof ApiError ? err.message : "Failed to unlock link.",
      );
    } finally {
      setUnlocking(false);
    }
  };

  const handleDecrypt = async (link: LinkInfo, mode: "download" | "preview") => {
    if (!link.encryptionMeta || !keyInput.trim()) return;
    setE2eeError(null);

    if (mode === "download" && decryptedPreview) {
      const a = document.createElement("a");
      a.href = decryptedPreview.url;
      a.download = decryptedPreview.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }

    setE2eeState("downloading");
    setE2eeProgress(0);

    try {
      const downloadUrl = unlockToken
        ? `${link.directUrl}?unlock=${encodeURIComponent(unlockToken)}`
        : link.directUrl;

      const encryptedBlob = await downloadBlobWithProgress(
        downloadUrl,
        (loaded, total) => {
          setE2eeProgress(total > 0 ? Math.round((loaded / total) * 100) : 100);
        },
      );

      setE2eeState("decrypting");
      setE2eeProgress(0);

      const res = await decryptInWorker(
        encryptedBlob,
        keyInput.trim(),
        link.encryptionMeta,
        (loaded, total) => {
          setE2eeProgress(total > 0 ? Math.round((loaded / total) * 100) : 100);
        },
      );

      const resolvedName =
        res.filename || decryptedMeta?.filename || "decrypted-file.bin";
      const resolvedMime =
        res.mimeType || decryptedMeta?.mimeType || "application/octet-stream";
      const url = URL.createObjectURL(res.decryptedBlob);

      if (mode === "preview") {
        setDecryptedPreview({
          blob: res.decryptedBlob,
          url,
          filename: resolvedName,
          mimeType: resolvedMime,
        });
        setE2eeState("idle");
        return;
      }

      const a = document.createElement("a");
      a.href = url;
      a.download = resolvedName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setE2eeState("idle");

      if (link.maxDownloads !== null) {
        fetchFileInfo(fileId)
          .then(setInfo)
          .catch(() =>
            setError({
              status: 410,
              message: "This link has reached its download limit.",
            }),
          );
      }
    } catch (err) {
      setE2eeState("error");
      setE2eeError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Decryption failed.",
      );
    }
  };

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Ignore
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[45vh] items-center justify-center gap-2 font-mono text-xs text-neutral-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading metadata…
      </div>
    );
  }

  if (error || !info) {
    const isGone = error?.status === 410;
    return (
      <div className="mx-auto mt-12 max-w-sm rounded-lg border border-[#1f1f1f] bg-[#0a0a0a] p-6">
        <p className="font-mono text-2xl font-medium tabular-nums text-neutral-500">
          {error?.status ?? 404}
        </p>
        <h1 className="mt-2 text-base font-medium text-white">
          {isGone ? "Link expired or burned" : "File not found"}
        </h1>
        <p className="mt-1 text-xs text-neutral-400">
          {error?.message || "This link does not exist or has been removed."}
        </p>
        <button
          type="button"
          onClick={onBackHome}
          className="mt-5 inline-flex h-8 items-center gap-1.5 rounded-md border border-[#262626] bg-black px-3 text-xs text-neutral-200 transition hover:border-neutral-600 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back
        </button>
      </div>
    );
  }

  if (info.locked) {
    return (
      <div className="mx-auto mt-12 max-w-sm rounded-lg border border-[#1f1f1f] bg-[#0a0a0a] p-6">
        <p className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
          Password Required
        </p>
        <h1 className="mt-1.5 text-lg font-medium tracking-[-0.02em] text-white">
          Unlock file
        </h1>
        <p className="mt-1.5 text-xs text-neutral-400">
          Metadata and download are withheld until the correct password is
          provided.
        </p>

        <form onSubmit={handleUnlock} className="mt-5 space-y-3">
          <input
            type="password"
            autoFocus
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            placeholder="Enter link password"
            className="h-9 w-full rounded-md border border-[#262626] bg-black px-3 text-sm text-white placeholder-neutral-600 outline-none focus:border-neutral-500"
          />
          {unlockError && (
            <p className="text-xs text-red-400">{unlockError}</p>
          )}
          <button
            type="submit"
            disabled={!passwordInput || unlocking}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-md bg-white px-4 text-sm font-medium text-black transition hover:bg-neutral-200 disabled:opacity-40"
          >
            {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Unlock
          </button>
        </form>
      </div>
    );
  }

  const isE2ee = info.encryptionMode !== "none";
  const displayName = isE2ee
    ? decryptedMeta?.filename || "Encrypted file"
    : info.filename;
  const displayMime = isE2ee
    ? decryptedMeta?.mimeType || "application/octet-stream"
    : info.mimeType;
  const displaySize = isE2ee
    ? info.encryptionMeta?.originalSize ?? info.sizeBytes
    : info.sizeBytes;

  const downloadUrlWithToken = unlockToken
    ? `${info.directUrl}?unlock=${encodeURIComponent(unlockToken)}`
    : info.directUrl;
  const inlineUrl = unlockToken
    ? `${info.directUrl}?inline=1&unlock=${encodeURIComponent(unlockToken)}`
    : `${info.directUrl}?inline=1`;
  const previewKind = getPreviewKind(displayMime, displayName);
  const canAutoPreview =
    !isE2ee && previewKind !== "none" && info.maxDownloads === null;
  const canManualBurnPreview =
    !isE2ee && previewKind !== "none" && info.maxDownloads !== null;

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <button
        type="button"
        onClick={onBackHome}
        className="inline-flex items-center gap-1.5 text-xs text-neutral-500 transition hover:text-neutral-200"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back
      </button>

      <div className="overflow-hidden rounded-lg border border-[#1f1f1f] bg-[#0a0a0a]">
        {/* Header */}
        <div className="border-b border-[#1f1f1f] p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="break-all text-base font-medium tracking-[-0.02em] text-white sm:text-lg">
              {displayName}
            </h1>
            {isE2ee && (
              <span className="inline-flex items-center gap-1.5 rounded border border-[#262626] bg-black px-1.5 py-0.5 font-mono text-[10px] uppercase text-neutral-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                E2EE
              </span>
            )}
            {info.passwordProtected && (
              <span className="inline-flex items-center rounded border border-[#262626] bg-black px-1.5 py-0.5 font-mono text-[10px] uppercase text-neutral-400">
                Locked
              </span>
            )}
            {info.maxDownloads === 1 && (
              <span className="inline-flex items-center rounded border border-amber-500/30 bg-[#120f08] px-1.5 py-0.5 font-mono text-[10px] uppercase text-amber-300">
                1x Burn
              </span>
            )}
          </div>
        </div>

        {/* Hairline Technical Spec Strip */}
        <div className="grid grid-cols-2 gap-px border-b border-[#1f1f1f] bg-[#1f1f1f] sm:grid-cols-4">
          <div className="bg-[#0a0a0a] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              Size
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-neutral-200">
              {formatBytes(displaySize)}
            </p>
          </div>
          <div className="bg-[#0a0a0a] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              Type
            </p>
            <p
              className="mt-0.5 truncate font-mono text-xs text-neutral-200"
              title={displayMime}
            >
              {displayMime}
            </p>
          </div>
          <div className="bg-[#0a0a0a] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              Expires
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-neutral-200">
              {formatTimeRemaining(info.expiresAt, nowSec)}
            </p>
          </div>
          <div className="bg-[#0a0a0a] px-4 py-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-neutral-500">
              Downloads
            </p>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-neutral-200">
              {info.maxDownloads !== null
                ? `${info.remainingDownloads ?? 0} / ${info.maxDownloads} left`
                : `${info.downloadCount} / ∞`}
            </p>
          </div>
        </div>

        {/* Burn Warning */}
        {info.maxDownloads === 1 && (
          <div className="border-b border-[#1f1f1f] bg-[#120f08] px-5 py-2.5 text-xs text-amber-300/90">
            This link will be permanently invalidated after a single download.
          </div>
        )}

        {/* E2EE Key Input */}
        {isE2ee && (!keyInput.trim() || keyError) && (
          <div className="border-b border-[#1f1f1f] p-5">
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-neutral-400">
              Decryption Key (#k=)
            </label>
            <input
              type="text"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="Paste base64url key from share link"
              className="h-9 w-full rounded-md border border-[#262626] bg-black px-3 font-mono text-xs text-white placeholder-neutral-600 outline-none focus:border-neutral-500"
            />
            {keyError && (
              <p className="mt-1.5 text-xs text-red-400">{keyError}</p>
            )}
          </div>
        )}

        {/* Rich File Previewer (never auto-runs for limited-download links) */}
        {(canAutoPreview || (canManualBurnPreview && manualPreviewApproved)) && (
          <FilePreviewer
            filename={displayName}
            mimeType={displayMime}
            sizeBytes={displaySize}
            sourceUrl={inlineUrl}
            downloadUrl={downloadUrlWithToken}
          />
        )}

        {canManualBurnPreview && !manualPreviewApproved && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f1f1f] bg-black px-5 py-3">
            <span className="text-xs text-neutral-400">
              Preview is paused so opening this link does not consume a download slot.
            </span>
            <button
              type="button"
              onClick={() => setManualPreviewApproved(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#262626] bg-[#0a0a0a] px-3 text-xs font-medium text-neutral-200 transition hover:border-neutral-600 hover:text-white"
            >
              <Eye className="h-3.5 w-3.5" />
              Load Preview (uses 1 download)
            </button>
          </div>
        )}

        {isE2ee && decryptedPreview && (
          <FilePreviewer
            filename={decryptedPreview.filename}
            mimeType={decryptedPreview.mimeType}
            sizeBytes={decryptedPreview.blob.size}
            sourceUrl={decryptedPreview.url}
            downloadUrl={decryptedPreview.url}
            decryptedBlob={decryptedPreview.blob}
          />
        )}

        {/* E2EE Progress Bar */}
        {(e2eeState === "downloading" || e2eeState === "decrypting") && (
          <div className="h-[2px] w-full bg-[#1f1f1f]">
            <div
              className="h-full bg-white transition-all duration-150"
              style={{ width: `${Math.max(4, e2eeProgress)}%` }}
            />
          </div>
        )}

        {e2eeState === "error" && e2eeError && (
          <div className="border-b border-[#1f1f1f] px-5 py-2.5 text-xs text-red-400">
            {e2eeError}
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col gap-2.5 p-5 sm:flex-row">
          {isE2ee ? (
            <>
              <button
                type="button"
                disabled={
                  !keyInput.trim() ||
                  Boolean(keyError) ||
                  e2eeState === "downloading" ||
                  e2eeState === "decrypting"
                }
                onClick={() => void handleDecrypt(info, "download")}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-white px-4 text-sm font-medium text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {e2eeState === "downloading" || e2eeState === "decrypting" ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {e2eeState === "downloading"
                      ? `Downloading ${e2eeProgress}%`
                      : `Decrypting ${e2eeProgress}%`}
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" />
                    Decrypt &amp; Download
                  </>
                )}
              </button>
              {!decryptedPreview && previewKind !== "none" && (
                <button
                  type="button"
                  disabled={
                    !keyInput.trim() ||
                    Boolean(keyError) ||
                    e2eeState === "downloading" ||
                    e2eeState === "decrypting"
                  }
                  onClick={() => void handleDecrypt(info, "preview")}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#262626] bg-black px-4 text-xs font-medium text-neutral-200 transition hover:border-neutral-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Decrypt &amp; Preview
                </button>
              )}
              <button
                type="button"
                onClick={() => copy("share", window.location.href)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#262626] bg-black px-4 text-xs font-medium text-neutral-200 transition hover:border-neutral-600 hover:text-white"
              >
                {copiedKey === "share" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Share Link
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              <a
                href={downloadUrlWithToken}
                className="inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-md bg-white px-4 text-sm font-medium text-black transition hover:bg-neutral-200"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
              <button
                type="button"
                onClick={() => copy("direct", downloadUrlWithToken)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#262626] bg-black px-4 text-xs font-medium text-neutral-200 transition hover:border-neutral-600 hover:text-white"
              >
                {copiedKey === "direct" ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Direct URL
                  </>
                )}
              </button>
            </>
          )}
        </div>

        {/* Checksum Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1f1f1f] bg-black px-5 py-3 text-xs">
          <span className="inline-flex items-center gap-2 font-mono text-[11px] text-neutral-500">
            <span>{isE2ee ? "CIPHERTEXT SHA-256" : "SHA-256"}</span>
            <code className="text-neutral-300" title={info.sha256}>
              {shortenHash(info.sha256)}
            </code>
          </span>
          <button
            type="button"
            onClick={() => copy("hash", info.sha256)}
            className="inline-flex items-center gap-1 font-mono text-[11px] text-neutral-400 transition hover:text-white"
          >
            {copiedKey === "hash" ? (
              <>
                <Check className="h-3 w-3 text-emerald-400" />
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
      </div>
    </div>
  );
}
