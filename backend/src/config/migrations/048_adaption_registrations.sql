-- Per-student Adaption Labs registration (OpenVerse '26): leader +
-- every teammate registers individually, not only the R1 submitter.
CREATE TABLE IF NOT EXISTS adaption_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hackathon_id UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    adaption_email TEXT NOT NULL,
    adaption_project_url TEXT,
    registered BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (hackathon_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_adaption_registrations_hackathon
    ON adaption_registrations(hackathon_id);

-- Backfill anyone who already filled the Adaption card in Round 1.
INSERT INTO adaption_registrations (hackathon_id, user_id, adaption_email, adaption_project_url, registered)
SELECT DISTINCT ON (hackathon_id, submitted_by)
    hackathon_id, submitted_by, lower(trim(adaption_email)), adaption_project_url, TRUE
FROM round1_submissions
WHERE adaption_registered = TRUE
  AND adaption_email IS NOT NULL
  AND trim(adaption_email) <> ''
ORDER BY hackathon_id, submitted_by, updated_at DESC
ON CONFLICT (hackathon_id, user_id) DO NOTHING;
