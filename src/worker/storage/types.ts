export interface BlobObjectHead {
  key: string;
  size: number;
  etag: string;
  contentType?: string;
}

export interface BlobRangeOptions {
  offset: number;
  length: number;
}

export interface BlobObjectGet extends BlobObjectHead {
  body: ReadableStream<Uint8Array>;
}

export interface PresignedPutResult {
  url: string;
  headers: Record<string, string>;
  expiresAt: number;
}

export interface BlobStorage {
  head(key: string): Promise<BlobObjectHead | null>;
  get(key: string, range?: BlobRangeOptions): Promise<BlobObjectGet | null>;
  putStream(
    key: string,
    body: ReadableStream<Uint8Array>,
    opts: {
      sizeBytes: number;
      sha256Hex: string;
      contentType: string;
    },
  ): Promise<BlobObjectHead>;
  delete(key: string): Promise<void>;
  deleteMany(keys: string[]): Promise<void>;
  createPresignedPutUrl(
    key: string,
    opts: {
      sizeBytes: number;
      contentType: string;
      expiresInSeconds: number;
    },
  ): Promise<PresignedPutResult | null>;
}
