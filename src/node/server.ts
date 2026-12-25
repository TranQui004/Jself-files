import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { serve } from "@hono/node-server";
import { app } from "../worker/index";
import { runGarbageCollection } from "../worker/services/gc";
import type { WorkerEnv } from "../worker/types";
import { createSqliteD1Adapter } from "./d1-sqlite";
import { createLocalDiskR2Adapter } from "./storage-local";
import { createS3R2Adapter } from "./storage-s3";

const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = path.resolve(process.env.DATA_DIR || "./data");
const CLIENT_DIR = path.resolve(process.env.CLIENT_DIR || "./dist/client");
const MIGRATIONS_DIR = path.resolve(process.env.MIGRATIONS_DIR || "./migrations");
const STORAGE_BACKEND = (process.env.STORAGE_BACKEND || "local").toLowerCase();

const MIME_BY_EXT: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const SPA_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' https://*.r2.cloudflarestorage.com; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
};

const { db, close: closeDb } = createSqliteD1Adapter(
  path.join(DATA_DIR, "jself-files.sqlite"),
  MIGRATIONS_DIR,
);

let bucket: R2Bucket;
if (STORAGE_BACKEND === "s3") {
  const endpoint = process.env.S3_ENDPOINT || "";
  const s3Bucket = process.env.S3_BUCKET || "";
  const accessKeyId = process.env.S3_ACCESS_KEY_ID || "";
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || "";
  if (!endpoint || !s3Bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "STORAGE_BACKEND=s3 requires S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY",
    );
  }
  bucket = createS3R2Adapter({
    endpoint,
    bucket: s3Bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.S3_REGION || "auto",
  });
} else {
  bucket = createLocalDiskR2Adapter(path.join(DATA_DIR, "blobs"));
}

const env = {
  DB: db,
  BUCKET: bucket,
  APP_NAME: process.env.APP_NAME || "Jself-files",
  ACCESS_MODE: (process.env.ACCESS_MODE as string | undefined) === "public" ? "public" : "private",
  MAX_FILE_SIZE_BYTES: process.env.MAX_FILE_SIZE_BYTES || "104857600",
  MAX_STORAGE_BYTES: process.env.MAX_STORAGE_BYTES || "9000000000",
  OWNER_PASSCODE: process.env.OWNER_PASSCODE || "",
  UPLOAD_SIGNING_SECRET: process.env.UPLOAD_SIGNING_SECRET,
} as WorkerEnv;

async function serveStatic(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const decodedPath = decodeURIComponent(url.pathname);
  const candidate = path.resolve(CLIENT_DIR, `.${decodedPath}`);

  if (
    candidate.startsWith(CLIENT_DIR + path.sep) &&
    fs.existsSync(candidate) &&
    fs.statSync(candidate).isFile()
  ) {
    const ext = path.extname(candidate).toLowerCase();
    const contentType = MIME_BY_EXT[ext] || "application/octet-stream";
    const stat = await fsp.stat(candidate);
    const stream = Readable.toWeb(
      fs.createReadStream(candidate),
    ) as ReadableStream<Uint8Array>;
    return new Response(stream, {
      status: 200,
      headers: {
        ...SPA_HEADERS,
        "Content-Type": contentType,
        "Content-Length": String(stat.size),
        "Cache-Control": decodedPath.startsWith("/assets/")
          ? "public, max-age=31536000, immutable"
          : "public, max-age=0, must-revalidate",
      },
    });
  }

  // SPA fallback to index.html
  const indexHtml = path.join(CLIENT_DIR, "index.html");
  if (!fs.existsSync(indexHtml)) {
    return new Response("Frontend build not found. Run pnpm run build.", {
      status: 500,
    });
  }
  const html = await fsp.readFile(indexHtml);
  return new Response(html, {
    status: 200,
    headers: {
      ...SPA_HEADERS,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}

const server = serve(
  {
    port: PORT,
    fetch: async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (
        pathname.startsWith("/api/") ||
        pathname.startsWith("/d/") ||
        pathname.startsWith("/.env") ||
        pathname.startsWith("/.git") ||
        pathname === "/.dev.vars"
      ) {
        return app.fetch(request, env);
      }
      return serveStatic(request);
    },
  },
  (info) => {
    console.log(
      JSON.stringify({
        message: "jself-files node server started",
        port: info.port,
        storage: STORAGE_BACKEND,
        dataDir: DATA_DIR,
        accessMode: env.ACCESS_MODE,
      }),
    );
  },
);

// Hourly Garbage Collection loop
const gcTimer = setInterval(() => {
  void runGarbageCollection(env).catch((err) => {
    console.error(
      JSON.stringify({
        message: "scheduled gc error",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  });
}, 60 * 60 * 1000);
gcTimer.unref();

const shutdown = () => {
  clearInterval(gcTimer);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
