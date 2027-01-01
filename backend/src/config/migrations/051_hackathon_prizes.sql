-- Proper prize fields on the hackathon itself, entered by the
-- organizer (Create form / Prizes editor) and shown in the
-- student event overview PRIZES card. TEXT so values like
-- "₹25,000" or "$500 credits" work as written.
ALTER TABLE hackathons ADD COLUMN IF NOT EXISTS prize_pool TEXT;
ALTER TABLE hackathons ADD COLUMN IF NOT EXISTS prize_details TEXT;
