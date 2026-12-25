-- Jself-files Phase 3: store display prefix for scoped API keys

ALTER TABLE api_keys ADD COLUMN key_prefix TEXT NOT NULL DEFAULT '';
