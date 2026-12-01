CREATE TABLE presenter_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  mime text NOT NULL CHECK(mime IN ('image/png','image/webp','image/jpeg','model/gltf-binary')),
  bytes bytea NOT NULL CHECK(octet_length(bytes) BETWEEN 1 AND 8388608),
  UNIQUE(company_id,id)
);
CREATE TABLE company_avatars (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company(),
  name text NOT NULL,
  model_id uuid NOT NULL,
  poster_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  FOREIGN KEY(company_id,model_id) REFERENCES presenter_assets(company_id,id),
  FOREIGN KEY(company_id,poster_id) REFERENCES presenter_assets(company_id,id)
);
CREATE TABLE company_voices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  name text NOT NULL,
  voice_id text NOT NULL,
  agent_id text NOT NULL,
  version_id text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE(company_id,agent_id,version_id)
);
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['presenter_assets','company_avatars','company_voices']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY company_scope ON %I USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company())', relation);
    EXECUTE format('GRANT SELECT ON %I TO sphinx_runtime', relation);
  END LOOP;
END
$$;
GRANT INSERT ON presenter_assets TO sphinx_runtime;
