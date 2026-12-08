-- Permanent membership removal for the hosted production pilot.
-- Access mappings and invitation PII can be removed; history, private workspace and session records remain.
BEGIN;

CREATE TABLE production_account_retirement (
  tenant_id text NOT NULL REFERENCES production_tenant(id),
  user_id text NOT NULL CHECK (user_id ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  role text NOT NULL CHECK (role IN ('counter', 'reviewer', 'resolver', 'coordinator')),
  removed_by text NOT NULL CHECK (removed_by ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  removed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE OR REPLACE FUNCTION refuse_account_retirement_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Account retirement history is append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER production_account_retirement_append_only
  BEFORE UPDATE OR DELETE ON production_account_retirement
  FOR EACH ROW EXECUTE FUNCTION refuse_account_retirement_change();
CREATE TRIGGER production_account_retirement_no_truncate
  BEFORE TRUNCATE ON production_account_retirement
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_account_retirement_change();

CREATE OR REPLACE FUNCTION refuse_retired_production_user_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('production-coordinator-admin:' || NEW.tenant_id, 0));
  IF EXISTS (SELECT 1 FROM production_account_retirement r
      WHERE r.tenant_id=NEW.tenant_id AND r.user_id=NEW.user_id) THEN
    RAISE EXCEPTION 'This user ID has been permanently retired' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER production_account_retired_id
  BEFORE INSERT OR UPDATE OF tenant_id, user_id ON production_account
  FOR EACH ROW EXECUTE FUNCTION refuse_retired_production_user_id();
CREATE TRIGGER production_invite_retired_id
  BEFORE INSERT OR UPDATE OF tenant_id, user_id ON production_invite
  FOR EACH ROW EXECUTE FUNCTION refuse_retired_production_user_id();

COMMIT;
