import { AwsClient } from "aws4fetch";

export interface S3StorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region?: string;
}

/**
 * S3-compatible R2Bucket adapter for Docker self-hosting with Backblaze B2,
 * MinIO, Garage, or AWS S3.
 */
export function createS3R2Adapter(config: S3StorageConfig): R2Bucket {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    service: "s3",
    region: config.region || "auto",
  });

  const base = config.endpoint.replace(/\/+$/, "");
  const objectUrl = (key: string) =>
    `${base}/${encodeURIComponent(config.bucket)}/${key
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;

  const adapter = {
    async head(key: string) {
      const res = await client.fetch(objectUrl(key), { method: "HEAD" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`S3 HEAD failed (${res.status})`);
      const size = Number(res.headers.get("Content-Length") || 0);
      const etag = res.headers.get("ETag") || `"${size}"`;
      return {
        key,
        size,
        etag,
        httpEtag: etag,
        httpMetadata: {
          contentType: res.headers.get("Content-Type") || undefined,
        },
      };
    },

    async get(
      key: string,
      options?: { range?: { offset?: number; length?: number } },
    ) {
      const headers: Record<string, string> = {};
      if (options?.range && options.range.offset !== undefined) {
        const start = options.range.offset;
        const end =
          options.range.length !== undefined
            ? start + options.range.length - 1
            : "";
        headers.Range = `bytes=${start}-${end}`;
      }
      const res = await client.fetch(objectUrl(key), {
        method: "GET",
        headers,
      });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) {
        throw new Error(`S3 GET failed (${res.status})`);
      }
      const size = Number(res.headers.get("Content-Length") || 0);
      const etag = res.headers.get("ETag") || `"${size}"`;
      return {
        key,
        size,
        etag,
        httpEtag: etag,
        httpMetadata: {
          contentType: res.headers.get("Content-Type") || undefined,
        },
        body: res.body,
      };
    },

    async put(
      key: string,
      value: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | string,
      options?: { httpMetadata?: { contentType?: string } },
    ) {
      const contentType =
        options?.httpMetadata?.contentType || "application/octet-stream";
      const res = await client.fetch(objectUrl(key), {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: value as BodyInit,
        // Required by Node.js undici when sending a ReadableStream body
        duplex: "half",
      } as RequestInit);
      if (!res.ok) {
        throw new Error(`S3 PUT failed (${res.status})`);
      }
      const etag = res.headers.get("ETag") || '"uploaded"';
      const head = await adapter.head(key);
      return {
        key,
        size: head?.size ?? 0,
        etag,
        httpEtag: etag,
        httpMetadata: { contentType },
      };
    },

    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      await Promise.all(
        list.map((k) =>
          client.fetch(objectUrl(k), { method: "DELETE" }).catch(() => undefined),
        ),
      );
    },
  };

  return adapter as unknown as R2Bucket;
}
