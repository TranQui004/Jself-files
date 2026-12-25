import { AwsClient } from "aws4fetch";
import type { WorkerEnv } from "../types";
import type {
  BlobObjectGet,
  BlobObjectHead,
  BlobRangeOptions,
  BlobStorage,
  PresignedPutResult,
} from "./types";

export function blobStorageKey(sha256Hex: string): string {
  const h = sha256Hex.toLowerCase();
  return `blobs/${h.slice(0, 2)}/${h.slice(2, 4)}/${h}`;
}

export class R2BlobStorage implements BlobStorage {
  private readonly bucket: R2Bucket;
  private readonly presignConfig: {
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucketName: string;
  } | null;

  constructor(env: WorkerEnv) {
    this.bucket = env.BUCKET;

    if (
      env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET_NAME
    ) {
      this.presignConfig = {
        accountId: env.R2_ACCOUNT_ID,
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        bucketName: env.R2_BUCKET_NAME,
      };
    } else {
      this.presignConfig = null;
    }
  }

  async head(key: string): Promise<BlobObjectHead | null> {
    const obj = await this.bucket.head(key);
    if (!obj) return null;
    return {
      key: obj.key,
      size: obj.size,
      etag: obj.httpEtag,
      contentType: obj.httpMetadata?.contentType,
    };
  }

  async get(key: string, range?: BlobRangeOptions): Promise<BlobObjectGet | null> {
    const obj = range
      ? await this.bucket.get(key, {
          range: { offset: range.offset, length: range.length },
        })
      : await this.bucket.get(key);

    if (!obj) return null;
    return {
      key: obj.key,
      size: obj.size,
      etag: obj.httpEtag,
      contentType: obj.httpMetadata?.contentType,
      body: obj.body,
    };
  }

  async putStream(
    key: string,
    body: ReadableStream<Uint8Array>,
    opts: {
      sizeBytes: number;
      sha256Hex: string;
      contentType: string;
    },
  ): Promise<BlobObjectHead> {
    let obj: R2Object | null;
    if (typeof FixedLengthStream !== "undefined") {
      // FixedLengthStream lets R2 stream uploads of known length without buffering in Worker memory.
      const fixedStream = new FixedLengthStream(opts.sizeBytes);
      const pipePromise = body.pipeTo(fixedStream.writable);
      const putPromise = this.bucket.put(key, fixedStream.readable, {
        sha256: opts.sha256Hex,
        httpMetadata: {
          contentType: opts.contentType,
        },
      });
      const [, putResult] = await Promise.all([pipePromise, putPromise]);
      obj = putResult;
    } else {
      // Node.js self-host runtime fallback (size & SHA-256 verified inside storage adapter)
      obj = await this.bucket.put(key, body, {
        sha256: opts.sha256Hex,
        httpMetadata: {
          contentType: opts.contentType,
        },
      });
    }

    if (!obj) {
      throw new Error("R2 put returned null object");
    }

    return {
      key: obj.key,
      size: obj.size,
      etag: obj.httpEtag,
      contentType: obj.httpMetadata?.contentType,
    };
  }

  async delete(key: string): Promise<void> {
    await this.bucket.delete(key);
  }

  async deleteMany(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const batchSize = 1000;
    for (let i = 0; i < keys.length; i += batchSize) {
      await this.bucket.delete(keys.slice(i, i + batchSize));
    }
  }

  async createPresignedPutUrl(
    key: string,
    opts: {
      sizeBytes: number;
      contentType: string;
      expiresInSeconds: number;
    },
  ): Promise<PresignedPutResult | null> {
    if (!this.presignConfig) return null;

    const { accountId, accessKeyId, secretAccessKey, bucketName } =
      this.presignConfig;

    const r2 = new AwsClient({
      accessKeyId,
      secretAccessKey,
      service: "s3",
      region: "auto",
    });

    const endpoint = new URL(
      `https://${accountId}.r2.cloudflarestorage.com/${bucketName}/${key}`,
    );
    endpoint.searchParams.set("X-Amz-Expires", String(opts.expiresInSeconds));

    const headers: Record<string, string> = {
      "Content-Type": opts.contentType,
    };

    const signed = await r2.sign(
      new Request(endpoint.toString(), {
        method: "PUT",
        headers,
      }),
      { aws: { signQuery: true } },
    );

    const expiresAt = Math.floor(Date.now() / 1000) + opts.expiresInSeconds;
    return {
      url: signed.url,
      headers,
      expiresAt,
    };
  }
}
