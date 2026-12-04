BEGIN;
-- H5 decision 2: delegation management. Delegating and withdrawing a Reviewer or a conflict resolver are
-- Coordinator commands with receipts (server/counts.ts). Every change to a delegation, through any path,
-- appends one provenance row; nothing is ever updated or deleted there. A delegation is withdrawn, never
-- deleted. An approved count's delegations, assignments and change journal no longer change.
-- Additive and data preserving: existing rows keep their values; nothing is deleted (D-05).

ALTER TABLE count_command DROP CONSTRAINT IF EXISTS count_command_kind_check;
ALTER TABLE count_command ADD CONSTRAINT count_command_kind_check
  CHECK (kind IN ('create','assign','submit','return','approve','delegate','withdraw'));

CREATE TABLE IF NOT EXISTS delegation_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('reviewer','resolver')),
  actor text NOT NULL,              -- the delegate
  enabled boolean NOT NULL,         -- the delegation's state after this change
  source text NOT NULL CHECK (source IN ('seed','command','direct')),
  changed_by text NOT NULL,         -- the Coordinator for a command; the recorded delegator otherwise
  operation_id text,                -- the command's ID; NULL for seed and direct changes
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((source = 'command') = (operation_id IS NOT NULL))
  -- No foreign key to shared_count: its check would take a key-share lock on the count row, so a direct
  -- delegation change would wait behind any holder of the count lock (H3-02 commits a revocation while a
  -- resolution holds it). Every row is written from a delegation row, which itself references the count.
);
CREATE INDEX IF NOT EXISTS delegation_event_count ON delegation_event(tenant_id,count_id,id);

CREATE OR REPLACE FUNCTION refuse_delegation_history_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Delegation history is append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE OR REPLACE TRIGGER delegation_event_append_only BEFORE UPDATE OR DELETE ON delegation_event
  FOR EACH ROW EXECUTE FUNCTION refuse_delegation_history_change();
CREATE OR REPLACE TRIGGER delegation_event_truncate BEFORE TRUNCATE ON delegation_event
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_delegation_history_change();

-- Existing delegations, once: their state now, attributed to their recorded delegator.
INSERT INTO delegation_event(tenant_id,count_id,role,actor,enabled,source,changed_by)
SELECT d.tenant_id,d.count_id,'reviewer',d.actor,d.enabled,'seed',d.delegated_by FROM count_reviewer d
WHERE NOT EXISTS (SELECT 1 FROM delegation_event e WHERE e.tenant_id=d.tenant_id AND e.count_id=d.count_id
  AND e.role='reviewer' AND e.actor=d.actor)
ORDER BY d.tenant_id,d.count_id,d.actor;
INSERT INTO delegation_event(tenant_id,count_id,role,actor,enabled,source,changed_by)
SELECT d.tenant_id,d.count_id,'resolver',d.actor,d.enabled,'seed',d.delegated_by FROM conflict_resolver d
WHERE NOT EXISTS (SELECT 1 FROM delegation_event e WHERE e.tenant_id=d.tenant_id AND e.count_id=d.count_id
  AND e.role='resolver' AND e.actor=d.actor)
ORDER BY d.tenant_id,d.count_id,d.actor;

-- A delegation keeps its identity, is never deleted, and does not change on an approved count. Row
-- triggers fire before ON CONFLICT is decided, so re-inserting an existing row and an update that changes
-- nothing are let through: seed re-runs stay no-ops.
CREATE OR REPLACE FUNCTION guard_delegation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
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
END $$;

-- One provenance row for every change of a delegation's state or delegator. A command names itself for
-- its own transaction through spectov.delegation_operation and spectov.delegation_actor; the fixture seed
-- marks its rows with spectov.delegation_source.
CREATE OR REPLACE FUNCTION record_delegation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE operation text := nullif(current_setting('spectov.delegation_operation', true), '');
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.enabled = OLD.enabled AND NEW.delegated_by = OLD.delegated_by THEN
    RETURN NULL;
  END IF;
  INSERT INTO delegation_event(tenant_id,count_id,role,actor,enabled,source,changed_by,operation_id)
  VALUES (NEW.tenant_id, NEW.count_id, TG_ARGV[0], NEW.actor, NEW.enabled,
    CASE WHEN operation IS NOT NULL THEN 'command'
      WHEN current_setting('spectov.delegation_source', true) = 'seed' THEN 'seed' ELSE 'direct' END,
    coalesce(nullif(current_setting('spectov.delegation_actor', true), ''), NEW.delegated_by), operation);
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER count_reviewer_guard BEFORE INSERT OR UPDATE OR DELETE ON count_reviewer
  FOR EACH ROW EXECUTE FUNCTION guard_delegation();
CREATE OR REPLACE TRIGGER conflict_resolver_guard BEFORE INSERT OR UPDATE OR DELETE ON conflict_resolver
  FOR EACH ROW EXECUTE FUNCTION guard_delegation();
CREATE OR REPLACE TRIGGER count_reviewer_history AFTER INSERT OR UPDATE ON count_reviewer
  FOR EACH ROW EXECUTE FUNCTION record_delegation('reviewer');
CREATE OR REPLACE TRIGGER conflict_resolver_history AFTER INSERT OR UPDATE ON conflict_resolver
  FOR EACH ROW EXECUTE FUNCTION record_delegation('resolver');

-- Assignments to a line of an approved count, by its own tenant.
CREATE OR REPLACE FUNCTION refuse_approved_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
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
END $$;
CREATE OR REPLACE TRIGGER count_assignment_approved BEFORE INSERT OR UPDATE OR DELETE ON count_assignment
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_assignment();

-- The change journal of an approved count.
CREATE OR REPLACE FUNCTION refuse_approved_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') AND approved_count(OLD.tenant_id, OLD.count_id)
     OR TG_OP IN ('INSERT','UPDATE') AND approved_count(NEW.tenant_id, NEW.count_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE OR REPLACE TRIGGER count_change_approved BEFORE INSERT OR UPDATE OR DELETE ON count_change
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_journal();

-- TRUNCATE skips row triggers. Assignments and the journal: refused while any approved count exists (as db/008).
-- A delegation is never deleted, so its tables are never truncated.
CREATE OR REPLACE FUNCTION refuse_delegation_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'A delegation is withdrawn, never deleted' USING ERRCODE = 'check_violation';
END $$;
CREATE OR REPLACE TRIGGER count_reviewer_truncate BEFORE TRUNCATE ON count_reviewer
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_delegation_truncate();
CREATE OR REPLACE TRIGGER conflict_resolver_truncate BEFORE TRUNCATE ON conflict_resolver
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_delegation_truncate();
CREATE OR REPLACE TRIGGER count_assignment_truncate BEFORE TRUNCATE ON count_assignment
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER count_change_truncate BEFORE TRUNCATE ON count_change
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
COMMIT;
