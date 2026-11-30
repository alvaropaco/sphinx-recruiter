ALTER TABLE live_transcripts DROP CONSTRAINT live_transcripts_stage_check;
ALTER TABLE live_transcripts ADD CONSTRAINT live_transcripts_stage_check CHECK (stage BETWEEN 1 AND 3);
ALTER TABLE live_transcripts ADD COLUMN role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'agent'));
ALTER TABLE live_transcripts DROP CONSTRAINT live_transcripts_pkey;
ALTER TABLE live_transcripts ADD PRIMARY KEY (interview_id, stage, segment, event_id, role);
