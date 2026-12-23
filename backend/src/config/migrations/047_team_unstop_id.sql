-- Team rename sync: stable Unstop identity for imported teams.
-- Import matches by (hackathon_id, unstop_team_id) first, so a
-- team renamed on Unstop updates the same portal team instead
-- of creating a duplicate shell with the old leader-name.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS unstop_team_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_teams_hackathon_unstop_team
  ON teams (hackathon_id, unstop_team_id)
  WHERE unstop_team_id IS NOT NULL AND unstop_team_id <> '';
