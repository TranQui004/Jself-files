-- Jself-files: indexes to minimize D1 rows read on dashboard listing, deletes, and GC

CREATE INDEX IF NOT EXISTS idx_links_created_at ON links(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_upload_sessions_blob_hash ON upload_sessions(blob_hash);
