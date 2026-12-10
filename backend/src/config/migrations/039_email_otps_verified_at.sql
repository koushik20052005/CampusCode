-- ============================================================
-- 039_email_otps_verified_at.sql
-- v6.71: close the OTP verification bypass.
--
-- Problem: createOtp() invalidates older OTPs by setting
-- used_at = NOW(), and hasVerified() — the gate the register
-- endpoint uses to prove the user entered the code — treated
-- ANY row with used_at set in the last 30 minutes as
-- "verified". So: request OTP 1, wait 5+ minutes for it to
-- expire, request OTP 2 (which marks OTP 1 used), and the
-- account could be created WITHOUT ever entering a code.
--
-- Fix: a distinct verified_at marker, set ONLY by verifyOtp()
-- when the code actually matches. hasVerified() now checks
-- verified_at — never used_at — as proof of verification.
-- used_at keeps its other jobs (single-use marking, expiry
-- and the live-OTP rate limit); it is no longer proof that
-- the user proved possession of the code.
--
-- Idempotent: safe to re-run (ADD COLUMN IF NOT EXISTS).
-- ============================================================

ALTER TABLE email_otps
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_email_otps_verified
    ON email_otps(email, purpose, verified_at);
