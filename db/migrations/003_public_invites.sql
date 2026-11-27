CREATE TABLE public_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  profile text NOT NULL DEFAULT '',
  invite_hash text NOT NULL UNIQUE,
  invite_secret text NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE interviews ADD COLUMN public_invite_id uuid REFERENCES public_invites(id);
CREATE INDEX interviews_public_invite ON interviews(public_invite_id);
