import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

function safeResolveKey(rootDir: string, key: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, key);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(resolvedRoot + path.sep)
  ) {
    throw new Error("Invalid storage key path");
  }
  return resolvedTarget;
}

function makeObjectMeta(key: string, size: number, etag: string, contentType?: string) {
  return {
    key,
    size,
    etag,
    httpEtag: `"${etag}"`,
    version: "local",
    uploaded: new Date(),
    httpMetadata: contentType ? { contentType } : {},
    customMetadata: {},
    checksums: {},
    storageClass: "Standard",
  };
}

export function createLocalDiskR2Adapter(dataDir: string): R2Bucket {
  const rootDir = path.resolve(dataDir);
  fs.mkdirSync(rootDir, { recursive: true });

  const adapter = {
    async head(key: string) {
      const target = safeResolveKey(rootDir, key);
      try {
        const stat = await fsp.stat(target);
        const etag = `${stat.size}-${Math.floor(stat.mtimeMs)}`;
        return makeObjectMeta(key, stat.size, etag);
      } catch {
        return null;
      }
    },

    async get(key: string, options?: { range?: { offset?: number; length?: number } }) {
      const target = safeResolveKey(rootDir, key);
      let stat: fs.Stats;
      try {
        stat = await fsp.stat(target);
      } catch {
        return null;
      }

      const range = options?.range;
      const start = range?.offset ?? 0;
      const end =
        range?.length !== undefined
          ? Math.min(stat.size - 1, start + range.length - 1)
          : stat.size - 1;

      const nodeStream =
        stat.size > 0
          ? fs.createReadStream(target, { start, end })
          : Readable.from([]);
      const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>;
      const etag = `${stat.size}-${Math.floor(stat.mtimeMs)}`;

      return {
        ...makeObjectMeta(key, stat.size, etag),
        body: webStream,
        bodyUsed: false,
        async arrayBuffer() {
          return fsp.readFile(target).then((b) =>
            b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
          );
        },
        async text() {
          return fsp.readFile(target, "utf8");
        },
        async json<T>() {
          return JSON.parse(await fsp.readFile(target, "utf8")) as T;
        },
        async blob() {
          const buf = await fsp.readFile(target);
          return new Blob([buf]);
        },
      };
    },

    async put(
      key: string,
      value: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | string,
      options?: {
        sha256?: string;
        httpMetadata?: { contentType?: string };
      },
    ) {
      const target = safeResolveKey(rootDir, key);
      await fsp.mkdir(path.dirname(target), { recursive: true });
      const tmpPath = `${target}.${crypto.randomBytes(6).toString("hex")}.tmp`;
      const hash = crypto.createHash("sha256");
      let totalSize = 0;

      const out = fs.createWriteStream(tmpPath);
      try {
        if (value instanceof ReadableStream) {
          const reader = value.getReader();
          while (true) {
            const { done, value: chunk } = await reader.read();
            if (done) break;
            hash.update(chunk);
            totalSize += chunk.byteLength;
            if (!out.write(chunk)) {
              await new Promise<void>((resolve) => out.once("drain", resolve));
            }
          }
        } else {
          const buf =
            typeof value === "string"
              ? Buffer.from(value, "utf8")
              : value instanceof Uint8Array
                ? Buffer.from(value.buffer, value.byteOffset, value.byteLength)
                : Buffer.from(value);
          hash.update(buf);
          totalSize = buf.byteLength;
          out.write(buf);
        }

        await new Promise<void>((resolve, reject) => {
          out.end(() => resolve());
          out.on("error", reject);
        });

        const actualSha256 = hash.digest("hex");
        if (
          options?.sha256 &&
          actualSha256.toLowerCase() !== options.sha256.toLowerCase()
        ) {
          await fsp.unlink(tmpPath).catch(() => undefined);
          throw new Error(
            `SHA-256 checksum mismatch (expected ${options.sha256}, got ${actualSha256})`,
          );
        }

        await fsp.rename(tmpPath, target);
        return makeObjectMeta(
          key,
          totalSize,
          actualSha256,
          options?.httpMetadata?.contentType,
        );
      } catch (err) {
        out.destroy();
        await fsp.unlink(tmpPath).catch(() => undefined);
        throw err;
      }
    },

    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) {
        const target = safeResolveKey(rootDir, k);
        await fsp.unlink(target).catch(() => undefined);
      }
    },
  };

  return adapter as unknown as R2Bucket;
}
