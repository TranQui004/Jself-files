-- Jself-files Phase 1 schema (D1 / SQLite)

CREATE TABLE IF NOT EXISTS blobs (
  hash TEXT PRIMARY KEY,
  storage_key TEXT NOT NULL UNIQUE,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
  encryption_mode TEXT NOT NULL DEFAULT 'none' CHECK (encryption_mode IN ('none', 'e2ee_random', 'e2ee_convergent')),
  orphaned_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  blob_hash TEXT NOT NULL REFERENCES blobs(hash),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  encryption_meta TEXT,
  password_hash TEXT,
  max_downloads INTEGER,
  download_count INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  delete_token_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS upload_sessions (
  id TEXT PRIMARY KEY,
  blob_hash TEXT NOT NULL REFERENCES blobs(hash),
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  ttl_seconds INTEGER,
  max_downloads INTEGER,
  encryption_mode TEXT NOT NULL DEFAULT 'none',
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_links_blob_hash ON links(blob_hash);
CREATE INDEX IF NOT EXISTS idx_links_expires_at ON links(expires_at);
CREATE INDEX IF NOT EXISTS idx_blobs_status_orphaned ON blobs(status, orphaned_at);
CREATE INDEX IF NOT EXISTS idx_upload_sessions_expires_at ON upload_sessions(expires_at);
