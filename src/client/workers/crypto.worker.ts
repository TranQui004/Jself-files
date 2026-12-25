import { createSHA256 } from "hash-wasm";
import {
  bytesToBase64Url,
  decryptBlobChunked,
  decryptUtf8Field,
  DEFAULT_E2EE_CHUNK_SIZE,
  deriveConvergentKeyAndNonce,
  deriveVaultMasterKey,
  E2EE_VERSION,
  encryptBlobChunked,
  encryptUtf8Field,
  generateRandomFileKey,
  importFileKey,
  type EncryptionMeta,
} from "../../shared/e2ee";

const HASH_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB slices

type WorkerRequest =
  | { type: "hash"; file: File }
  | { type: "encrypt_random"; file: File }
  | { type: "encrypt_convergent"; file: File; vaultSecret: string }
  | {
      type: "decrypt";
      encryptedBlob: Blob;
      keyBase64Url: string;
      encryptionMeta: EncryptionMeta;
    };

async function streamSha256(
  file: Blob,
  onProgress: (loaded: number, total: number) => void,
): Promise<string> {
  const hasher = await createSHA256();
  hasher.init();

  const total = file.size;
  let offset = 0;
  while (offset < total) {
    const end = Math.min(offset + HASH_CHUNK_SIZE, total);
    const buffer = await file.slice(offset, end).arrayBuffer();
    hasher.update(new Uint8Array(buffer));
    offset = end;
    onProgress(offset, total);
  }
  return hasher.digest("hex");
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  try {
    if (msg.type === "hash") {
      const sha256 = await streamSha256(msg.file, (loaded, total) => {
        self.postMessage({ type: "progress", phase: "hashing", loaded, total });
      });
      self.postMessage({ type: "done_hash", sha256 });
      return;
    }

    if (msg.type === "encrypt_random") {
      const { keyBase64Url, cryptoKey } = await generateRandomFileKey();
      const baseNonce = new Uint8Array(12);
      crypto.getRandomValues(baseNonce);

      const [encryptedFilename, encryptedMimeType] = await Promise.all([
        encryptUtf8Field(cryptoKey, msg.file.name || "file.bin", "filename"),
        encryptUtf8Field(
          cryptoKey,
          msg.file.type || "application/octet-stream",
          "mimeType",
        ),
      ]);

      const ctHasher = await createSHA256();
      ctHasher.init();

      const { encryptedParts } = await encryptBlobChunked(msg.file, {
        cryptoKey,
        baseNonce,
        chunkSize: DEFAULT_E2EE_CHUNK_SIZE,
        onEncryptedChunk: (chunk) => ctHasher.update(chunk),
        onProgress: (loaded, total) => {
          self.postMessage({
            type: "progress",
            phase: "encrypting",
            loaded,
            total,
          });
        },
      });

      const sha256 = ctHasher.digest("hex");
      const encryptedBlob = new Blob(
        encryptedParts.map(
          (p) =>
            p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength) as ArrayBuffer,
        ),
        { type: "application/octet-stream" },
      );

      const encryptionMeta: EncryptionMeta = {
        v: E2EE_VERSION,
        alg: "AES-256-GCM",
        chunkSize: DEFAULT_E2EE_CHUNK_SIZE,
        baseNonce: bytesToBase64Url(baseNonce),
        originalSize: msg.file.size,
        encryptedFilename,
        encryptedMimeType,
      };

      self.postMessage({
        type: "done_encrypt",
        sha256,
        encryptedBlob,
        encryptionMeta,
        keyBase64Url,
      });
      return;
    }

    if (msg.type === "encrypt_convergent") {
      const plaintextSha256 = await streamSha256(msg.file, (loaded, total) => {
        self.postMessage({ type: "progress", phase: "hashing", loaded, total });
      });

      const vaultMasterKey = await deriveVaultMasterKey(msg.vaultSecret);
      const { keyBase64Url, cryptoKey, baseNonce } =
        await deriveConvergentKeyAndNonce(vaultMasterKey, plaintextSha256);

      const [encryptedFilename, encryptedMimeType] = await Promise.all([
        encryptUtf8Field(cryptoKey, msg.file.name || "file.bin", "filename"),
        encryptUtf8Field(
          cryptoKey,
          msg.file.type || "application/octet-stream",
          "mimeType",
        ),
      ]);

      const ctHasher = await createSHA256();
      ctHasher.init();

      const { encryptedParts } = await encryptBlobChunked(msg.file, {
        cryptoKey,
        baseNonce,
        chunkSize: DEFAULT_E2EE_CHUNK_SIZE,
        onEncryptedChunk: (chunk) => ctHasher.update(chunk),
        onProgress: (loaded, total) => {
          self.postMessage({
            type: "progress",
            phase: "encrypting",
            loaded,
            total,
          });
        },
      });

      const sha256 = ctHasher.digest("hex");
      const encryptedBlob = new Blob(
        encryptedParts.map(
          (p) =>
            p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength) as ArrayBuffer,
        ),
        { type: "application/octet-stream" },
      );

      const encryptionMeta: EncryptionMeta = {
        v: E2EE_VERSION,
        alg: "AES-256-GCM",
        chunkSize: DEFAULT_E2EE_CHUNK_SIZE,
        baseNonce: bytesToBase64Url(baseNonce),
        originalSize: msg.file.size,
        encryptedFilename,
        encryptedMimeType,
      };

      self.postMessage({
        type: "done_encrypt",
        sha256,
        encryptedBlob,
        encryptionMeta,
        keyBase64Url,
      });
      return;
    }

    if (msg.type === "decrypt") {
      const cryptoKey = await importFileKey(msg.keyBase64Url);
      const decryptedParts = await decryptBlobChunked(msg.encryptedBlob, {
        cryptoKey,
        meta: msg.encryptionMeta,
        onProgress: (loaded, total) => {
          self.postMessage({
            type: "progress",
            phase: "decrypting",
            loaded,
            total,
          });
        },
      });

      let filename = "decrypted-file.bin";
      let mimeType = "application/octet-stream";

      if (msg.encryptionMeta.encryptedFilename) {
        filename = await decryptUtf8Field(
          cryptoKey,
          msg.encryptionMeta.encryptedFilename,
          "filename",
        );
      }
      if (msg.encryptionMeta.encryptedMimeType) {
        mimeType = await decryptUtf8Field(
          cryptoKey,
          msg.encryptionMeta.encryptedMimeType,
          "mimeType",
        );
      }

      const decryptedBlob = new Blob(
        decryptedParts.map(
          (p) =>
            p.buffer.slice(p.byteOffset, p.byteOffset + p.byteLength) as ArrayBuffer,
        ),
        { type: mimeType },
      );

      self.postMessage({
        type: "done_decrypt",
        decryptedBlob,
        filename,
        mimeType,
      });
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      error: err instanceof Error ? err.message : "Crypto operation failed",
    });
  }
};
