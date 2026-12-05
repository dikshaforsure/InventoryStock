-- Invites by email (pilot, 2026-12-05). The first sign-in whose provider-verified email matches an open
-- invite creates the account. Invites are claimed or withdrawn, never deleted.
CREATE TABLE production_invite (
  tenant_id text NOT NULL REFERENCES production_tenant(id),
  email text NOT NULL CHECK (email = lower(email) AND email ~ '^[^@\s]{1,64}@[^@\s]{1,255}$'),
  user_id text NOT NULL CHECK (user_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  coordinator boolean NOT NULL DEFAULT false,
  invited_by text NOT NULL,
  invited_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  withdrawn_at timestamptz,
  PRIMARY KEY (tenant_id, email)
);
CREATE UNIQUE INDEX production_invite_open_email ON production_invite (email) WHERE claimed_at IS NULL AND withdrawn_at IS NULL;
