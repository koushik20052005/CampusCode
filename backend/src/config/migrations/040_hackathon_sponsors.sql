-- ============================================================
-- 040_hackathon_sponsors.sql
-- Sponsors with backlinks: per-event sponsor cards.
--
-- Sponsors asked for a backlink from the event page. Each
-- hackathon can carry sponsor rows (brand name, logo, website
-- URL, prize/offer text, display order). The organizer manages
-- them from the organizer panel; students see sponsor cards on
-- the event page and clicking a card opens the brand website.
--
-- Idempotent: safe to re-run (CREATE TABLE IF NOT EXISTS).
-- RLS enabled to match the other tables (backend connects as
-- the table owner, so API access is unaffected).
-- ============================================================

CREATE TABLE IF NOT EXISTS hackathon_sponsors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    hackathon_id UUID NOT NULL
        REFERENCES hackathons(id)
        ON DELETE CASCADE,

    name VARCHAR(160) NOT NULL,

    logo_url TEXT,

    website_url TEXT NOT NULL,

    prize_text TEXT,

    sort_order INTEGER NOT NULL DEFAULT 0,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hackathon_sponsors_hackathon
    ON hackathon_sponsors(hackathon_id, sort_order, created_at);

ALTER TABLE hackathon_sponsors ENABLE ROW LEVEL SECURITY;
