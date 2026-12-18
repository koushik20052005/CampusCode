-- ============================================================
-- 041: Participant import batches (Unstop CSV migration)
--
-- Tags every row an import creates (users, teams, participants)
-- with a batch id so a bad import can be rolled back cleanly
-- without touching pre-existing accounts or other events.
-- Idempotent: safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS hackathon_import_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    hackathon_id UUID NOT NULL
        REFERENCES hackathons(id)
        ON DELETE CASCADE,

    label TEXT NOT NULL,

    created_by UUID REFERENCES users(id) ON DELETE SET NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (hackathon_id, label)
);

ALTER TABLE users
ADD COLUMN IF NOT EXISTS import_batch_id UUID
    REFERENCES hackathon_import_batches(id) ON DELETE SET NULL;

ALTER TABLE teams
ADD COLUMN IF NOT EXISTS import_batch_id UUID
    REFERENCES hackathon_import_batches(id) ON DELETE SET NULL;

ALTER TABLE hackathon_participants
ADD COLUMN IF NOT EXISTS import_batch_id UUID
    REFERENCES hackathon_import_batches(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_import_batch
    ON users (import_batch_id);

CREATE INDEX IF NOT EXISTS idx_teams_import_batch
    ON teams (import_batch_id);

CREATE INDEX IF NOT EXISTS idx_participants_import_batch
    ON hackathon_participants (import_batch_id);

ALTER TABLE hackathon_import_batches ENABLE ROW LEVEL SECURITY;
