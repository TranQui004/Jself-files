import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { formatBytes } from "../lib/format";
import { SafeMarkdown } from "./SafeMarkdown";

export type PreviewKind =
  | "image"
  | "markdown"
  | "text"
  | "pdf"
  | "video"
  | "audio"
  | "none";

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024; // 2 MiB

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif"]);
const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);
const TEXT_EXTS = new Set([
  "txt",
  "log",
  "json",
  "yaml",
  "yml",
  "toml",
  "csv",
  "ini",
  "conf",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "rs",
  "sh",
  "sql",
  "css",
  "html",
  "htm",
  "xml",
  "svg",
]);

function getExt(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx < 0 || idx === filename.length - 1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

export function getPreviewKind(mimeType: string, filename: string): PreviewKind {
  const mime = mimeType.split(";")[0].trim().toLowerCase();
  const ext = getExt(filename);

  if (
    (mime.startsWith("image/") && mime !== "image/svg+xml") ||
    IMAGE_EXTS.has(ext)
  ) {
    return "image";
  }
  if (mime === "text/markdown" || mime === "text/x-markdown" || MARKDOWN_EXTS.has(ext)) {
    return "markdown";
  }
  if (mime === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (mime.startsWith("video/") || ext === "mp4" || ext === "webm") {
    return "video";
  }
  if (mime.startsWith("audio/")) {
    return "audio";
  }
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    TEXT_EXTS.has(ext)
  ) {
    return "text";
  }
  return "none";
}

interface FilePreviewerProps {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sourceUrl: string;
  downloadUrl: string;
  decryptedBlob?: Blob | null;
}

export function FilePreviewer({
  filename,
  mimeType,
  sizeBytes,
  sourceUrl,
  downloadUrl,
  decryptedBlob,
}: FilePreviewerProps) {
  const kind = getPreviewKind(mimeType, filename);

  const [textContent, setTextContent] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  const [mdTab, setMdTab] = useState<"rendered" | "raw">("rendered");
  const [wrapLines, setWrapLines] = useState(false);
  const [copied, setCopied] = useState(false);

  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(100);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(
    null,
  );

  // Load text/markdown content
  useEffect(() => {
    if (kind !== "markdown" && kind !== "text") return;
    let active = true;
    setTextLoading(true);
    setTextError(null);
    setTextTruncated(false);

    (async () => {
      try {
        if (decryptedBlob) {
          const slice =
            decryptedBlob.size > MAX_TEXT_PREVIEW_BYTES
              ? decryptedBlob.slice(0, MAX_TEXT_PREVIEW_BYTES)
              : decryptedBlob;
          const txt = await slice.text();
          if (active) {
            setTextContent(txt);
            setTextTruncated(decryptedBlob.size > MAX_TEXT_PREVIEW_BYTES);
          }
        } else {
          const res = await fetch(sourceUrl, { credentials: "same-origin" });
          if (!res.ok) {
            throw new Error(`Failed to load preview (${res.status})`);
          }
          const buf = await res.arrayBuffer();
          const truncated = buf.byteLength > MAX_TEXT_PREVIEW_BYTES;
          const decoder = new TextDecoder("utf-8", { fatal: false });
          const txt = decoder.decode(
            truncated ? buf.slice(0, MAX_TEXT_PREVIEW_BYTES) : buf,
          );
          if (active) {
            setTextContent(txt);
            setTextTruncated(truncated);
          }
        }
      } catch (err) {
        if (active) {
          setTextError(
            err instanceof Error ? err.message : "Failed to load preview.",
          );
        }
      } finally {
        if (active) setTextLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [kind, sourceUrl, decryptedBlob]);

  // Keyboard shortcuts for fullscreen lightbox/reader
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFullscreen(false);
      } else if (kind === "image" && (e.key === "+" || e.key === "=")) {
        setZoom((z) => Math.min(300, z + 25));
      } else if (kind === "image" && e.key === "-") {
        setZoom((z) => Math.max(50, z - 25));
      } else if (kind === "image" && e.key === "0") {
        setZoom(100);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen, kind]);

  const handleCopyText = async () => {
    if (textContent === null) return;
    try {
      await navigator.clipboard.writeText(textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  if (kind === "none") return null;

  if (kind === "video") {
    return (
      <div className="border-b border-[#1f1f1f] bg-black p-3">
        <video
          src={sourceUrl}
          controls
          className="mx-auto max-h-[460px] w-full rounded"
        />
      </div>
    );
  }

  if (kind === "audio") {
    return (
      <div className="border-b border-[#1f1f1f] bg-black p-4">
        <audio src={sourceUrl} controls className="w-full" />
      </div>
    );
  }

  if (kind === "pdf") {
    return (
      <>
        <div className="border-b border-[#1f1f1f] bg-black">
          <div className="flex items-center justify-between border-b border-[#1f1f1f] bg-[#0d0d0d] px-3 py-1.5 font-mono text-[11px] text-neutral-400">
            <span>PDF Preview</span>
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1 text-neutral-300 transition hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Fullscreen
            </button>
          </div>
          <iframe
            src={sourceUrl}
            title={filename}
            className="h-[460px] w-full bg-white"
          />
        </div>
        {fullscreen && (
          <div className="fixed inset-0 z-50 flex flex-col bg-black/95">
            <div className="flex items-center justify-between border-b border-[#1f1f1f] bg-[#0a0a0a] px-4 py-2.5">
              <span className="truncate font-mono text-xs text-white">
                {filename}
              </span>
              <button
                type="button"
                onClick={() => setFullscreen(false)}
                className="inline-flex h-8 items-center gap-1 rounded border border-[#262626] px-2.5 text-xs text-neutral-200 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Close
              </button>
            </div>
            <iframe src={sourceUrl} title={filename} className="w-full flex-1 bg-white" />
          </div>
        )}
      </>
    );
  }

  if (kind === "image") {
    return (
      <>
        <div className="border-b border-[#1f1f1f] bg-black">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1f1f1f] bg-[#0d0d0d] px-3 py-1.5 font-mono text-[11px] text-neutral-400">
            <span>
              Image Preview
              {naturalDims ? ` · ${naturalDims.w}×${naturalDims.h}px` : ""}
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(100);
                setFullscreen(true);
              }}
              className="inline-flex items-center gap-1 text-neutral-300 transition hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Fullscreen
            </button>
          </div>
          <div className="flex justify-center p-3">
            <img
              src={sourceUrl}
              alt={filename}
              onLoad={(e) =>
                setNaturalDims({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              onClick={() => {
                setZoom(100);
                setFullscreen(true);
              }}
              className="max-h-[480px] w-auto cursor-zoom-in object-contain"
            />
          </div>
        </div>

        {/* Fullscreen Image Lightbox */}
        {fullscreen && (
          <div
            className="fixed inset-0 z-50 flex flex-col bg-black/95"
            role="dialog"
            aria-modal="true"
            aria-label={filename}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1f1f1f] bg-[#0a0a0a] px-4 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-white">
                  {filename}
                </p>
                {naturalDims && (
                  <p className="font-mono text-[10px] text-neutral-500">
                    {naturalDims.w}×{naturalDims.h}px · {formatBytes(sizeBytes)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 font-mono text-xs">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(50, z - 25))}
                  aria-label="Zoom out"
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#262626] text-neutral-300 hover:text-white"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-12 text-center text-[11px] tabular-nums text-neutral-300">
                  {zoom}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(300, z + 25))}
                  aria-label="Zoom in"
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#262626] text-neutral-300 hover:text-white"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(100)}
                  title="Reset zoom (0)"
                  className="inline-flex h-8 items-center gap-1 rounded border border-[#262626] px-2 text-[11px] text-neutral-300 hover:text-white"
                >
                  <RotateCcw className="h-3 w-3" />
                  Fit
                </button>
                <a
                  href={downloadUrl}
                  download={filename}
                  className="inline-flex h-8 items-center gap-1 rounded bg-white px-2.5 text-[11px] font-medium text-black hover:bg-neutral-200"
                >
                  <Download className="h-3 w-3" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  aria-label="Close fullscreen"
                  className="inline-flex h-8 w-8 items-center justify-center rounded border border-[#262626] text-neutral-300 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              className="flex flex-1 items-center justify-center overflow-auto p-6"
              onClick={() => setFullscreen(false)}
            >
              <img
                src={sourceUrl}
                alt={filename}
                onClick={(e) => e.stopPropagation()}
                style={
                  zoom === 100
                    ? { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }
                    : { width: `${zoom}%`, maxWidth: "none", height: "auto" }
                }
                className="select-none"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  // Markdown & Plain Text / Code Viewer
  const lines = textContent !== null ? textContent.replace(/\r\n/g, "\n").split("\n") : [];

  const renderToolbar = (inModal: boolean) => (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1f1f1f] bg-[#0d0d0d] px-3 py-1.5 font-mono text-[11px] text-neutral-400">
      <div className="flex items-center gap-2">
        {kind === "markdown" ? (
          <div className="inline-flex rounded border border-[#262626] bg-black p-0.5">
            <button
              type="button"
              onClick={() => setMdTab("rendered")}
              className={`rounded px-2 py-0.5 transition ${
                mdTab === "rendered"
                  ? "bg-[#1f1f1f] text-white"
                  : "text-neutral-500 hover:text-neutral-200"
              }`}
            >
              Rendered
            </button>
            <button
              type="button"
              onClick={() => setMdTab("raw")}
              className={`rounded px-2 py-0.5 transition ${
                mdTab === "raw"
                  ? "bg-[#1f1f1f] text-white"
                  : "text-neutral-500 hover:text-neutral-200"
              }`}
            >
              Raw
            </button>
          </div>
        ) : (
          <span>
            Text · {lines.length} lines · {formatBytes(sizeBytes)}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {(kind === "text" || mdTab === "raw") && (
          <button
            type="button"
            onClick={() => setWrapLines((v) => !v)}
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
              wrapLines ? "bg-[#1f1f1f] text-white" : "text-neutral-400 hover:text-white"
            }`}
          >
            <WrapText className="h-3 w-3" />
            Wrap
          </button>
        )}
        <button
          type="button"
          disabled={textContent === null}
          onClick={() => void handleCopyText()}
          className="inline-flex items-center gap-1 text-neutral-300 transition hover:text-white disabled:opacity-40"
        >
          {copied ? (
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
        <button
          type="button"
          onClick={() => setFullscreen(!inModal)}
          className="inline-flex items-center gap-1 text-neutral-300 transition hover:text-white"
        >
          {inModal ? (
            <>
              <Minimize2 className="h-3 w-3" />
              Close
            </>
          ) : (
            <>
              <Maximize2 className="h-3 w-3" />
              Fullscreen
            </>
          )}
        </button>
      </div>
    </div>
  );

  const renderBody = (maxHeightClass: string) => {
    if (textLoading) {
      return (
        <div className="flex items-center justify-center gap-2 py-12 font-mono text-xs text-neutral-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading content…
        </div>
      );
    }
    if (textError) {
      return (
        <div className="p-5 text-xs text-red-400">{textError}</div>
      );
    }
    if (textContent === null) return null;

    return (
      <div className={`${maxHeightClass} overflow-auto bg-[#050505]`}>
        {textTruncated && (
          <div className="border-b border-[#1f1f1f] bg-[#120f08] px-4 py-2 text-xs text-amber-300/90">
            Showing the first 2 MiB of this file. Download to view the full contents.
          </div>
        )}
        {kind === "markdown" && mdTab === "rendered" ? (
          <div className="mx-auto max-w-3xl p-5 sm:p-6">
            <SafeMarkdown content={textContent} />
          </div>
        ) : (
          <div className="overflow-x-auto p-3 font-mono text-xs leading-6">
            <table className="w-full border-collapse">
              <tbody>
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="w-10 select-none pr-4 text-right align-top text-[11px] tabular-nums text-neutral-600">
                      {idx + 1}
                    </td>
                    <td
                      className={`text-neutral-200 ${
                        wrapLines ? "whitespace-pre-wrap break-words" : "whitespace-pre"
                      }`}
                    >
                      {line || "\u00a0"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="border-b border-[#1f1f1f] bg-black">
        {renderToolbar(false)}
        {renderBody("max-h-[480px]")}
      </div>

      {fullscreen && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-[#050505]"
          role="dialog"
          aria-modal="true"
          aria-label={filename}
        >
          {renderToolbar(true)}
          {renderBody("flex-1")}
        </div>
      )}
    </>
  );
}
