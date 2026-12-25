-- 049: Signed partner MoU uploads (one current file per partner)
CREATE TABLE IF NOT EXISTS partner_mou_uploads (
    partner_id UUID PRIMARY KEY REFERENCES partners(id) ON DELETE CASCADE,
    partner_account_id UUID REFERENCES partner_accounts(id) ON DELETE SET NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
    file_data BYTEA NOT NULL,
    file_size INTEGER NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE partner_mou_uploads ENABLE ROW LEVEL SECURITY;
