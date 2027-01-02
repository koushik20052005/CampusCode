CREATE TABLE IF NOT EXISTS event_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hackathon_id UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  overall_rating INT NOT NULL CHECK (overall_rating BETWEEN 1 AND 5),
  rounds_rating INT CHECK (rounds_rating BETWEEN 1 AND 5),
  platform_rating INT CHECK (platform_rating BETWEEN 1 AND 5),
  support_rating INT CHECK (support_rating BETWEEN 1 AND 5),
  prizes_rating INT CHECK (prizes_rating BETWEEN 1 AND 5),
  would_join_again BOOLEAN,
  suggestion TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(hackathon_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_event_feedback_hackathon ON event_feedback(hackathon_id);
