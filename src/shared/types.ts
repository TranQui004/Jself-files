import type { EncryptionMeta } from "./e2ee";

export type { EncryptionMeta };
export type AccessMode = "private" | "public";
export type EncryptionMode = "none" | "e2ee_random" | "e2ee_convergent";
export type BlobStatus = "pending" | "ready";
export type UploadTransport = "presigned_r2" | "worker_stream";

export interface TtlPreset {
  id: string;
  label: string;
  seconds: number | null; // null = Forever
}

export const TTL_PRESETS: TtlPreset[] = [
  { id: "15m", label: "15m", seconds: 15 * 60 },
  { id: "1h", label: "1h", seconds: 60 * 60 },
  { id: "6h", label: "6h", seconds: 6 * 60 * 60 },
  { id: "24h", label: "24h", seconds: 24 * 60 * 60 },
  { id: "48h", label: "48h", seconds: 48 * 60 * 60 },
  { id: "7d", label: "7d", seconds: 7 * 24 * 60 * 60 },
  { id: "30d", label: "30d", seconds: 30 * 24 * 60 * 60 },
  { id: "forever", label: "Forever", seconds: null },
];

export interface AuthStatusResponse {
  appName: string;
  accessMode: AccessMode;
  authenticated: boolean;
  configured: boolean;
  maxFileSizeBytes: number;
  maxStorageBytes: number;
}

export interface StorageStats {
  usedBytes: number;
  maxStorageBytes: number;
  maxFileSizeBytes: number;
  totalBlobs: number;
  totalLinks: number;
  logicalBytes: number;
  savedBytes: number;
  dedupRatio: number; // 0..1
}

export interface LinkInfo {
  id: string;
  locked: false;
  passwordProtected: boolean;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  encryptionMode: EncryptionMode;
  encryptionMeta: EncryptionMeta | null;
  maxDownloads: number | null;
  downloadCount: number;
  remainingDownloads: number | null;
  expiresAt: number | null; // Unix seconds, null = Forever
  createdAt: number;
  shareUrl: string;
  directUrl: string;
  inlineSafe: boolean;
}

export interface LockedLinkInfo {
  id: string;
  locked: true;
  passwordProtected: true;
  encryptionMode: EncryptionMode;
  maxDownloads: number | null;
  downloadCount: number;
  remainingDownloads: number | null;
  expiresAt: number | null;
  createdAt: number;
}

export type FileInfoResponse = LinkInfo | LockedLinkInfo;

export interface UnlockLinkResponse {
  unlocked: true;
  unlockToken: string;
  link: LinkInfo;
}

export interface UploadInitRequest {
  sha256: string;
  size: number;
  filename: string;
  mimeType: string;
  ttlSeconds: number | null;
  maxDownloads: number | null;
  encryptionMode?: EncryptionMode;
  encryptionMeta?: EncryptionMeta | null;
  password?: string | null;
}

export type UploadInitResponse =
  | {
      deduplicated: true;
      link: LinkInfo;
      deleteToken: string;
    }
  | {
      deduplicated: false;
      uploadId: string;
      transport: UploadTransport;
      uploadUrl: string;
      headers: Record<string, string>;
      expiresAt: number;
    };

export interface UploadCompleteRequest {
  uploadId: string;
}

export interface UploadCompleteResponse {
  deduplicated: false;
  link: LinkInfo;
  deleteToken: string;
}

export interface DeleteFileResponse {
  deleted: true;
  blobReclaimed: boolean;
}

export interface ApiErrorResponse {
  error: string;
  code: string;
}

export interface GcResult {
  expiredSessionsDeleted: number;
  expiredLinksDeleted: number;
  blobsMarkedOrphaned: number;
  blobsReclaimed: number;
  reclaimedBytes: number;
  missingBlobsPurged: number;
  missingLinksPurged: number;
}

export interface AdminLinkItem extends LinkInfo {
  blobRefCount: number;
  expired: boolean;
  exhausted: boolean;
}

export type AdminFileFilter = "all" | "active" | "forever" | "e2ee" | "expired";

export interface AdminFilesResponse {
  items: AdminLinkItem[];
  total: number;
  stats: StorageStats;
}

export interface AdminPatchFileRequest {
  ttlSeconds?: number | null;
  maxDownloads?: number | null;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export interface CreateApiKeyResponse {
  key: ApiKeySummary;
  rawKey: string;
}

export interface V1UploadResponse {
  status: "success";
  data: {
    id: string;
    url: string;
    direct_url: string;
    delete_url: string;
    delete_token: string;
    deduplicated: boolean;
    size_bytes: number;
    sha256: string;
    expires_at: number | null;
  };
}
