-- 044: CC Hype backfill from ALL past CampusCode events.
-- Koushik (19 Dec 2026): hype starts from our first event, not
-- just OpenVerse — FirstCommit '26, ReBuild '26 and OpenVerse '26
-- participants each get participation +10 per event, so old
-- students accumulate extra score. Migration 043 only backfilled
-- events starting Dec 2026 (OpenVerse); this covers the earlier
-- events too. Same dedupe_key as the live join hooks
-- (participation:<event>:<user>), so re-running and overlap with
-- 043 are both no-ops. Withdrawn registrations earn nothing.
-- created_at = joined_at so transaction history reads in true
-- chronological order. Idempotent: safe to re-run.
INSERT INTO hype_transactions (user_id, points, reason, event_id, dedupe_key, created_at)
SELECT hp.user_id, 10, 'Participation — ' || h.title, hp.hackathon_id,
       'participation:' || hp.hackathon_id || ':' || hp.user_id,
       hp.joined_at
FROM hackathon_participants hp
JOIN hackathons h ON h.id = hp.hackathon_id
WHERE hp.status <> 'WITHDRAWN'
  AND (h.title ILIKE '%FirstCommit%'
    OR h.title ILIKE '%ReBuild%'
    OR h.title ILIKE '%OpenVerse%')
ON CONFLICT (dedupe_key) DO NOTHING;
