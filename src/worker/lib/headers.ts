const UNSAFE_INLINE_MIMES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
  "application/xml",
  "text/xml",
  "text/css",
]);

const SAFE_INLINE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "application/json",
  "text/csv",
]);

const DANGEROUS_EXTENSIONS = new Set([
  "html",
  "htm",
  "xhtml",
  "svg",
  "svgz",
  "js",
  "mjs",
  "cjs",
  "xml",
  "xsl",
  "xslt",
  "css",
]);

export function sanitizeFilename(raw: string): string {
  const withoutControls = Array.from(raw)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join("");
  const cleaned = withoutControls
    .replace(/[/\\:*?"<>|]/g, "_")
    .trim();

  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "download.bin";
  }
  return cleaned.length > 255 ? cleaned.slice(0, 255) : cleaned;
}

export function normalizeMimeType(raw?: string): string {
  if (!raw) return "application/octet-stream";
  const base = raw.split(";")[0].trim().toLowerCase();
  return base || "application/octet-stream";
}

function getExtension(filename: string): string {
  const idx = filename.lastIndexOf(".");
  if (idx < 0 || idx === filename.length - 1) return "";
  return filename.slice(idx + 1).toLowerCase();
}

export function isInlineSafe(mimeType: string, filename: string): boolean {
  const mime = normalizeMimeType(mimeType);
  if (UNSAFE_INLINE_MIMES.has(mime)) return false;
  if (DANGEROUS_EXTENSIONS.has(getExtension(filename))) return false;
  return SAFE_INLINE_MIMES.has(mime);
}

function encodeRfc5987(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) =>
    "%" + ch.charCodeAt(0).toString(16).toUpperCase(),
  );
}

export function buildContentDisposition(
  filename: string,
  disposition: "attachment" | "inline",
): string {
  const safe = sanitizeFilename(filename);
  const asciiFallback = safe.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "_");
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987(safe)}`;
}

export function buildDownloadHeaders(opts: {
  filename: string;
  mimeType: string;
  etag: string;
  wantsInline: boolean;
  isLimitedDownloads: boolean;
}): Headers {
  const headers = new Headers();
  const mime = normalizeMimeType(opts.mimeType);
  const safeToInline = opts.wantsInline && isInlineSafe(mime, opts.filename);

  headers.set("Content-Type", mime);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set(
    "Content-Security-Policy",
    safeToInline && mime === "application/pdf"
      ? "default-src 'self'; object-src 'self'; script-src 'none'"
      : "sandbox; default-src 'none'",
  );
  headers.set(
    "Content-Disposition",
    buildContentDisposition(
      opts.filename,
      safeToInline ? "inline" : "attachment",
    ),
  );
  headers.set("Accept-Ranges", "bytes");
  headers.set("ETag", opts.etag);
  headers.set(
    "Cache-Control",
    opts.isLimitedDownloads ? "private, no-store" : "private, max-age=300",
  );
  return headers;
}

export interface ParsedByteRange {
  offset: number;
  length: number;
  start: number;
  end: number;
}

/**
 * Parse a single HTTP Byte Range header.
 * Returns null if header is absent, "invalid" if malformed or unsatisfiable.
 */
export function parseRangeHeader(
  rangeHeader: string | undefined,
  totalSize: number,
): ParsedByteRange | null | "invalid" {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return "invalid";

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) return "invalid";
  if (totalSize <= 0) return "invalid";

  if (!startStr && endStr) {
    // Suffix range: bytes=-500
    const suffix = Number(endStr);
    if (!Number.isInteger(suffix) || suffix <= 0) return "invalid";
    const length = Math.min(suffix, totalSize);
    const start = totalSize - length;
    return { offset: start, length, start, end: totalSize - 1 };
  }

  const start = Number(startStr);
  if (!Number.isInteger(start) || start < 0 || start >= totalSize) {
    return "invalid";
  }

  if (!endStr) {
    const length = totalSize - start;
    return { offset: start, length, start, end: totalSize - 1 };
  }

  const rawEnd = Number(endStr);
  if (!Number.isInteger(rawEnd) || rawEnd < start) {
    return "invalid";
  }

  const end = Math.min(rawEnd, totalSize - 1);
  return { offset: start, length: end - start + 1, start, end };
}
