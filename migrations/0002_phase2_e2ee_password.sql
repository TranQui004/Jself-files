-- Jself-files Phase 2: E2EE metadata & password-protected upload sessions

ALTER TABLE upload_sessions ADD COLUMN encryption_meta TEXT;
ALTER TABLE upload_sessions ADD COLUMN password_hash TEXT;
