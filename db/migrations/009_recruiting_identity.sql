CREATE TABLE recruiting_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email=lower(email) AND length(email)<=254),
  password_digest text NOT NULL,
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE company_memberships (
  company_id uuid NOT NULL REFERENCES companies(id),
  account_id uuid NOT NULL REFERENCES recruiting_accounts(id),
  role text NOT NULL CHECK (role IN ('administrator','recruiter')),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(company_id,account_id)
);
CREATE TABLE recruiting_activations (
  digest text PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES companies(id),
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('administrator','recruiter')),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE INDEX recruiting_activations_company_email ON recruiting_activations(company_id,email);
CREATE TABLE recruiting_sessions (
  digest text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES recruiting_accounts(id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

ALTER TABLE company_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY company_scope ON company_memberships
  USING (company_id=sphinx_company()) WITH CHECK (company_id=sphinx_company());
GRANT SELECT,INSERT,UPDATE ON company_memberships TO sphinx_runtime;
GRANT SELECT,INSERT,UPDATE ON recruiting_accounts,recruiting_activations,recruiting_sessions TO sphinx_runtime;

CREATE FUNCTION sphinx_memberships(account uuid)
RETURNS TABLE(id uuid,slug text,name text,role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  SELECT c.id,c.slug,c.name,m.role FROM public.company_memberships m
    JOIN public.companies c ON c.id=m.company_id
  WHERE m.account_id=account AND m.active AND c.active ORDER BY c.slug
$$;
REVOKE ALL ON FUNCTION sphinx_memberships(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sphinx_memberships(uuid) TO sphinx_runtime;
