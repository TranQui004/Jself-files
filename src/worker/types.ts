export interface WorkerEnv extends Omit<Env, "OWNER_PASSCODE" | "ACCESS_MODE"> {
  ACCESS_MODE?: string;
  OWNER_PASSCODE?: string;
  UPLOAD_SIGNING_SECRET?: string;
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  R2_BUCKET_NAME?: string;
}

export interface BlobRecord {
  hash: string;
  storage_key: string;
  size_bytes: number;
  status: "pending" | "ready";
  encryption_mode: "none" | "e2ee_random" | "e2ee_convergent";
  orphaned_at: number | null;
  created_at: number;
}

export interface LinkRecord {
  id: string;
  blob_hash: string;
  filename: string;
  mime_type: string;
  encryption_meta: string | null;
  password_hash: string | null;
  max_downloads: number | null;
  download_count: number;
  expires_at: number | null;
  delete_token_hash: string;
  created_at: number;
}

export interface LinkWithBlobRecord extends LinkRecord {
  storage_key: string;
  size_bytes: number;
  blob_status: "pending" | "ready";
  encryption_mode: "none" | "e2ee_random" | "e2ee_convergent";
}

export interface UploadSessionRecord {
  id: string;
  blob_hash: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  ttl_seconds: number | null;
  max_downloads: number | null;
  encryption_mode: "none" | "e2ee_random" | "e2ee_convergent";
  encryption_meta: string | null;
  password_hash: string | null;
  expires_at: number;
  created_at: number;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  created_at: number;
  last_used_at: number | null;
}

export interface AdminLinkRow extends LinkWithBlobRecord {
  blob_ref_count: number;
}
