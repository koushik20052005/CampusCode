-- ============================================================
-- 038_ai_score_content_hash.sql
-- v6.17: deterministic AI scoring — cache by content hash.
--
-- Problem: re-analyzing the same submission re-ran Gemini
-- every time. Gemini is not fully deterministic (even at
-- temperature 0, and the model fallback can switch models),
-- so the same submission got a different score on each
-- re-analysis.
--
-- Fix: store a SHA-256 hash of the exact content that was
-- scored alongside the score. A re-analysis of UNCHANGED
-- content returns the stored score without calling the AI
-- at all. Only changed content is re-scored.
--
--   round1_submissions.ai_content_hash
--     = sha256(problem_statement)
--   round2_ai_analysis.content_hash
--     = sha256(extracted_text + "\n" + github_url)
--
-- round1_submissions also gains ai_model_name so a cached
-- re-analysis can return a response identical in shape to
-- a fresh one (the other breakdown columns already exist
-- from migration 014).
--
-- Idempotent: safe to re-run (ADD COLUMN IF NOT EXISTS).
-- ============================================================

ALTER TABLE round1_submissions
  ADD COLUMN IF NOT EXISTS ai_content_hash TEXT,
  ADD COLUMN IF NOT EXISTS ai_model_name TEXT;

ALTER TABLE round2_ai_analysis
  ADD COLUMN IF NOT EXISTS content_hash TEXT;
