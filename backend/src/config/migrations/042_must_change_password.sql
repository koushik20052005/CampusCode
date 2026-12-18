-- ============================================================
-- 042: Temporary email passwords with forced change
--
-- Imported students log in first time with their own email as
-- the temporary password (announced in the WhatsApp group, no
-- credential mail needed at scale). must_change_password gates
-- the dashboard + API until they set a real password.
-- temp_password_set_at makes the organizer "set temp
-- passwords" action idempotent: re-running it can never reset
-- a password a student has already changed.
-- Idempotent: safe to re-run.
-- ============================================================

ALTER TABLE users
ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users
ADD COLUMN IF NOT EXISTS temp_password_set_at TIMESTAMPTZ;
