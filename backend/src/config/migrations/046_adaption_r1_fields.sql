ALTER TABLE round1_submissions ADD COLUMN IF NOT EXISTS adaption_email TEXT;
ALTER TABLE round1_submissions ADD COLUMN IF NOT EXISTS adaption_project_url TEXT;
ALTER TABLE round1_submissions ADD COLUMN IF NOT EXISTS adaption_registered BOOLEAN DEFAULT FALSE;
