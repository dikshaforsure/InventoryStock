-- H5-01 session registry (FR-09, AC-09, approved H5 decision 4). Fixture-backed: production has no
-- authenticator and fails closed, so this table is written only for sessions an authenticator accepted.
-- A session key is a SHA-256 of the authenticator's session identifier, never the secret itself.
-- Times are server milliseconds, the same clock as the principal's authenticatedAt.
CREATE TABLE IF NOT EXISTS auth_session (
  session_key text PRIMARY KEY CHECK (session_key ~ '^[0-9a-f]{64}$'),
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  authenticated_at bigint NOT NULL,
  first_seen bigint NOT NULL,
  ended_at bigint,
  end_reason text CHECK (end_reason IN ('sign-out', 'revoked')),
  ended_by text,
  end_operation text,
  CHECK ((ended_at IS NULL) = (end_reason IS NULL) AND (ended_at IS NULL) = (ended_by IS NULL))
);
CREATE INDEX IF NOT EXISTS auth_session_user ON auth_session (tenant_id, user_id) WHERE ended_at IS NULL;

-- Revocation of a user in a tenant ends every session that began at or before revoked_through,
-- including a session the registry first sees later. The watermark only moves forward.
CREATE TABLE IF NOT EXISTS session_revocation (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  revoked_through bigint NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);

-- Receipts for sign-out and revocation (D-06 windows, as for count commands).
CREATE TABLE IF NOT EXISTS session_command (
  tenant_id text NOT NULL,
  actor text NOT NULL,
  operation_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('sign-out', 'revoke')),
  fingerprint text NOT NULL,
  outcome jsonb NOT NULL,
  available_until timestamptz NOT NULL,
  PRIMARY KEY (tenant_id, actor, operation_id)
);

-- An ended session never restarts and its identity never changes. Nothing is deleted (D-05).
CREATE OR REPLACE FUNCTION guard_auth_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Session records are retained' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.session_key <> OLD.session_key OR NEW.tenant_id <> OLD.tenant_id OR NEW.user_id <> OLD.user_id
     OR NEW.authenticated_at <> OLD.authenticated_at OR NEW.first_seen <> OLD.first_seen
     OR OLD.ended_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'An ended session is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER auth_session_guard BEFORE UPDATE OR DELETE ON auth_session
  FOR EACH ROW EXECUTE FUNCTION guard_auth_session();

CREATE OR REPLACE FUNCTION guard_session_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.revoked_through < OLD.revoked_through
     OR NEW.tenant_id <> OLD.tenant_id OR NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'A revocation only moves forward' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER session_revocation_guard BEFORE UPDATE OR DELETE ON session_revocation
  FOR EACH ROW EXECUTE FUNCTION guard_session_revocation();

CREATE OR REPLACE FUNCTION refuse_session_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Session records are retained' USING ERRCODE = 'check_violation';
END $$;
CREATE OR REPLACE TRIGGER auth_session_no_truncate BEFORE TRUNCATE ON auth_session
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_session_truncate();
CREATE OR REPLACE TRIGGER session_revocation_no_truncate BEFORE TRUNCATE ON session_revocation
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_session_truncate();
