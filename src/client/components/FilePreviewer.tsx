import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  parseCsv,
  parseDocx,
  parsePptx,
  parseXlsx,
  type DocxBlock,
  type ParsedCsv,
  type ParsedSheet,
  type ParsedSlide,
} from "../lib/doc-parser";
import { SafeMarkdown } from "./SafeMarkdown";

export type PreviewKind =
  | "image"
  | "markdown"
  | "text"
  | "csv"
  | "docx"
  | "xlsx"
  | "pptx"
  | "pdf"
  | "video"
  | "audio"
  | "none";

const MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024; // 2 MiB
const MAX_OFFICE_PREVIEW_BYTES = 20 * 1024 * 1024; // 20 MiB

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "avif"]);
const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);
const CSV_EXTS = new Set(["csv", "tsv"]);
const TEXT_EXTS = new Set([
  "txt",
  "log",
  "json",
  "yaml",
  "yml",
  "toml",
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
  if (
    mime === "text/markdown" ||
    mime === "text/x-markdown" ||
    MARKDOWN_EXTS.has(ext)
  ) {
    return "markdown";
  }
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    ext === "docx"
  ) {
    return "docx";
  }
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    ext === "xlsx"
  ) {
    return "xlsx";
  }
  if (
    mime ===
      "application/vnd.openxmlformats-officedocument.presentationml.presentation" ||
    ext === "pptx"
  ) {
    return "pptx";
  }
  if (mime === "text/csv" || mime === "text/tab-separated-values" || CSV_EXTS.has(ext)) {
    return "csv";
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

  // Text / Markdown / CSV state
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textTruncated, setTextTruncated] = useState(false);
  const [parsedCsv, setParsedCsv] = useState<ParsedCsv | null>(null);

  // Office document state
  const [docxBlocks, setDocxBlocks] = useState<DocxBlock[] | null>(null);
  const [xlsxSheets, setXlsxSheets] = useState<ParsedSheet[] | null>(null);
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const [pptxSlides, setPptxSlides] = useState<ParsedSlide[] | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [viewTab, setViewTab] = useState<"rendered" | "raw">("rendered");
  const [wrapLines, setWrapLines] = useState(false);
  const [copied, setCopied] = useState(false);

  // Fullscreen & Zoom/Pan state
  const [fullscreen, setFullscreen] = useState(false);
  const [imageZoom, setImageZoom] = useState(100);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);
  const [docZoom, setDocZoom] = useState(100);

  const inlineImageStageRef = useRef<HTMLDivElement | null>(null);
  const modalImageStageRef = useRef<HTMLDivElement | null>(null);
  const inlineDocStageRef = useRef<HTMLDivElement | null>(null);
  const modalDocStageRef = useRef<HTMLDivElement | null>(null);

  const resetImageView = useCallback(() => {
    setImageZoom(100);
    setPan({ x: 0, y: 0 });
  }, []);

  // Load text / markdown / csv / office content
  useEffect(() => {
    const isTextKind = kind === "markdown" || kind === "text" || kind === "csv";
    const isOfficeKind = kind === "docx" || kind === "xlsx" || kind === "pptx";
    if (!isTextKind && !isOfficeKind) return;

    let active = true;
    setLoading(true);
    setError(null);
    setTextTruncated(false);
    setTextContent(null);
    setParsedCsv(null);
    setDocxBlocks(null);
    setXlsxSheets(null);
    setActiveSheetIdx(0);
    setPptxSlides(null);

    (async () => {
      try {
        if (isOfficeKind) {
          if (sizeBytes > MAX_OFFICE_PREVIEW_BYTES) {
            throw new Error(
              "File is larger than 20 MB. Download to open it locally.",
            );
          }
          let buffer: ArrayBuffer;
          if (decryptedBlob) {
            buffer = await decryptedBlob.arrayBuffer();
          } else {
            const res = await fetch(sourceUrl, { credentials: "same-origin" });
            if (!res.ok) throw new Error(`Failed to load preview (${res.status})`);
            buffer = await res.arrayBuffer();
          }
          if (!active) return;
          if (kind === "docx") {
            setDocxBlocks(parseDocx(buffer));
          } else if (kind === "xlsx") {
            setXlsxSheets(parseXlsx(buffer));
          } else {
            setPptxSlides(parsePptx(buffer));
          }
          return;
        }

        let txt = "";
        let truncated = false;
        if (decryptedBlob) {
          const slice =
            decryptedBlob.size > MAX_TEXT_PREVIEW_BYTES
              ? decryptedBlob.slice(0, MAX_TEXT_PREVIEW_BYTES)
              : decryptedBlob;
          txt = await slice.text();
          truncated = decryptedBlob.size > MAX_TEXT_PREVIEW_BYTES;
        } else {
          const res = await fetch(sourceUrl, { credentials: "same-origin" });
          if (!res.ok) throw new Error(`Failed to load preview (${res.status})`);
          const buf = await res.arrayBuffer();
          truncated = buf.byteLength > MAX_TEXT_PREVIEW_BYTES;
          txt = new TextDecoder("utf-8", { fatal: false }).decode(
            truncated ? buf.slice(0, MAX_TEXT_PREVIEW_BYTES) : buf,
          );
        }
        if (!active) return;
        setTextContent(txt);
        setTextTruncated(truncated);
        if (kind === "csv") {
          const ext = getExt(filename);
          const delimiter =
            ext === "tsv" || mimeType.includes("tab-separated") ? "\t" : ",";
          setParsedCsv(parseCsv(txt, delimiter));
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load preview.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [kind, sourceUrl, decryptedBlob, filename, mimeType, sizeBytes]);

  // Non-passive wheel zoom for images (25% - 500%)
  useEffect(() => {
    if (kind !== "image") return;
    const attach = (el: HTMLDivElement | null) => {
      if (!el) return undefined;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        setImageZoom((prev) => {
          const next = Math.round(Math.max(25, Math.min(500, prev * factor)));
          if (next <= 100) setPan({ x: 0, y: 0 });
          return next;
        });
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => el.removeEventListener("wheel", onWheel);
    };
    const c1 = attach(inlineImageStageRef.current);
    const c2 = attach(modalImageStageRef.current);
    return () => {
      c1?.();
      c2?.();
    };
  }, [kind, fullscreen]);

  // Non-passive Ctrl+Wheel / trackpad pinch zoom for documents (50% - 250%)
  useEffect(() => {
    if (kind === "image" || kind === "video" || kind === "audio" || kind === "none") {
      return;
    }
    const attach = (el: HTMLDivElement | null) => {
      if (!el) return undefined;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        const step = e.deltaY < 0 ? 10 : -10;
        setDocZoom((prev) => Math.max(50, Math.min(250, prev + step)));
      };
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => el.removeEventListener("wheel", onWheel);
    };
    const c1 = attach(inlineDocStageRef.current);
    const c2 = attach(modalDocStageRef.current);
    return () => {
      c1?.();
      c2?.();
    };
  }, [kind, fullscreen]);

  // Keyboard shortcuts in fullscreen
  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFullscreen(false);
      } else if (kind === "image") {
        if (e.key === "+" || e.key === "=") {
          setImageZoom((z) => Math.min(500, z + 25));
        } else if (e.key === "-") {
          setImageZoom((z) => {
            const next = Math.max(25, z - 25);
            if (next <= 100) setPan({ x: 0, y: 0 });
            return next;
          });
        } else if (e.key === "0") {
          resetImageView();
        }
      } else if (e.key === "+" || e.key === "=") {
        setDocZoom((z) => Math.min(250, z + 10));
      } else if (e.key === "-") {
        setDocZoom((z) => Math.max(50, z - 10));
      } else if (e.key === "0") {
        setDocZoom(100);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullscreen, kind, resetImageView]);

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

  const handlePointerDown = (e: React.PointerEvent<HTMLImageElement>) => {
    if (imageZoom <= 100) return;
    e.preventDefault();
    setDragging(true);
    dragOriginRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLImageElement>) => {
    if (!dragging || !dragOriginRef.current) return;
    setPan({
      x: dragOriginRef.current.px + (e.clientX - dragOriginRef.current.x),
      y: dragOriginRef.current.py + (e.clientY - dragOriginRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setDragging(false);
    dragOriginRef.current = null;
  };

  if (kind === "none") return null;

  if (kind === "video") {
    return (
      <div
        className="border-b p-3"
        style={{ backgroundColor: "var(--bg-well)", borderColor: "var(--border)" }}
      >
        <video
          src={sourceUrl}
          controls
          className="mx-auto max-h-[460px] w-full rounded-lg bg-black"
        />
      </div>
    );
  }

  if (kind === "audio") {
    return (
      <div
        className="border-b p-4"
        style={{ backgroundColor: "var(--bg-well)", borderColor: "var(--border)" }}
      >
        <audio src={sourceUrl} controls className="w-full" />
      </div>
    );
  }

  const renderDocZoomControls = () => (
    <div className="inline-flex items-center gap-1">
      <button
        type="button"
        onClick={() => setDocZoom((z) => Math.max(50, z - 10))}
        aria-label="Zoom out document"
        className="inline-flex h-6 w-6 items-center justify-center rounded border transition hover:opacity-80"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-secondary)",
        }}
      >
        <ZoomOut className="h-3 w-3" />
      </button>
      <span
        className="w-10 text-center text-[10.5px] tabular-nums"
        style={{ color: "var(--text-secondary)" }}
      >
        {docZoom}%
      </span>
      <button
        type="button"
        onClick={() => setDocZoom((z) => Math.min(250, z + 10))}
        aria-label="Zoom in document"
        className="inline-flex h-6 w-6 items-center justify-center rounded border transition hover:opacity-80"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-secondary)",
        }}
      >
        <ZoomIn className="h-3 w-3" />
      </button>
      {docZoom !== 100 && (
        <button
          type="button"
          onClick={() => setDocZoom(100)}
          title="Reset zoom"
          className="inline-flex h-6 items-center rounded border px-1.5 text-[10px] transition hover:opacity-80"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            color: "var(--text-secondary)",
          }}
        >
          Reset
        </button>
      )}
    </div>
  );

  // PDF Preview
  if (kind === "pdf") {
    const renderPdfBody = (heightClass: string, ref: React.RefObject<HTMLDivElement | null>) => (
      <div
        ref={ref}
        className={`${heightClass} overflow-auto`}
        style={{ backgroundColor: "var(--bg-well)" }}
      >
        <div
          className="mx-auto transition-all"
          style={{
            width: `${Math.max(100, docZoom)}%`,
            height: `${Math.max(100, docZoom)}%`,
          }}
        >
          <iframe
            src={sourceUrl}
            title={filename}
            className="h-full w-full bg-white"
          />
        </div>
      </div>
    );

    return (
      <>
        <div className="border-b" style={{ borderColor: "var(--border)" }}>
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 font-mono text-[11px]"
            style={{
              backgroundColor: "var(--bg-rail)",
              borderColor: "var(--border)",
              color: "var(--text-muted)",
            }}
          >
            <span>PDF Preview · Ctrl+Scroll to zoom</span>
            <div className="flex items-center gap-2">
              {renderDocZoomControls()}
              <button
                type="button"
                onClick={() => setFullscreen(true)}
                className="inline-flex items-center gap-1 transition hover:opacity-80"
                style={{ color: "var(--text-primary)" }}
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Fullscreen
              </button>
            </div>
          </div>
          {renderPdfBody("h-[520px]", inlineDocStageRef)}
        </div>

        {fullscreen && (
          <div
            className="fixed inset-0 z-50 flex flex-col"
            style={{ backgroundColor: "var(--bg-canvas)" }}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5"
              style={{
                backgroundColor: "var(--bg-rail)",
                borderColor: "var(--border)",
              }}
            >
              <span className="truncate font-mono text-xs" style={{ color: "var(--text-primary)" }}>
                {filename}
              </span>
              <div className="flex items-center gap-2">
                {renderDocZoomControls()}
                <button
                  type="button"
                  onClick={() => setFullscreen(false)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border)",
                    color: "var(--text-primary)",
                  }}
                >
                  <X className="h-3.5 w-3.5" />
                  Close
                </button>
              </div>
            </div>
            {renderPdfBody("flex-1", modalDocStageRef)}
          </div>
        )}
      </>
    );
  }

  // Image Preview with Free Scroll-to-Zoom & Drag-to-Pan
  if (kind === "image") {
    const renderZoomControls = (inModal: boolean) => (
      <div className="flex items-center gap-1.5 font-mono text-xs">
        <button
          type="button"
          onClick={() =>
            setImageZoom((z) => {
              const next = Math.max(25, z - 25);
              if (next <= 100) setPan({ x: 0, y: 0 });
              return next;
            })
          }
          aria-label="Zoom out"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-80"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            color: "var(--text-secondary)",
          }}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <span
          className="w-11 text-center text-[11px] tabular-nums"
          style={{ color: "var(--text-primary)" }}
        >
          {imageZoom}%
        </span>
        <button
          type="button"
          onClick={() => setImageZoom((z) => Math.min(500, z + 25))}
          aria-label="Zoom in"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-80"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            color: "var(--text-secondary)",
          }}
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetImageView}
          title="Reset zoom (0)"
          className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition hover:opacity-80"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border)",
            color: "var(--text-secondary)",
          }}
        >
          <RotateCcw className="h-3 w-3" />
          Fit
        </button>
        {inModal ? (
          <>
            <a
              href={downloadUrl}
              download={filename}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition hover:opacity-90"
              style={{
                backgroundColor: "var(--cta-bg)",
                color: "var(--cta-fg)",
              }}
            >
              <Download className="h-3 w-3" />
              Download
            </a>
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              aria-label="Close fullscreen"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border transition hover:opacity-80"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
                color: "var(--text-primary)",
              }}
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            className="inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] transition hover:opacity-80"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
              color: "var(--text-primary)",
            }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            Fullscreen
          </button>
        )}
      </div>
    );

    const imgStyle = {
      transform: `translate(${pan.x}px, ${pan.y}px) scale(${imageZoom / 100})`,
      transformOrigin: "center center",
      cursor: imageZoom > 100 ? (dragging ? "grabbing" : "grab") : "zoom-in",
      transition: dragging ? "none" : "transform 120ms ease-out",
    };

    return (
      <>
        <div className="border-b" style={{ borderColor: "var(--border)" }}>
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 font-mono text-[11px]"
            style={{
              backgroundColor: "var(--bg-rail)",
              borderColor: "var(--border)",
              color: "var(--text-muted)",
            }}
          >
            <span>
              Image
              {naturalDims ? ` · ${naturalDims.w}×${naturalDims.h}px` : ""}
              <span className="hidden sm:inline"> · Scroll to zoom</span>
            </span>
            {renderZoomControls(false)}
          </div>
          <div
            ref={inlineImageStageRef}
            className="flex h-[460px] items-center justify-center overflow-hidden p-3 select-none"
            style={{ backgroundColor: "var(--bg-well)" }}
          >
            <img
              src={sourceUrl}
              alt={filename}
              draggable={false}
              onLoad={(e) =>
                setNaturalDims({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onDoubleClick={() =>
                imageZoom === 100 ? setImageZoom(200) : resetImageView()
              }
              style={imgStyle}
              className="max-h-full max-w-full object-contain select-none"
            />
          </div>
        </div>

        {fullscreen && (
          <div
            className="fixed inset-0 z-50 flex flex-col"
            style={{ backgroundColor: "var(--bg-canvas)" }}
            role="dialog"
            aria-modal="true"
            aria-label={filename}
          >
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5"
              style={{
                backgroundColor: "var(--bg-rail)",
                borderColor: "var(--border)",
              }}
            >
              <div className="min-w-0">
                <p className="truncate font-mono text-xs" style={{ color: "var(--text-primary)" }}>
                  {filename}
                </p>
                <p className="font-mono text-[10px]" style={{ color: "var(--text-muted)" }}>
                  {naturalDims ? `${naturalDims.w}×${naturalDims.h}px · ` : ""}
                  {formatBytes(sizeBytes)} · Scroll to zoom, drag to pan
                </p>
              </div>
              {renderZoomControls(true)}
            </div>

            <div
              ref={modalImageStageRef}
              className="flex flex-1 items-center justify-center overflow-hidden p-6 select-none"
              style={{ backgroundColor: "var(--bg-well)" }}
              onClick={() => {
                if (imageZoom === 100) setFullscreen(false);
              }}
            >
              <img
                src={sourceUrl}
                alt={filename}
                draggable={false}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onDoubleClick={() =>
                  imageZoom === 100 ? setImageZoom(200) : resetImageView()
                }
                style={imgStyle}
                className="max-h-full max-w-full object-contain select-none"
              />
            </div>
          </div>
        )}
      </>
    );
  }

  // Document, Spreadsheet, Presentation, Markdown, CSV & Text Viewer
  const lines =
    textContent !== null ? textContent.replace(/\r\n/g, "\n").split("\n") : [];
  const hasToggle = kind === "markdown" || kind === "csv";
  const labelByKind: Record<PreviewKind, string> = {
    docx: "Word Document (.docx)",
    xlsx: "Spreadsheet (.xlsx)",
    pptx: "Presentation (.pptx)",
    csv: `Table · ${parsedCsv?.rows.length ?? 0} rows`,
    markdown: "Markdown",
    text: `Text · ${lines.length} lines · ${formatBytes(sizeBytes)}`,
    image: "Image",
    pdf: "PDF",
    video: "Video",
    audio: "Audio",
    none: "File",
  };

  const renderToolbar = (inModal: boolean) => (
    <div
      className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5 font-mono text-[11px]"
      style={{
        backgroundColor: "var(--bg-rail)",
        borderColor: "var(--border)",
        color: "var(--text-muted)",
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        {hasToggle ? (
          <div
            className="inline-flex rounded-md border p-0.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
            }}
          >
            <button
              type="button"
              onClick={() => setViewTab("rendered")}
              className="rounded px-2 py-0.5 transition"
              style={{
                backgroundColor:
                  viewTab === "rendered" ? "var(--bg-elevated)" : "transparent",
                color:
                  viewTab === "rendered"
                    ? "var(--text-primary)"
                    : "var(--text-muted)",
              }}
            >
              {kind === "csv" ? "Table" : "Rendered"}
            </button>
            <button
              type="button"
              onClick={() => setViewTab("raw")}
              className="rounded px-2 py-0.5 transition"
              style={{
                backgroundColor:
                  viewTab === "raw" ? "var(--bg-elevated)" : "transparent",
                color:
                  viewTab === "raw"
                    ? "var(--text-primary)"
                    : "var(--text-muted)",
              }}
            >
              Raw
            </button>
          </div>
        ) : (
          <span>{labelByKind[kind]}</span>
        )}
        <span className="hidden text-[10px] sm:inline">· Ctrl+Scroll zoom</span>
      </div>

      <div className="flex items-center gap-2">
        {renderDocZoomControls()}
        {(kind === "text" || (hasToggle && viewTab === "raw")) && (
          <button
            type="button"
            onClick={() => setWrapLines((v) => !v)}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition hover:opacity-80"
            style={{
              backgroundColor: wrapLines ? "var(--bg-elevated)" : "transparent",
              color: wrapLines ? "var(--text-primary)" : "var(--text-secondary)",
            }}
          >
            <WrapText className="h-3 w-3" />
            Wrap
          </button>
        )}
        {textContent !== null && (
          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="inline-flex items-center gap-1 transition hover:opacity-80"
            style={{
              color: copied ? "var(--accent)" : "var(--text-secondary)",
            }}
          >
            {copied ? (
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
        )}
        <button
          type="button"
          onClick={() => setFullscreen(!inModal)}
          className="inline-flex items-center gap-1 transition hover:opacity-80"
          style={{ color: "var(--text-primary)" }}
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

  const renderGridTable = (rows: string[][], truncated: boolean) => {
    if (rows.length === 0) {
      return (
        <p className="p-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
          This sheet is empty.
        </p>
      );
    }
    const headers = rows[0];
    const bodyRows = rows.slice(1);
    return (
      <div className="space-y-2 p-4">
        {truncated && (
          <p
            className="rounded-lg border px-3 py-1.5 text-xs"
            style={{
              backgroundColor: "var(--warn-soft)",
              borderColor: "var(--warn-border)",
              color: "var(--warn)",
            }}
          >
            Showing first 500 rows (up to 40 columns). Download to view the full file.
          </p>
        )}
        <div
          className="overflow-x-auto rounded-lg border"
          style={{ borderColor: "var(--border)" }}
        >
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b"
                style={{
                  backgroundColor: "var(--bg-rail)",
                  borderColor: "var(--border)",
                  color: "var(--text-primary)",
                }}
              >
                {headers.map((h, i) => (
                  <th key={i} className="whitespace-nowrap px-3 py-2 font-medium">
                    {h || `Col ${i + 1}`}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
              {bodyRows.map((row, ri) => (
                <tr
                  key={ri}
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border)",
                  }}
                >
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className="whitespace-nowrap px-3 py-1.5"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {row[ci] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderBody = (
    maxHeightClass: string,
    stageRef: React.RefObject<HTMLDivElement | null>,
  ) => {
    if (loading) {
      return (
        <div
          className="flex items-center justify-center gap-2 py-14 font-mono text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Loading preview…
        </div>
      );
    }
    if (error) {
      return (
        <div className="p-5 text-xs" style={{ color: "var(--danger)" }}>
          {error}
        </div>
      );
    }

    const zoomStyle =
      docZoom === 100
        ? undefined
        : {
            fontSize: `${docZoom}%`,
            zoom: docZoom / 100,
          };

    return (
      <div
        ref={stageRef}
        className={`${maxHeightClass} overflow-auto`}
        style={{ backgroundColor: "var(--bg-code)" }}
      >
        {textTruncated && (
          <div
            className="border-b px-4 py-2 text-xs"
            style={{
              backgroundColor: "var(--warn-soft)",
              borderColor: "var(--warn-border)",
              color: "var(--warn)",
            }}
          >
            Showing the first 2 MiB of this file. Download to view the full contents.
          </div>
        )}

        <div style={zoomStyle}>
          {kind === "docx" && docxBlocks && (
            <div className="mx-auto max-w-3xl space-y-4 p-6">
              {docxBlocks.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  No readable text content found in this document.
                </p>
              ) : (
                docxBlocks.map((block, idx) => {
                  if (block.type === "heading") {
                    return (
                      <h3
                        key={idx}
                        className={
                          block.level <= 1
                            ? "border-b pb-2 text-xl font-semibold tracking-[-0.02em]"
                            : block.level === 2
                              ? "pt-2 text-lg font-semibold tracking-[-0.02em]"
                              : "pt-1 text-base font-medium"
                        }
                        style={{
                          color: "var(--text-primary)",
                          borderColor: "var(--border)",
                        }}
                      >
                        {block.text}
                      </h3>
                    );
                  }
                  if (block.type === "paragraph") {
                    return (
                      <p
                        key={idx}
                        className="text-sm leading-7 whitespace-pre-wrap"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {block.runs.map((r, ri) => (
                          <span
                            key={ri}
                            style={{
                              fontWeight: r.bold ? 600 : undefined,
                              fontStyle: r.italic ? "italic" : undefined,
                              color: r.bold ? "var(--text-primary)" : undefined,
                            }}
                          >
                            {r.text}
                          </span>
                        ))}
                      </p>
                    );
                  }
                  return (
                    <div
                      key={idx}
                      className="overflow-x-auto rounded-lg border"
                      style={{ borderColor: "var(--border)" }}
                    >
                      <table className="w-full border-collapse text-left text-xs">
                        <tbody className="divide-y" style={{ borderColor: "var(--border)" }}>
                          {block.rows.map((row, ri) => (
                            <tr
                              key={ri}
                              style={{
                                backgroundColor:
                                  ri === 0 ? "var(--bg-rail)" : "var(--bg-surface)",
                                borderColor: "var(--border)",
                              }}
                            >
                              {row.map((cell, ci) => (
                                <td
                                  key={ci}
                                  className={`px-3 py-2 whitespace-pre-wrap ${
                                    ri === 0 ? "font-medium" : ""
                                  }`}
                                  style={{
                                    color:
                                      ri === 0
                                        ? "var(--text-primary)"
                                        : "var(--text-secondary)",
                                  }}
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {kind === "xlsx" && xlsxSheets && (
            <div>
              {xlsxSheets.length > 1 && (
                <div
                  className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b px-3 py-2"
                  style={{
                    backgroundColor: "var(--bg-rail)",
                    borderColor: "var(--border)",
                  }}
                >
                  {xlsxSheets.map((s, si) => (
                    <button
                      key={s.name}
                      type="button"
                      onClick={() => setActiveSheetIdx(si)}
                      className="shrink-0 rounded-md border px-2.5 py-1 text-xs transition"
                      style={{
                        backgroundColor:
                          si === activeSheetIdx ? "var(--bg-surface)" : "transparent",
                        borderColor:
                          si === activeSheetIdx ? "var(--border-strong)" : "transparent",
                        color:
                          si === activeSheetIdx
                            ? "var(--text-primary)"
                            : "var(--text-muted)",
                        fontWeight: si === activeSheetIdx ? 500 : 400,
                      }}
                    >
                      {s.name}
                    </button>
                  ))}
                </div>
              )}
              {xlsxSheets[activeSheetIdx] &&
                renderGridTable(
                  xlsxSheets[activeSheetIdx].rows,
                  xlsxSheets[activeSheetIdx].truncated,
                )}
            </div>
          )}

          {kind === "pptx" && pptxSlides && (
            <div className="mx-auto max-w-3xl space-y-4 p-5">
              {pptxSlides.map((slide) => (
                <div
                  key={slide.slideNumber}
                  className="rounded-xl border p-5"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border)",
                  }}
                >
                  <p
                    className="mb-3 font-mono text-[10.5px] uppercase tracking-wider"
                    style={{ color: "var(--accent)" }}
                  >
                    Slide {slide.slideNumber}
                  </p>
                  <div className="space-y-2">
                    {slide.lines.length === 0 ? (
                      <p className="text-xs italic" style={{ color: "var(--text-muted)" }}>
                        (No text on this slide)
                      </p>
                    ) : (
                      slide.lines.map((line, li) => (
                        <p
                          key={li}
                          className={
                            li === 0
                              ? "text-base font-semibold"
                              : "text-sm leading-relaxed"
                          }
                          style={{
                            color:
                              li === 0
                                ? "var(--text-primary)"
                                : "var(--text-secondary)",
                          }}
                        >
                          {line}
                        </p>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {kind === "csv" &&
            viewTab === "rendered" &&
            parsedCsv &&
            renderGridTable(parsedCsv.rows, parsedCsv.truncated)}

          {kind === "markdown" && viewTab === "rendered" && textContent !== null && (
            <div className="mx-auto max-w-3xl p-5 sm:p-6">
              <SafeMarkdown content={textContent} />
            </div>
          )}

          {(kind === "text" || (hasToggle && viewTab === "raw")) &&
            textContent !== null && (
              <div className="overflow-x-auto p-3 font-mono text-xs leading-6">
                <table className="w-full border-collapse">
                  <tbody>
                    {lines.map((line, idx) => (
                      <tr key={idx}>
                        <td
                          className="w-10 select-none pr-4 text-right align-top text-[11px] tabular-nums"
                          style={{ color: "var(--text-muted)" }}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className={
                            wrapLines
                              ? "whitespace-pre-wrap break-words"
                              : "whitespace-pre"
                          }
                          style={{ color: "var(--text-primary)" }}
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
      </div>
    );
  };

  return (
    <>
      <div className="border-b" style={{ borderColor: "var(--border)" }}>
        {renderToolbar(false)}
        {renderBody("max-h-[520px]", inlineDocStageRef)}
      </div>

      {fullscreen && (
        <div
          className="fixed inset-0 z-50 flex flex-col"
          style={{ backgroundColor: "var(--bg-canvas)" }}
          role="dialog"
          aria-modal="true"
          aria-label={filename}
        >
          {renderToolbar(true)}
          {renderBody("flex-1", modalDocStageRef)}
        </div>
      )}
    </>
  );
}
