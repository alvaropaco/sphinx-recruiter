-- Candidate recordings are retained for review and recovery of missing transcripts.
CREATE TABLE recorded_audio_chunks (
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
