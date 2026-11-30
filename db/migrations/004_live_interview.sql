CREATE TABLE live_transcripts (
  interview_id uuid NOT NULL,
  stage smallint NOT NULL CHECK (stage IN (1,3)),
  segment uuid NOT NULL,
  event_id bigint NOT NULL,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (interview_id, stage, segment, event_id),
  FOREIGN KEY (interview_id, stage) REFERENCES turns(interview_id, stage) ON DELETE CASCADE
);
