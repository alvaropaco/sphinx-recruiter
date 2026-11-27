CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE FUNCTION normalize_question(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
RETURN trim(regexp_replace(lower(translate(value,
  'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç',
  'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc')), '[^a-z0-9]+', ' ', 'g'));

CREATE TABLE interviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_name text NOT NULL,
  profile text NOT NULL DEFAULT '',
  invite_hash text UNIQUE NOT NULL,
  invite_secret text,
  expires_at timestamptz NOT NULL,
  browser_hash text,
  claimed_at timestamptz,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','completed','failed')),
  scenario_id text UNIQUE,
  scenario_signature text UNIQUE,
  stage smallint NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3),
  job_failures int NOT NULL DEFAULT 0,
  next_attempt timestamptz NOT NULL DEFAULT now(),
  evaluation jsonb,
  reviewer_scores jsonb NOT NULL DEFAULT '{}',
  reviewer_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE turns (
  interview_id uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  stage smallint NOT NULL CHECK (stage BETWEEN 1 AND 3),
  question text NOT NULL,
  normalized_question text GENERATED ALWAYS AS (normalize_question(question)) STORED UNIQUE,
  messages jsonb,
  meeting_script text,
  reference_source text,
  reference_quote text,
  opened_at timestamptz,
  deadline timestamptz,
  draft text NOT NULL DEFAULT '',
  draft_revision bigint NOT NULL DEFAULT 0,
  submitted_at timestamptz,
  completion_reason text CHECK (completion_reason IN ('manual','timeout')),
  response text,
  processed_at timestamptz,
  PRIMARY KEY (interview_id, stage)
);
CREATE INDEX turns_similarity ON turns USING gin (normalized_question gin_trgm_ops);

CREATE TABLE audio_chunks (
  interview_id uuid NOT NULL,
  stage smallint NOT NULL CHECK (stage IN (1,3)),
  segment uuid NOT NULL,
  part int NOT NULL CHECK (part BETWEEN 0 AND 179),
  sample_rate int NOT NULL CHECK (sample_rate BETWEEN 8000 AND 96000),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 2 AND 400000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (interview_id, stage, segment, part),
  FOREIGN KEY (interview_id, stage) REFERENCES turns(interview_id, stage) ON DELETE CASCADE
);
CREATE TABLE audio_transcripts (
  interview_id uuid NOT NULL,
  stage smallint NOT NULL,
  segment uuid NOT NULL,
  segment_time timestamptz NOT NULL,
  transcript text NOT NULL,
  PRIMARY KEY (interview_id, stage, segment),
  FOREIGN KEY (interview_id, stage) REFERENCES turns(interview_id, stage) ON DELETE CASCADE
);

CREATE TABLE speech_cache (
  key text PRIMARY KEY,
  clip bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE technical_events (
  interview_id uuid NOT NULL REFERENCES interviews(id) ON DELETE CASCADE,
  stage smallint NOT NULL,
  code text NOT NULL,
  attempts int NOT NULL DEFAULT 1,
  last_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (interview_id, stage, code)
);

CREATE TABLE login_failures (created_at timestamptz NOT NULL DEFAULT now(), bucket text NOT NULL);
CREATE INDEX interviews_work ON interviews(next_attempt) WHERE status = 'active';
CREATE INDEX turns_expiry ON turns(deadline) WHERE submitted_at IS NULL AND deadline IS NOT NULL;
