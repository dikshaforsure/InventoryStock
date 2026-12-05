BEGIN;
-- H4 count lifecycle, roles, frozen baseline and count command receipts.
-- Additive and data preserving: existing rows keep their values; nothing is deleted.

-- Lifecycle. Submitted and Approved counts are closed through the unchanged H3 closure fence
-- (is_open=false stamps invalidated_at). An H3-closed count may still have status open.
ALTER TABLE shared_count
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'open',
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS return_reason text,
  ADD COLUMN IF NOT EXISTS created_by text,
  ADD COLUMN IF NOT EXISTS name text CHECK (name IS NULL OR btrim(name) <> '' AND length(name) <= 80);
ALTER TABLE shared_count DROP CONSTRAINT IF EXISTS shared_count_h4_status;
ALTER TABLE shared_count ADD CONSTRAINT shared_count_h4_status CHECK (
  status IN ('open','submitted','returned','approved') AND revision > 0
  AND (status NOT IN ('submitted','approved') OR NOT is_open)
  AND (status <> 'returned' OR btrim(coalesce(return_reason,'')) <> '')
  AND (return_reason IS NULL OR length(return_reason) <= 512));

-- I7: baseline and pack size never change once a count line exists.
CREATE OR REPLACE FUNCTION freeze_baseline() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.expected_quantity IS DISTINCT FROM OLD.expected_quantity
     OR NEW.frozen_pack_size IS DISTINCT FROM OLD.frozen_pack_size THEN
    RAISE EXCEPTION 'Baseline and pack size are frozen' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER stocktake_item_frozen BEFORE UPDATE ON stocktake_item
  FOR EACH ROW EXECUTE FUNCTION freeze_baseline();

-- I4: only legal transitions, each advancing the count revision by exactly one; Approved is immutable.
CREATE OR REPLACE FUNCTION guard_count_lifecycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'approved' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT ((OLD.status IN ('open','returned') AND NEW.status = 'submitted')
         OR (OLD.status = 'submitted' AND NEW.status IN ('returned','approved'))) THEN
      RAISE EXCEPTION 'Illegal count transition % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.revision <> OLD.revision + 1 THEN
      RAISE EXCEPTION 'A count transition advances the revision by one' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.revision <> OLD.revision THEN
    RAISE EXCEPTION 'The count revision changes only with a transition' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER shared_count_lifecycle BEFORE UPDATE ON shared_count
  FOR EACH ROW EXECUTE FUNCTION guard_count_lifecycle();

CREATE OR REPLACE FUNCTION approved_row(tenant text, item text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM shared_row r JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
    WHERE r.tenant_id=tenant AND r.item_id=item AND c.status='approved')
$$;
CREATE OR REPLACE FUNCTION refuse_approved_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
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
END $$;
CREATE OR REPLACE TRIGGER record_event_approved BEFORE INSERT OR UPDATE OR DELETE ON record_event
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_change();
CREATE OR REPLACE TRIGGER count_conflict_approved BEFORE INSERT OR UPDATE OR DELETE ON count_conflict
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_change();

-- An approved count gains, loses and changes no line: checked by the count on both sides of the change.
-- Row triggers fire before ON CONFLICT is decided, so an insert of a row that already exists (locked, so it
-- cannot vanish meanwhile) and an update that changes nothing, compared as stored text, are let through:
-- the migration and seed re-runs stay no-ops on an approved count.
CREATE OR REPLACE FUNCTION approved_count(tenant text, count_name text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM shared_count WHERE tenant_id=tenant AND count_id=count_name AND status='approved')
$$;
CREATE OR REPLACE FUNCTION refuse_approved_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Locked, so a concurrent delete of that row is waited for and then seen: it cannot pass a new row.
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
END $$;
CREATE OR REPLACE TRIGGER shared_row_approved BEFORE INSERT OR UPDATE OR DELETE ON shared_row
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_line();

-- Line names and shelves shown in the final report. Line IDs are global, so a line in an approved
-- count of any tenant is frozen; a new line may not be filed under an approved count's ID.
CREATE OR REPLACE FUNCTION refuse_approved_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Locked, so a concurrent delete of that row is waited for and then seen: it cannot pass a new row.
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
END $$;
CREATE OR REPLACE TRIGGER stocktake_item_approved BEFORE INSERT OR UPDATE OR DELETE ON stocktake_item
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_item();

-- The observations behind a conflict of an approved count.
CREATE OR REPLACE FUNCTION refuse_approved_observation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW::text IS NOT DISTINCT FROM OLD::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    -- Locked, so a concurrent delete of that row is waited for and then seen: it cannot pass a new row.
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
END $$;
CREATE OR REPLACE TRIGGER conflict_observation_approved BEFORE INSERT OR UPDATE OR DELETE ON conflict_observation
  FOR EACH ROW EXECUTE FUNCTION refuse_approved_observation();

-- TRUNCATE skips row triggers, including through CASCADE: refuse it on every table an approved count reads
-- while any approved count exists.
CREATE OR REPLACE FUNCTION refuse_approved_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM shared_count WHERE status='approved') THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER shared_count_truncate BEFORE TRUNCATE ON shared_count
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER shared_row_truncate BEFORE TRUNCATE ON shared_row
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER stocktake_item_truncate BEFORE TRUNCATE ON stocktake_item
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER record_event_truncate BEFORE TRUNCATE ON record_event
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER count_conflict_truncate BEFORE TRUNCATE ON count_conflict
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();
CREATE OR REPLACE TRIGGER conflict_observation_truncate BEFORE TRUNCATE ON conflict_observation
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_approved_truncate();

-- Roles (decision 4): fixture-seeded only. With no rows, every setup and review command fails closed.
CREATE TABLE IF NOT EXISTS count_coordinator (
  tenant_id text NOT NULL,
  actor text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id,actor)
);
CREATE TABLE IF NOT EXISTS count_reviewer (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  actor text NOT NULL,
  delegated_by text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id,count_id,actor),
  FOREIGN KEY (tenant_id,count_id) REFERENCES shared_count
);

-- Tenant catalog entries supply the baseline copied at setup. Existing global entries keep tenant_id NULL.
ALTER TABLE catalog_item
  ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS name text,
  ADD COLUMN IF NOT EXISTS shelf text,
  ADD COLUMN IF NOT EXISTS on_hand integer CHECK (on_hand >= 0);

-- I3: one receipt per count command ID, kept through the 30-day window plus 30 days.
CREATE TABLE IF NOT EXISTS count_command (
  tenant_id text NOT NULL,
  actor text NOT NULL,
  operation_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('create','assign','submit','return','approve')),
  count_id text NOT NULL,
  fingerprint text NOT NULL,
  outcome jsonb NOT NULL,
  executed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_until timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,actor,operation_id)
);

-- Audit: exactly one row per executed transition command.
CREATE TABLE IF NOT EXISTS count_transition (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  actor text NOT NULL,
  operation_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('submit','return','approve')),
  from_status text NOT NULL,
  to_status text NOT NULL,
  revision integer NOT NULL,
  reason text,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (tenant_id,actor,operation_id),
  FOREIGN KEY (tenant_id,count_id) REFERENCES shared_count
);
-- The audit is append-only, and approval is its last entry for a count.
CREATE OR REPLACE FUNCTION guard_count_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'The count audit is append-only' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM count_transition WHERE tenant_id=NEW.tenant_id AND count_id=NEW.count_id AND to_status='approved')
     OR NEW.to_status <> 'approved' AND approved_count(NEW.tenant_id, NEW.count_id) THEN
    RAISE EXCEPTION 'An approved count is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER count_transition_audit BEFORE INSERT OR UPDATE OR DELETE ON count_transition
  FOR EACH ROW EXECUTE FUNCTION guard_count_audit();
CREATE OR REPLACE TRIGGER count_transition_truncate BEFORE TRUNCATE ON count_transition
  FOR EACH STATEMENT EXECUTE FUNCTION guard_count_audit();
COMMIT;
