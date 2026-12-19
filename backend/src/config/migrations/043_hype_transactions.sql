-- 043: CC Hype Score transactions
-- Public reputation points: participation +10, round selected +20,
-- quiz win +50, leaderboard 1st +100 / 2nd +75 / 3rd +50 /
-- 4-5th +30 / 6-10th +15. Levels Rookie 0 / Builder 50 /
-- Pro 200 / Legend 500 (computed in hype.service.js).
-- dedupe_key makes every award idempotent (one participation
-- award per user per event, etc). Idempotent: safe to re-run.
CREATE TABLE IF NOT EXISTS hype_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    points INTEGER NOT NULL,
    reason VARCHAR(200) NOT NULL,
    event_id UUID REFERENCES hackathons(id) ON DELETE SET NULL,
    dedupe_key VARCHAR(200) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_hype_transactions_user
    ON hype_transactions(user_id, created_at DESC);
ALTER TABLE hype_transactions ENABLE ROW LEVEL SECURITY;
-- Backfill participation +10 for current-event participants
-- (events starting Dec 2026 onward, i.e. OpenVerse '26).
INSERT INTO hype_transactions (user_id, points, reason, event_id, dedupe_key)
SELECT hp.user_id, 10, 'Participation — ' || h.title, hp.hackathon_id,
       'participation:' || hp.hackathon_id || ':' || hp.user_id
FROM hackathon_participants hp
JOIN hackathons h ON h.id = hp.hackathon_id
WHERE h.start_date >= '2026-12-01'
ON CONFLICT (dedupe_key) DO NOTHING;
