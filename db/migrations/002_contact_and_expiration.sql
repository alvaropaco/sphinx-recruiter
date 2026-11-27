ALTER TABLE interviews ALTER COLUMN expires_at DROP NOT NULL;
ALTER TABLE interviews ADD COLUMN candidate_email text;
