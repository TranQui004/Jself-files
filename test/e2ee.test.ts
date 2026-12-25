import { describe, it, expect } from "vitest";
import {
  bytesToBase64Url,
  decryptBlobChunked,
  decryptUtf8Field,
  deriveConvergentKeyAndNonce,
  deriveVaultMasterKey,
  E2EE_VERSION,
  encryptBlobChunked,
  encryptUtf8Field,
  expectedEncryptedSize,
  generateRandomFileKey,
  importFileKey,
  validateEncryptionMeta,
  type EncryptionMeta,
} from "../src/shared/e2ee";
import { sha256Hex } from "../src/worker/lib/crypto";

function concatParts(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

describe("Jself-files Phase 2 E2EE crypto module", () => {
  it("encrypts and decrypts single and multi-chunk payloads with AES-256-GCM", async () => {
    const chunkSize = 1024;
    const sizes = [1, 1024, 2500];

    for (const size of sizes) {
      const plaintext = new Uint8Array(size);
      for (let i = 0; i < size; i++) {
        plaintext[i] = (i * 31 + 17) & 0xff;
      }

      const { keyBase64Url, cryptoKey } = await generateRandomFileKey();
      const baseNonce = new Uint8Array(12);
      crypto.getRandomValues(baseNonce);

      const { encryptedParts, totalEncryptedSize } = await encryptBlobChunked(
        plaintext,
        { cryptoKey, baseNonce, chunkSize },
      );

      expect(totalEncryptedSize).toBe(expectedEncryptedSize(size, chunkSize));
      const ciphertext = concatParts(encryptedParts);

      const meta: EncryptionMeta = {
        v: E2EE_VERSION,
        alg: "AES-256-GCM",
        chunkSize,
        baseNonce: bytesToBase64Url(baseNonce),
        originalSize: size,
      };
      expect(validateEncryptionMeta(meta)).toBe(true);

      const importedKey = await importFileKey(keyBase64Url);
      const decryptedParts = await decryptBlobChunked(ciphertext, {
        cryptoKey: importedKey,
        meta,
      });
      expect(concatParts(decryptedParts)).toEqual(plaintext);
    }
  });

  it("rejects wrong key, tampered ciphertext, and truncated payload", async () => {
    const plaintext = new Uint8Array(2500).fill(42);
    const chunkSize = 1024;

    const { cryptoKey } = await generateRandomFileKey();
    const { cryptoKey: wrongKey } = await generateRandomFileKey();
    const baseNonce = new Uint8Array(12);
    crypto.getRandomValues(baseNonce);

    const { encryptedParts } = await encryptBlobChunked(plaintext, {
      cryptoKey,
      baseNonce,
      chunkSize,
    });
    const ciphertext = concatParts(encryptedParts);
    const meta: EncryptionMeta = {
      v: E2EE_VERSION,
      alg: "AES-256-GCM",
      chunkSize,
      baseNonce: bytesToBase64Url(baseNonce),
      originalSize: plaintext.byteLength,
    };

    await expect(
      decryptBlobChunked(ciphertext, { cryptoKey: wrongKey, meta }),
    ).rejects.toThrow();

    const tampered = new Uint8Array(ciphertext);
    tampered[10] ^= 0xff;
    await expect(
      decryptBlobChunked(tampered, { cryptoKey, meta }),
    ).rejects.toThrow();

    const truncated = ciphertext.subarray(0, ciphertext.byteLength - 1);
    await expect(
      decryptBlobChunked(truncated, { cryptoKey, meta }),
    ).rejects.toThrow();
  });

  it("encrypts and decrypts filename and MIME type fields", async () => {
    const { cryptoKey } = await generateRandomFileKey();
    const { cryptoKey: wrongKey } = await generateRandomFileKey();

    const encName = await encryptUtf8Field(
      cryptoKey,
      "báo-cáo-mật-2026.pdf",
      "filename",
    );
    const encMime = await encryptUtf8Field(
      cryptoKey,
      "application/pdf",
      "mimeType",
    );

    expect(await decryptUtf8Field(cryptoKey, encName, "filename")).toBe(
      "báo-cáo-mật-2026.pdf",
    );
    expect(await decryptUtf8Field(cryptoKey, encMime, "mimeType")).toBe(
      "application/pdf",
    );
    await expect(
      decryptUtf8Field(wrongKey, encName, "filename"),
    ).rejects.toThrow();
  });

  it("produces deterministic ciphertext for convergent E2EE with the same vault secret", async () => {
    const plaintext = new TextEncoder().encode("Convergent E2EE test payload!");
    const ptHash = await sha256Hex(plaintext);
    const chunkSize = 1024;

    const masterA1 = await deriveVaultMasterKey("my-vault-passphrase");
    const masterA2 = await deriveVaultMasterKey("my-vault-passphrase");
    const masterB = await deriveVaultMasterKey("different-vault-passphrase");

    const kA1 = await deriveConvergentKeyAndNonce(masterA1, ptHash);
    const kA2 = await deriveConvergentKeyAndNonce(masterA2, ptHash);
    const kB = await deriveConvergentKeyAndNonce(masterB, ptHash);

    const encA1 = concatParts(
      (
        await encryptBlobChunked(plaintext, {
          cryptoKey: kA1.cryptoKey,
          baseNonce: kA1.baseNonce,
          chunkSize,
        })
      ).encryptedParts,
    );
    const encA2 = concatParts(
      (
        await encryptBlobChunked(plaintext, {
          cryptoKey: kA2.cryptoKey,
          baseNonce: kA2.baseNonce,
          chunkSize,
        })
      ).encryptedParts,
    );
    const encB = concatParts(
      (
        await encryptBlobChunked(plaintext, {
          cryptoKey: kB.cryptoKey,
          baseNonce: kB.baseNonce,
          chunkSize,
        })
      ).encryptedParts,
    );

    expect(await sha256Hex(encA1)).toBe(await sha256Hex(encA2));
    expect(kA1.keyBase64Url).toBe(kA2.keyBase64Url);
    expect(await sha256Hex(encA1)).not.toBe(await sha256Hex(encB));
  });
});
