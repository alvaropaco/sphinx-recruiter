DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sphinx_runtime') THEN
    CREATE ROLE sphinx_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

CREATE FUNCTION sphinx_company() RETURNS uuid LANGUAGE sql STABLE
RETURN nullif(current_setting('sphinx.company_id',true),'')::uuid;

CREATE TABLE companies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug)<=64),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
  active boolean NOT NULL DEFAULT true,
  policy_id uuid
);
CREATE TABLE company_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  notice text NOT NULL,
  retention_days int CHECK (retention_days BETWEEN 1 AND 3650),
  provider_profile jsonb NOT NULL DEFAULT '{}',
  backup_days int NOT NULL DEFAULT 30 CHECK (backup_days BETWEEN 1 AND 3650),
  UNIQUE (company_id,id)
);
ALTER TABLE companies ADD FOREIGN KEY (id,policy_id) REFERENCES company_policies(company_id,id);
INSERT INTO companies(id,slug,name)
VALUES ('00000000-0000-4000-8000-000000000001','0xai','0xAI Career vetting system');
INSERT INTO company_policies(id,company_id,notice)
VALUES ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',
        'O e-mail é usado para contato. A voz é gravada, processada por IA e disponibilizada à equipe de recrutamento.');
UPDATE companies SET policy_id='00000000-0000-4000-8000-000000000002' WHERE slug='0xai';

DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['public_invites','interviews','turns','audio_chunks','audio_transcripts',
                                   'recorded_audio_chunks','live_transcripts','technical_events','speech_cache']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN company_id uuid NOT NULL DEFAULT %L REFERENCES companies(id)',
                   relation,'00000000-0000-4000-8000-000000000001');
    EXECUTE format('ALTER TABLE %I ALTER COLUMN company_id SET DEFAULT coalesce(sphinx_company(), %L::uuid)',
                   relation,'00000000-0000-4000-8000-000000000001');
    EXECUTE format('CREATE INDEX ON %I(company_id)', relation);
  END LOOP;
END
$$;

ALTER TABLE public_invites ADD UNIQUE(company_id,id);
ALTER TABLE interviews ADD UNIQUE(company_id,id),
  ADD FOREIGN KEY(company_id,public_invite_id) REFERENCES public_invites(company_id,id);
ALTER TABLE turns ADD UNIQUE(company_id,interview_id,stage),
  ADD FOREIGN KEY(company_id,interview_id) REFERENCES interviews(company_id,id) ON DELETE CASCADE;
ALTER TABLE technical_events ADD FOREIGN KEY(company_id,interview_id) REFERENCES interviews(company_id,id) ON DELETE CASCADE;
ALTER TABLE speech_cache DROP CONSTRAINT speech_cache_pkey, ADD PRIMARY KEY(company_id,key);
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['audio_chunks','audio_transcripts','recorded_audio_chunks','live_transcripts']
  LOOP
    EXECUTE format('ALTER TABLE %I ADD FOREIGN KEY(company_id,interview_id,stage) REFERENCES turns(company_id,interview_id,stage) ON DELETE CASCADE', relation);
  END LOOP;
  FOREACH relation IN ARRAY ARRAY['public_invites','interviews','turns','audio_chunks','audio_transcripts',
                                  'recorded_audio_chunks','live_transcripts','technical_events','speech_cache','company_policies']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY company_scope ON %I USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company())', relation);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO sphinx_runtime', relation);
  END LOOP;
END
$$;
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON companies USING (id=sphinx_company()) WITH CHECK (id=sphinx_company());
GRANT SELECT, UPDATE ON companies TO sphinx_runtime;
GRANT SELECT, INSERT, DELETE ON login_failures TO sphinx_runtime;

CREATE FUNCTION sphinx_find_invite(digest text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT company_id FROM public.public_invites WHERE invite_hash=digest
  UNION ALL
  SELECT company_id FROM public.interviews WHERE invite_hash=digest AND public_invite_id IS NULL
  LIMIT 1
$$;
CREATE FUNCTION sphinx_company_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT id FROM public.companies WHERE active ORDER BY id
$$;
REVOKE ALL ON FUNCTION sphinx_find_invite(text), sphinx_company_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sphinx_find_invite(text), sphinx_company_ids() TO sphinx_runtime;
