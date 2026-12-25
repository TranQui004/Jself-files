export const E2EE_VERSION = 1;
export const DEFAULT_E2EE_CHUNK_SIZE = 4 * 1024 * 1024; // 4 MiB
export const AES_GCM_TAG_BYTES = 16;
export const VAULT_PBKDF2_ITERATIONS = 100_000;

export interface EncryptedField {
  iv: string; // base64url (12 bytes)
  ciphertext: string; // base64url
}

export interface EncryptionMeta {
  v: 1;
  alg: "AES-256-GCM";
  chunkSize: number;
  baseNonce: string; // base64url (12 bytes)
  originalSize: number;
  encryptedFilename?: EncryptedField;
  encryptedMimeType?: EncryptedField;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function expectedEncryptedSize(
  originalSize: number,
  chunkSize: number,
): number {
  const chunkCount = Math.max(1, Math.ceil(originalSize / chunkSize));
  return originalSize + chunkCount * AES_GCM_TAG_BYTES;
}

/**
 * XOR big-endian uint32 chunkIndex into bytes 8..11 of the 12-byte baseNonce.
 */
export function deriveChunkNonce(
  baseNonce: Uint8Array,
  chunkIndex: number,
): Uint8Array {
  if (baseNonce.length !== 12) {
    throw new Error("baseNonce must be exactly 12 bytes");
  }
  const nonce = new Uint8Array(baseNonce);
  nonce[8] ^= (chunkIndex >>> 24) & 0xff;
  nonce[9] ^= (chunkIndex >>> 16) & 0xff;
  nonce[10] ^= (chunkIndex >>> 8) & 0xff;
  nonce[11] ^= chunkIndex & 0xff;
  return nonce;
}

/**
 * 6-byte AAD binds each chunk to the format version, its index, and whether
 * it is the final chunk (prevents reordering and truncation attacks).
 */
export function buildChunkAad(
  chunkIndex: number,
  isFinal: boolean,
): Uint8Array {
  const aad = new Uint8Array(6);
  aad[0] = E2EE_VERSION;
  aad[1] = (chunkIndex >>> 24) & 0xff;
  aad[2] = (chunkIndex >>> 16) & 0xff;
  aad[3] = (chunkIndex >>> 8) & 0xff;
  aad[4] = chunkIndex & 0xff;
  aad[5] = isFinal ? 1 : 0;
  return aad;
}

export async function generateRandomFileKey(): Promise<{
  rawKey: Uint8Array;
  keyBase64Url: string;
  cryptoKey: CryptoKey;
}> {
  const rawKey = new Uint8Array(32);
  crypto.getRandomValues(rawKey);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(rawKey),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
  return {
    rawKey,
    keyBase64Url: bytesToBase64Url(rawKey),
    cryptoKey,
  };
}

export async function importFileKey(keyBase64Url: string): Promise<CryptoKey> {
  const rawKey = base64UrlToBytes(keyBase64Url.trim());
  if (rawKey.length !== 32) {
    throw new Error("Invalid decryption key length (expected 32 bytes).");
  }
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(rawKey),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function deriveVaultMasterKey(
  vaultSecret: string,
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(vaultSecret),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: enc.encode("jself-files-vault-master-v1"),
      iterations: VAULT_PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function deriveConvergentKeyAndNonce(
  vaultMasterKey: Uint8Array,
  plaintextSha256Hex: string,
): Promise<{
  keyBase64Url: string;
  cryptoKey: CryptoKey;
  baseNonce: Uint8Array;
}> {
  const enc = new TextEncoder();
  const salt = hexToBytes(plaintextSha256Hex.toLowerCase());
  const hkdfKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(vaultMasterKey),
    "HKDF",
    false,
    ["deriveBits"],
  );

  const [keyBits, nonceBits] = await Promise.all([
    crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: toArrayBuffer(salt),
        info: enc.encode("jself-convergent-file-key-v1"),
      },
      hkdfKey,
      256,
    ),
    crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: toArrayBuffer(salt),
        info: enc.encode("jself-convergent-base-nonce-v1"),
      },
      hkdfKey,
      96, // 12 bytes
    ),
  ]);

  const rawKey = new Uint8Array(keyBits);
  const baseNonce = new Uint8Array(nonceBits);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(rawKey),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );

  return {
    keyBase64Url: bytesToBase64Url(rawKey),
    cryptoKey,
    baseNonce,
  };
}

export async function encryptUtf8Field(
  cryptoKey: CryptoKey,
  value: string,
  aadLabel: string,
): Promise<EncryptedField> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const enc = new TextEncoder();
  const ct = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: enc.encode(aadLabel),
    },
    cryptoKey,
    enc.encode(value),
  );
  return {
    iv: bytesToBase64Url(iv),
    ciphertext: bytesToBase64Url(new Uint8Array(ct)),
  };
}

export async function decryptUtf8Field(
  cryptoKey: CryptoKey,
  field: EncryptedField,
  aadLabel: string,
): Promise<string> {
  const iv = base64UrlToBytes(field.iv);
  const ct = base64UrlToBytes(field.ciphertext);
  const enc = new TextEncoder();
  const pt = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: toArrayBuffer(iv),
      additionalData: enc.encode(aadLabel),
    },
    cryptoKey,
    toArrayBuffer(ct),
  );
  return new TextDecoder().decode(pt);
}

async function readSlice(
  input: Blob | Uint8Array,
  start: number,
  end: number,
): Promise<Uint8Array> {
  if (input instanceof Uint8Array) {
    return input.subarray(start, end);
  }
  const buf = await input.slice(start, end).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encryptBlobChunked(
  input: Blob | Uint8Array,
  opts: {
    cryptoKey: CryptoKey;
    baseNonce: Uint8Array;
    chunkSize?: number;
    onProgress?: (loaded: number, total: number) => void;
    onEncryptedChunk?: (chunk: Uint8Array) => void;
  },
): Promise<{ encryptedParts: Uint8Array[]; totalEncryptedSize: number }> {
  const chunkSize = opts.chunkSize ?? DEFAULT_E2EE_CHUNK_SIZE;
  const totalSize = input instanceof Uint8Array ? input.byteLength : input.size;
  const chunkCount = Math.max(1, Math.ceil(totalSize / chunkSize));

  const encryptedParts: Uint8Array[] = [];
  let totalEncryptedSize = 0;

  for (let i = 0; i < chunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, totalSize);
    const plainChunk = await readSlice(input, start, end);
    const isFinal = i === chunkCount - 1;
    const nonce = deriveChunkNonce(opts.baseNonce, i);
    const aad = buildChunkAad(i, isFinal);

    const encrypted = await crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(aad),
      },
      opts.cryptoKey,
      toArrayBuffer(plainChunk),
    );
    const ctBytes = new Uint8Array(encrypted);
    encryptedParts.push(ctBytes);
    totalEncryptedSize += ctBytes.byteLength;
    opts.onEncryptedChunk?.(ctBytes);
    opts.onProgress?.(end, totalSize);
  }

  return { encryptedParts, totalEncryptedSize };
}

export async function decryptBlobChunked(
  encrypted: Blob | Uint8Array,
  opts: {
    cryptoKey: CryptoKey;
    meta: EncryptionMeta;
    onProgress?: (loaded: number, total: number) => void;
  },
): Promise<Uint8Array[]> {
  const { meta } = opts;
  const totalEncrypted =
    encrypted instanceof Uint8Array ? encrypted.byteLength : encrypted.size;
  const expected = expectedEncryptedSize(meta.originalSize, meta.chunkSize);

  if (totalEncrypted !== expected) {
    throw new Error(
      `Encrypted payload size mismatch (expected ${expected} bytes, got ${totalEncrypted}).`,
    );
  }

  const baseNonce = base64UrlToBytes(meta.baseNonce);
  const chunkCount = Math.max(1, Math.ceil(meta.originalSize / meta.chunkSize));
  const encryptedChunkMax = meta.chunkSize + AES_GCM_TAG_BYTES;
  const decryptedParts: Uint8Array[] = [];

  let offset = 0;
  for (let i = 0; i < chunkCount; i++) {
    const isFinal = i === chunkCount - 1;
    const expectedPlainLen = isFinal
      ? meta.originalSize - i * meta.chunkSize
      : meta.chunkSize;
    const ctLen = Math.min(expectedPlainLen + AES_GCM_TAG_BYTES, encryptedChunkMax);
    const ctChunk = await readSlice(encrypted, offset, offset + ctLen);
    offset += ctLen;

    const nonce = deriveChunkNonce(baseNonce, i);
    const aad = buildChunkAad(i, isFinal);

    const pt = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: toArrayBuffer(nonce),
        additionalData: toArrayBuffer(aad),
      },
      opts.cryptoKey,
      toArrayBuffer(ctChunk),
    );
    decryptedParts.push(new Uint8Array(pt));
    opts.onProgress?.(offset, totalEncrypted);
  }

  return decryptedParts;
}

function isEncryptedField(v: unknown): v is EncryptedField {
  if (!v || typeof v !== "object") return false;
  const rec = v as Record<string, unknown>;
  return (
    typeof rec.iv === "string" &&
    rec.iv.length >= 16 &&
    rec.iv.length <= 32 &&
    typeof rec.ciphertext === "string" &&
    rec.ciphertext.length > 0 &&
    rec.ciphertext.length <= 1500
  );
}

export function validateEncryptionMeta(meta: unknown): meta is EncryptionMeta {
  if (!meta || typeof meta !== "object") return false;
  const m = meta as Record<string, unknown>;
  if (m.v !== 1 || m.alg !== "AES-256-GCM") return false;
  if (
    typeof m.chunkSize !== "number" ||
    !Number.isInteger(m.chunkSize) ||
    m.chunkSize < 1024 ||
    m.chunkSize > 16 * 1024 * 1024
  ) {
    return false;
  }
  if (
    typeof m.originalSize !== "number" ||
    !Number.isInteger(m.originalSize) ||
    m.originalSize <= 0
  ) {
    return false;
  }
  if (typeof m.baseNonce !== "string") return false;
  try {
    if (base64UrlToBytes(m.baseNonce).length !== 12) return false;
  } catch {
    return false;
  }
  if (
    m.encryptedFilename !== undefined &&
    !isEncryptedField(m.encryptedFilename)
  ) {
    return false;
  }
  if (
    m.encryptedMimeType !== undefined &&
    !isEncryptedField(m.encryptedMimeType)
  ) {
    return false;
  }
  return true;
}
