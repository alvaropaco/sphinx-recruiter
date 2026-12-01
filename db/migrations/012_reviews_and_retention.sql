ALTER TABLE interviews ADD COLUMN deleted_at timestamptz, ADD COLUMN assessment_status text
  CHECK (assessment_status IN ('pending','complete','failed'));
CREATE INDEX interviews_retention ON interviews(company_id,retain_until) WHERE retain_until IS NOT NULL;
CREATE TABLE human_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  interview_id uuid NOT NULL,
  reviewer_id uuid NOT NULL REFERENCES recruiting_accounts(id),
  disposition text NOT NULL CHECK(disposition IN ('advance','hold','decline')),
  notes text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(company_id,interview_id) REFERENCES interviews(company_id,id) ON DELETE CASCADE
);
CREATE INDEX human_review_interview ON human_reviews(company_id,interview_id,created_at DESC);
CREATE TABLE interview_tombstones (
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  interview_id uuid NOT NULL,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id,interview_id)
);
CREATE TABLE provider_deletions (
  company_id uuid NOT NULL DEFAULT sphinx_company(),
  interview_id uuid NOT NULL,
  provider_id text NOT NULL,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  PRIMARY KEY(company_id,provider_id),
  FOREIGN KEY(company_id,interview_id) REFERENCES interview_tombstones(company_id,interview_id)
);
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['human_reviews','interview_tombstones','provider_deletions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY company_scope ON %I USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company())', relation);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO sphinx_runtime', relation);
  END LOOP;
END
$$;
