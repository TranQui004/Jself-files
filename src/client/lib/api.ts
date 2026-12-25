import type {
  AdminFileFilter,
  AdminFilesResponse,
  AdminPatchFileRequest,
  ApiErrorResponse,
  ApiKeySummary,
  AuthStatusResponse,
  CreateApiKeyResponse,
  DeleteFileResponse,
  EncryptionMeta,
  FileInfoResponse,
  GcResult,
  LinkInfo,
  StorageStats,
  UnlockLinkResponse,
  UploadCompleteResponse,
  UploadInitRequest,
  UploadInitResponse,
} from "../../shared/types";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as
    | T
    | ApiErrorResponse
    | null;
  if (!res.ok) {
    const err = data as ApiErrorResponse | null;
    throw new ApiError(
      err?.error || `Request failed (${res.status})`,
      res.status,
      err?.code || "HTTP_ERROR",
    );
  }
  return data as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return parseJson<AuthStatusResponse>(
    await fetch("/api/auth/status", { credentials: "same-origin" }),
  );
}

export async function loginWithPasscode(
  passcode: string,
): Promise<{ authenticated: boolean }> {
  return parseJson<{ authenticated: boolean }>(
    await fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    }),
  );
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", {
    method: "POST",
    credentials: "same-origin",
  });
}

export async function fetchStats(): Promise<StorageStats> {
  return parseJson<StorageStats>(
    await fetch("/api/stats", { credentials: "same-origin" }),
  );
}

export async function initUpload(
  req: UploadInitRequest,
): Promise<UploadInitResponse> {
  return parseJson<UploadInitResponse>(
    await fetch("/api/uploads/init", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    }),
  );
}

export async function completeUpload(
  uploadId: string,
): Promise<UploadCompleteResponse> {
  return parseJson<UploadCompleteResponse>(
    await fetch("/api/uploads/complete", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ uploadId }),
    }),
  );
}

export async function fetchFileInfo(id: string): Promise<FileInfoResponse> {
  return parseJson<FileInfoResponse>(
    await fetch(`/api/files/${encodeURIComponent(id)}`, {
      credentials: "same-origin",
    }),
  );
}

export async function unlockFileLink(
  id: string,
  password: string,
): Promise<UnlockLinkResponse> {
  return parseJson<UnlockLinkResponse>(
    await fetch(`/api/files/${encodeURIComponent(id)}/unlock`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }),
  );
}

export async function downloadBlobWithProgress(
  url: string,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const res = await fetch(url, { credentials: "same-origin", signal });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const err = (await res.json()) as ApiErrorResponse;
      if (err?.error) message = err.error;
    } catch {
      // Keep generic
    }
    throw new ApiError(message, res.status, "DOWNLOAD_FAILED");
  }

  const total = Number(res.headers.get("Content-Length") || 0);
  if (!res.body) {
    const blob = await res.blob();
    onProgress(blob.size, blob.size);
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: ArrayBuffer[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(
      value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer,
    );
    loaded += value.byteLength;
    onProgress(loaded, total || loaded);
  }

  return new Blob(chunks, { type: "application/octet-stream" });
}

export async function deleteRemoteFile(
  id: string,
  deleteToken?: string,
): Promise<DeleteFileResponse> {
  const headers: Record<string, string> = {};
  if (deleteToken) {
    headers["X-Delete-Token"] = deleteToken;
  }
  return parseJson<DeleteFileResponse>(
    await fetch(`/api/files/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers,
    }),
  );
}

export async function fetchAdminFiles(params: {
  filter?: AdminFileFilter;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminFilesResponse> {
  const sp = new URLSearchParams();
  if (params.filter) sp.set("filter", params.filter);
  if (params.q) sp.set("q", params.q);
  if (params.limit !== undefined) sp.set("limit", String(params.limit));
  if (params.offset !== undefined) sp.set("offset", String(params.offset));
  return parseJson<AdminFilesResponse>(
    await fetch(`/api/admin/files?${sp.toString()}`, {
      credentials: "same-origin",
    }),
  );
}

export async function patchAdminFile(
  id: string,
  patch: AdminPatchFileRequest,
): Promise<LinkInfo> {
  return parseJson<LinkInfo>(
    await fetch(`/api/admin/files/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }),
  );
}

export async function triggerAdminGc(): Promise<{
  gc: GcResult;
  stats: StorageStats;
}> {
  return parseJson<{ gc: GcResult; stats: StorageStats }>(
    await fetch("/api/admin/gc", {
      method: "POST",
      credentials: "same-origin",
    }),
  );
}

export async function fetchApiKeys(): Promise<{ keys: ApiKeySummary[] }> {
  return parseJson<{ keys: ApiKeySummary[] }>(
    await fetch("/api/admin/keys", { credentials: "same-origin" }),
  );
}

export async function createApiKey(name: string): Promise<CreateApiKeyResponse> {
  return parseJson<CreateApiKeyResponse>(
    await fetch("/api/admin/keys", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    }),
  );
}

export async function revokeApiKey(id: string): Promise<{ deleted: true }> {
  return parseJson<{ deleted: true }>(
    await fetch(`/api/admin/keys/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    }),
  );
}

export interface EncryptWorkerResult {
  sha256: string;
  encryptedBlob: Blob;
  encryptionMeta: EncryptionMeta;
  keyBase64Url: string;
}

export interface DecryptWorkerResult {
  decryptedBlob: Blob;
  filename: string;
  mimeType: string;
}

function runCryptoWorker<T>(
  payload: Record<string, unknown>,
  onProgress: (loaded: number, total: number, phase?: string) => void,
  signal?: AbortSignal,
  expectedDoneType = "done_hash",
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(
      new URL("../workers/crypto.worker.ts", import.meta.url),
      { type: "module" },
    );

    const cleanup = () => {
      worker.terminate();
      signal?.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      cleanup();
      reject(new DOMException("Operation cancelled", "AbortError"));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort);

    worker.onmessage = (
      event: MessageEvent<
        Record<string, unknown> & {
          type: string;
          loaded?: number;
          total?: number;
          phase?: string;
          error?: string;
        }
      >,
    ) => {
      const msg = event.data;
      if (msg.type === "progress") {
        onProgress(msg.loaded ?? 0, msg.total ?? 0, msg.phase);
      } else if (msg.type === expectedDoneType) {
        cleanup();
        resolve(msg as unknown as T);
      } else if (msg.type === "error") {
        cleanup();
        reject(new Error(msg.error || "Crypto worker failed"));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || "Crypto worker failed"));
    };

    worker.postMessage(payload);
  });
}

export async function hashFileInWorker(
  file: File,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await runCryptoWorker<{ sha256: string }>(
    { type: "hash", file },
    (loaded, total) => onProgress(loaded, total),
    signal,
    "done_hash",
  );
  return res.sha256;
}

export function encryptRandomInWorker(
  file: File,
  onProgress: (loaded: number, total: number, phase?: string) => void,
  signal?: AbortSignal,
): Promise<EncryptWorkerResult> {
  return runCryptoWorker<EncryptWorkerResult>(
    { type: "encrypt_random", file },
    onProgress,
    signal,
    "done_encrypt",
  );
}

export function encryptConvergentInWorker(
  file: File,
  vaultSecret: string,
  onProgress: (loaded: number, total: number, phase?: string) => void,
  signal?: AbortSignal,
): Promise<EncryptWorkerResult> {
  return runCryptoWorker<EncryptWorkerResult>(
    { type: "encrypt_convergent", file, vaultSecret },
    onProgress,
    signal,
    "done_encrypt",
  );
}

export function decryptInWorker(
  encryptedBlob: Blob,
  keyBase64Url: string,
  encryptionMeta: EncryptionMeta,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<DecryptWorkerResult> {
  return runCryptoWorker<DecryptWorkerResult>(
    { type: "decrypt", encryptedBlob, keyBase64Url, encryptionMeta },
    (loaded, total) => onProgress(loaded, total),
    signal,
    "done_decrypt",
  );
}

export function uploadBlobWithProgress(
  url: string,
  body: Blob,
  headers: Record<string, string>,
  onProgress: (loaded: number, total: number) => void,
  signal?: AbortSignal,
): Promise<UploadCompleteResponse | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);

    for (const [key, value] of Object.entries(headers)) {
      xhr.setRequestHeader(key, value);
    }

    const onAbort = () => {
      xhr.abort();
      reject(new DOMException("Upload cancelled", "AbortError"));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener("abort", onAbort);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(ev.loaded, ev.total);
      }
    };

    xhr.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      if (xhr.status >= 200 && xhr.status < 300) {
        if (xhr.status === 201) {
          try {
            const parsed = JSON.parse(xhr.responseText) as UploadCompleteResponse;
            if (parsed && parsed.link && parsed.deleteToken) {
              resolve(parsed);
              return;
            }
          } catch {
            // Fall through to null
          }
        }
        resolve(null);
      } else {
        let message = `Upload failed (${xhr.status})`;
        try {
          const parsed = JSON.parse(xhr.responseText) as ApiErrorResponse;
          if (parsed?.error) message = parsed.error;
        } catch {
          // Keep generic message
        }
        reject(new ApiError(message, xhr.status, "UPLOAD_FAILED"));
      }
    };

    xhr.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new Error("Network error during upload."));
    };

    xhr.send(body);
  });
}
