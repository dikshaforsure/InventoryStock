BEGIN;

-- Destructive inventory deletion is a two-step, short-lived operation. Only a SHA-256
-- digest of the random confirmation token is stored; it is bound to one Coordinator,
-- one authenticated session, and the exact inventory name displayed at challenge time.
CREATE TABLE production_tenant_deletion_challenge (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  tenant_id text NOT NULL REFERENCES production_tenant(id),
  actor text NOT NULL,
  session_key text NOT NULL CHECK (session_key ~ '^[0-9a-f]{64}$'),
  inventory_name_hash text NOT NULL CHECK (inventory_name_hash ~ '^[0-9a-f]{64}$'),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  CHECK (expires_at > created_at),
  UNIQUE (tenant_id, actor)
);
CREATE INDEX production_tenant_deletion_challenge_expiry
  ON production_tenant_deletion_challenge (expires_at);

-- These transaction-local markers are set only by the server-side deletion transaction,
-- after reauthentication, Coordinator authorization, challenge validation, tenant locks,
-- and the ownership preflight have all succeeded. No TRUNCATE is used by the purge.
CREATE OR REPLACE FUNCTION spectov_tenant_purge_allows(candidate text)
RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT candidate IS NOT NULL
    AND candidate = nullif(current_setting('spectov.tenant_purge_tenant', true), '')
$$;

-- stocktake_item and legacy record_event rows have no tenant_id. Their ownership is
-- established from the temporary item manifest created inside the purge transaction.
CREATE OR REPLACE FUNCTION spectov_tenant_purge_owns_item(candidate text)
RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE
  found_item boolean;
BEGIN
  IF candidate IS NULL
     OR nullif(current_setting('spectov.tenant_purge_tenant', true), '') IS NULL
     OR to_regclass('pg_temp.spectov_tenant_purge_items') IS NULL THEN
    RETURN false;
  END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM pg_temp.spectov_tenant_purge_items WHERE item_id = $1)'
    INTO found_item USING candidate;
  RETURN found_item;
END; $$;

-- A tenant purge is the only exception to the normal immutability rule for approved
-- observations and conflicts. Ordinary callers cannot authorize a different tenant.
CREATE OR REPLACE FUNCTION refuse_approved_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND (
    spectov_tenant_purge_allows(OLD.tenant_id)
    OR (OLD.tenant_id IS NULL AND spectov_tenant_purge_owns_item(OLD.item_id))
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF approved_row(OLD.tenant_id, OLD.item_id) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF approved_row(NEW.tenant_id, NEW.item_id) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END; $$;

CREATE OR REPLACE FUNCTION refuse_approved_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM shared_row WHERE tenant_id=NEW.tenant_id AND item_id=NEW.item_id FOR KEY SHARE;
    IF FOUND THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF approved_count(OLD.tenant_id, OLD.count_id) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF approved_count(NEW.tenant_id, NEW.count_id) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END; $$;

CREATE OR REPLACE FUNCTION refuse_approved_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_owns_item(OLD.id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM stocktake_item WHERE id=NEW.id FOR KEY SHARE;
    IF FOUND THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF EXISTS (SELECT 1 FROM shared_row WHERE item_id=OLD.id AND approved_count(tenant_id, count_id)) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM shared_count WHERE count_id=NEW.stocktake AND status='approved') THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END; $$;

CREATE OR REPLACE FUNCTION refuse_approved_observation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND EXISTS (
    SELECT 1 FROM count_conflict f
    WHERE f.id=OLD.conflict_id AND spectov_tenant_purge_allows(f.tenant_id)
  ) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM 1 FROM conflict_observation WHERE conflict_id=NEW.conflict_id AND event_id=NEW.event_id FOR KEY SHARE;
    IF FOUND THEN
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    IF EXISTS (SELECT 1 FROM count_conflict f WHERE f.id=OLD.conflict_id AND approved_row(f.tenant_id, f.item_id)) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    IF EXISTS (SELECT 1 FROM count_conflict f WHERE f.id=NEW.conflict_id AND approved_row(f.tenant_id, f.item_id)) THEN
      RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  RETURN OLD;
END; $$;

CREATE OR REPLACE FUNCTION guard_count_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'The count audit is append-only' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM count_transition WHERE tenant_id=NEW.tenant_id AND count_id=NEW.count_id AND to_status='approved')
     OR NEW.to_status <> 'approved' AND approved_count(NEW.tenant_id, NEW.count_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION guard_auth_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Session records are retained' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.session_key <> OLD.session_key OR NEW.tenant_id <> OLD.tenant_id OR NEW.user_id <> OLD.user_id
     OR NEW.authenticated_at <> OLD.authenticated_at OR NEW.first_seen <> OLD.first_seen
     OR OLD.ended_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'An ended session is final' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION guard_session_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'DELETE' OR NEW.revoked_through < OLD.revoked_through
     OR NEW.tenant_id <> OLD.tenant_id OR NEW.user_id <> OLD.user_id THEN
    RAISE EXCEPTION 'A revocation only moves forward' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION guard_approved_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.line_count <> 0 OR NEW.lines_digest <> repeat('0', 64)
       OR NOT approved_count(NEW.tenant_id, NEW.count_id) THEN
      RAISE EXCEPTION 'A report snapshot is written only by approval' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.lines_digest = repeat('0', 64)
     AND (SELECT h.xmin::text FROM approved_report h WHERE h.tenant_id = OLD.tenant_id AND h.count_id = OLD.count_id)
       = pg_current_xact_id()::xid::text
     AND current_setting('spectov.snapshot_seal', true) = OLD.tenant_id || '/' || OLD.count_id
     AND (NEW.tenant_id, NEW.count_id, NEW.name, NEW.revision, NEW.approved_by, NEW.approve_operation, NEW.approved_at)
       IS NOT DISTINCT FROM (OLD.tenant_id, OLD.count_id, OLD.name, OLD.revision, OLD.approved_by, OLD.approve_operation, OLD.approved_at) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'An approved report snapshot is immutable' USING ERRCODE = 'check_violation';
END; $$;

CREATE OR REPLACE FUNCTION guard_approved_report_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM approved_report h WHERE h.tenant_id = NEW.tenant_id
       AND h.count_id = NEW.count_id AND h.lines_digest = repeat('0', 64) AND h.xmin::text = pg_current_xact_id()::xid::text) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'An approved report snapshot is immutable' USING ERRCODE = 'check_violation';
END; $$;

CREATE OR REPLACE FUNCTION refuse_delegation_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Delegation history is append-only' USING ERRCODE = 'check_violation';
END; $$;

CREATE OR REPLACE FUNCTION guard_delegation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF spectov_tenant_purge_allows(OLD.tenant_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'A delegation is withdrawn, never deleted' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM count_reviewer WHERE TG_TABLE_NAME = 'count_reviewer'
       AND tenant_id=NEW.tenant_id AND count_id=NEW.count_id AND actor=NEW.actor
     UNION ALL SELECT 1 FROM conflict_resolver WHERE TG_TABLE_NAME = 'conflict_resolver'
       AND tenant_id=NEW.tenant_id AND count_id=NEW.count_id AND actor=NEW.actor) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.tenant_id, NEW.count_id, NEW.actor) IS DISTINCT FROM (OLD.tenant_id, OLD.count_id, OLD.actor) THEN
    RAISE EXCEPTION 'A delegation keeps its tenant, count and delegate' USING ERRCODE = 'check_violation';
  END IF;
  IF approved_count(NEW.tenant_id, NEW.count_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE OR REPLACE FUNCTION refuse_approved_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD
     OR TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM count_assignment WHERE tenant_id=NEW.tenant_id
       AND user_id=NEW.user_id AND item_id=NEW.item_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') AND approved_row(OLD.tenant_id, OLD.item_id)
     OR TG_OP IN ('INSERT','UPDATE') AND approved_row(NEW.tenant_id, NEW.item_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END; $$;

CREATE OR REPLACE FUNCTION refuse_approved_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') AND approved_count(OLD.tenant_id, OLD.count_id)
     OR TG_OP IN ('INSERT','UPDATE') AND approved_count(NEW.tenant_id, NEW.count_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END; $$;

CREATE OR REPLACE FUNCTION refuse_account_retirement_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND spectov_tenant_purge_allows(OLD.tenant_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Account retirement history is append-only' USING ERRCODE = 'check_violation';
END;
$$;

-- A valid production session must belong to a currently enabled inventory account.
-- This prevents an admission request already queued behind a tenant purge's table lock
-- from recreating an auth_session row after the account and inventory have been deleted.
CREATE OR REPLACE FUNCTION require_enabled_production_account_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM production_account
    WHERE tenant_id=NEW.tenant_id AND user_id=NEW.user_id AND enabled
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A session requires an enabled production account' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER auth_session_requires_enabled_account
  BEFORE INSERT ON auth_session
  FOR EACH ROW EXECUTE FUNCTION require_enabled_production_account_session();

COMMIT;
