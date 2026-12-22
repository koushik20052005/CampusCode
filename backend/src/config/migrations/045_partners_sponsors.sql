-- 045: Partners / Sponsors (organizer-managed) + partner accounts
-- Partner can access ONLY assigned event. Accounts created from
-- backend by organizer: partner login ID + password + TOTP 2FA.
-- Idempotent.
CREATE TABLE IF NOT EXISTS partners (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(160) NOT NULL,
    category VARCHAR(40) NOT NULL DEFAULT 'Supportive'
        CHECK (category IN ('IDE','Official','Track','Media','Supportive','Prize','Community')),
    logo_url TEXT,
    website_url TEXT,
    contact_name VARCHAR(160),
    contact_email VARCHAR(255),
    assigned_event_id UUID REFERENCES hackathons(id) ON DELETE SET NULL,
    prizes JSONB NOT NULL DEFAULT '[]'::jsonb,
    contribution TEXT,
    source VARCHAR(80) NOT NULL DEFAULT 'Created from backend',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_partners_name_event
    ON partners (LOWER(name), COALESCE(assigned_event_id,'00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX IF NOT EXISTS idx_partners_event ON partners(assigned_event_id);
ALTER TABLE partners ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS partner_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id UUID NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    partner_login_id VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    totp_secret_encrypted TEXT,
    totp_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_event_id UUID REFERENCES hackathons(id) ON DELETE SET NULL,
    category VARCHAR(40) NOT NULL DEFAULT 'Supportive',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_partner_accounts_email ON partner_accounts(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_partner_accounts_partner ON partner_accounts(partner_id);
ALTER TABLE partner_accounts ENABLE ROW LEVEL SECURITY;

-- Link existing per-event sponsor cards to partner records + prizes list
ALTER TABLE hackathon_sponsors ADD COLUMN IF NOT EXISTS partner_id UUID REFERENCES partners(id) ON DELETE SET NULL;
ALTER TABLE hackathon_sponsors ADD COLUMN IF NOT EXISTS category VARCHAR(40) DEFAULT 'Supportive';
ALTER TABLE hackathon_sponsors ADD COLUMN IF NOT EXISTS prizes JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS idx_hackathon_sponsors_partner
    ON hackathon_sponsors(partner_id) WHERE partner_id IS NOT NULL;

-- Seed NexusCode IDE Sponsor for OpenVerse '26 (created from backend)
INSERT INTO partners (name, category, logo_url, contact_name, assigned_event_id, prizes, contribution, source)
SELECT 'NexusCode','IDE','https://campuscode-changes.vercel.app/nexuscode-logo.png','Raviteja', h.id,
  '["1st Place Team: 1 Year NexusCode Desktop IDE Pro + Hosted AI Starter Credits + Winner Spotlight","2nd Place Team: 6 Months NexusCode Desktop IDE Pro + Hosted AI Starter Credits + Winner Spotlight","3rd Place Team: 3 Months NexusCode Desktop IDE Pro + Hosted AI Starter Credits + Winner Spotlight"]'::jsonb,
  'IDE Sponsor — NexusCode Desktop IDE Pro for winning teams','Created from backend'
FROM hackathons h WHERE h.title ILIKE '%OpenVerse%' ORDER BY h.created_at DESC LIMIT 1
ON CONFLICT DO NOTHING;

-- Sponsor card sync happens from organizer panel once website is set.
