CREATE TABLE IF NOT EXISTS prizes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hackathon_id UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  prize_value TEXT DEFAULT '',
  eligibility_type TEXT NOT NULL DEFAULT 'rank' CHECK (eligibility_type IN ('rank','team','all')),
  rank_from INT,
  rank_to INT,
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  quantity INT NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS prize_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prize_id UUID NOT NULL REFERENCES prizes(id) ON DELETE CASCADE,
  hackathon_id UUID NOT NULL REFERENCES hackathons(id) ON DELETE CASCADE,
  team_id UUID REFERENCES teams(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claimant_name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  upi_id TEXT DEFAULT '',
  delivery_address TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'CLAIMED' CHECK (status IN ('CLAIMED','APPROVED','DELIVERED','REJECTED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(prize_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_prizes_hackathon ON prizes(hackathon_id);
CREATE INDEX IF NOT EXISTS idx_prize_claims_hackathon ON prize_claims(hackathon_id);
