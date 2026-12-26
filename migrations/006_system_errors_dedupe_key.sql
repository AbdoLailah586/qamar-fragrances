-- Add missing dedupe_key column & index to system_errors for Neon HTTP single-statement compatibility.
ALTER TABLE system_errors ADD COLUMN IF NOT EXISTS dedupe_key VARCHAR(180);
CREATE INDEX IF NOT EXISTS system_errors_dedupe_idx ON system_errors(dedupe_key, resolved, created_at DESC);
