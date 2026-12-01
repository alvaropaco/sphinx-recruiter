CREATE TABLE presentation_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  config jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,id)
);
ALTER TABLE companies ADD COLUMN presentation_id uuid, ADD COLUMN presentation_draft jsonb,
  ADD COLUMN presentation_version int NOT NULL DEFAULT 0,
  ADD FOREIGN KEY(id,presentation_id) REFERENCES presentation_revisions(company_id,id);
INSERT INTO presentation_revisions(id,company_id,config) VALUES
  ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',
   '{"name":"0xAI Career vetting system","accent":"#d7e1c3","background":"#141614","welcome":"Bem-vindo à entrevista.","closing":"A equipe de recrutamento recebeu suas respostas.","showLogo":true,"showName":true,"avatar":"sphinx","voice":"default","appearance":"natural"}');
UPDATE companies SET presentation_id='00000000-0000-4000-8000-000000000003' WHERE slug='0xai';

CREATE TABLE vacancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company() REFERENCES companies(id),
  draft jsonb NOT NULL,
  draft_version int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
  published_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,id)
);
CREATE TABLE vacancy_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL DEFAULT sphinx_company(),
  vacancy_id uuid NOT NULL,
  definition jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(company_id,vacancy_id,id),
  FOREIGN KEY(company_id,vacancy_id) REFERENCES vacancies(company_id,id)
);
ALTER TABLE vacancies ADD FOREIGN KEY(company_id,id,published_id) REFERENCES vacancy_revisions(company_id,vacancy_id,id);
ALTER TABLE public_invites ADD COLUMN vacancy_id uuid,
  ADD FOREIGN KEY(company_id,vacancy_id) REFERENCES vacancies(company_id,id);
CREATE INDEX vacancy_invites ON public_invites(company_id,vacancy_id);
ALTER TABLE interviews ADD COLUMN vacancy_id uuid, ADD COLUMN vacancy_revision_id uuid,
  ADD COLUMN presentation_id uuid, ADD COLUMN policy_id uuid, ADD COLUMN snapshot jsonb,
  ADD COLUMN retain_until timestamptz,
  ADD FOREIGN KEY(company_id,vacancy_id,vacancy_revision_id) REFERENCES vacancy_revisions(company_id,vacancy_id,id),
  ADD FOREIGN KEY(company_id,presentation_id) REFERENCES presentation_revisions(company_id,id),
  ADD FOREIGN KEY(company_id,policy_id) REFERENCES company_policies(company_id,id);
ALTER TABLE interviews DROP CONSTRAINT interviews_flow_version_check,
  ADD CHECK (flow_version IN (1,2,3)),
  ADD CHECK (flow_version<>3 OR (vacancy_id IS NOT NULL AND vacancy_revision_id IS NOT NULL AND policy_id IS NOT NULL AND snapshot IS NOT NULL));
ALTER TABLE turns ADD COLUMN configurable_turn uuid UNIQUE;
ALTER TABLE turns DROP CONSTRAINT turns_normalized_question_key;
CREATE UNIQUE INDEX legacy_turn_questions ON turns(company_id,normalized_question) WHERE configurable_turn IS NULL;
CREATE INDEX vacancies_company_list ON vacancies(company_id,created_at DESC);
DO $$
DECLARE relation text;
BEGIN
  FOREACH relation IN ARRAY ARRAY['presentation_revisions','vacancies','vacancy_revisions']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', relation);
    EXECUTE format('CREATE POLICY company_scope ON %I USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company())', relation);
  END LOOP;
END
$$;
GRANT SELECT,INSERT ON presentation_revisions,vacancy_revisions TO sphinx_runtime;
GRANT SELECT,INSERT,UPDATE ON vacancies TO sphinx_runtime;
