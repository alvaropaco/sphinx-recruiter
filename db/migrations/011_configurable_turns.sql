ALTER TABLE interviews DROP CONSTRAINT interviews_stage_check,
  ADD CHECK (stage BETWEEN 1 AND 10 AND (flow_version=3 OR stage<=5));
ALTER TABLE turns DROP CONSTRAINT turns_stage_check,
  ADD COLUMN answer_state text CHECK (answer_state IN ('submitted','partial','unanswered')),
  ADD COLUMN finish_manifest jsonb,
  ADD COLUMN finish_requested_at timestamptz,
  ADD CHECK (stage BETWEEN 1 AND 10 AND (configurable_turn IS NOT NULL OR stage<=5));
ALTER TABLE recorded_audio_chunks DROP CONSTRAINT recorded_audio_chunks_stage_check,
  ADD COLUMN part_offset int CHECK (part_offset>=0),
  ADD COLUMN capture_order int CHECK (capture_order BETWEEN 0 AND 11),
  ADD CHECK (stage BETWEEN 1 AND 10);
ALTER TABLE live_transcripts DROP CONSTRAINT live_transcripts_stage_check,
  ADD CHECK (stage BETWEEN 1 AND 10);

CREATE TABLE provider_conversations (
  id text PRIMARY KEY,
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  interview_id uuid NOT NULL,
  stage smallint NOT NULL,
  provider_revision text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(company_id,interview_id,stage) REFERENCES turns(company_id,interview_id,stage) ON DELETE CASCADE
);
CREATE TABLE interview_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  interview_id uuid NOT NULL,
  stage smallint NOT NULL,
  kind text NOT NULL CHECK (kind IN ('transcribe','assess')),
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  lease_id uuid,
  attempts int NOT NULL DEFAULT 0,
  result text CHECK(result IN ('complete','failed')),
  UNIQUE(company_id,interview_id,stage,kind),
  FOREIGN KEY(company_id,interview_id,stage) REFERENCES turns(company_id,interview_id,stage) ON DELETE CASCADE
);
CREATE INDEX interview_job_ready ON interview_jobs(company_id,available_at) WHERE result IS NULL;
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['provider_conversations','interview_jobs']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY company_scope ON %I USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company())', relation);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO sphinx_runtime', relation);
  END LOOP;
END
$$;
