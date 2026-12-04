BEGIN;
-- H5 decision 6 (owner, December 4, 2026): tenant-scoped, immutable approved-report snapshots.
-- The approved report is copied once, per tenant, in the transaction that approves the count. Later
-- changes to shared line data never reach it. The shared inventory records and every H4 guard stay
-- as they are; the snapshot is an additional, write-once record. Nothing is deleted (D-05).
CREATE TABLE IF NOT EXISTS approved_report (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  name text NOT NULL,
  revision integer NOT NULL,
  approved_by text,              -- from the approval audit row; NULL only for a backfilled count without one
  approve_operation text,
  approved_at timestamptz NOT NULL,
  line_count integer NOT NULL,
  lines_digest text NOT NULL CHECK (lines_digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (tenant_id, count_id),
  FOREIGN KEY (tenant_id, count_id) REFERENCES shared_count
);
CREATE TABLE IF NOT EXISTS approved_report_line (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  item_id text NOT NULL,
  shelf text NOT NULL,
  item text NOT NULL,
  expected integer NOT NULL,
  pack_size integer NOT NULL,
  official integer,
  reason text,
  recorded_by text,
  PRIMARY KEY (tenant_id, count_id, item_id),
  FOREIGN KEY (tenant_id, count_id) REFERENCES approved_report
);

-- The canonical digest of a snapshot's lines, so any later difference is detectable.
CREATE OR REPLACE FUNCTION approved_lines_digest(tenant text, count_name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT encode(sha256(convert_to(coalesce(jsonb_agg(jsonb_build_array(item_id, shelf, item, expected, pack_size,
    official, reason, recorded_by) ORDER BY item_id)::text, '[]'), 'UTF8')), 'hex')
  FROM approved_report_line WHERE tenant_id = tenant AND count_id = count_name
$$;

-- Copies one approved count of one tenant from that tenant's rows only.
CREATE OR REPLACE FUNCTION snapshot_approved_report(tenant text, count_name text, actor text, operation text,
  at timestamptz) RETURNS void LANGUAGE plpgsql AS $$
DECLARE lines integer;
BEGIN
  INSERT INTO approved_report (tenant_id, count_id, name, revision, approved_by, approve_operation, approved_at, line_count, lines_digest)
  SELECT c.tenant_id, c.count_id, coalesce(c.name, c.count_id), c.revision, actor, operation, at, 0, repeat('0', 64)
  FROM shared_count c WHERE c.tenant_id = tenant AND c.count_id = count_name AND c.status = 'approved';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an approved count has a report snapshot' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO approved_report_line (tenant_id, count_id, item_id, shelf, item, expected, pack_size, official, reason, recorded_by)
  SELECT r.tenant_id, r.count_id, i.id, i.shelf, i.item, i.expected_quantity, i.frozen_pack_size, r.quantity,
    e.observation->>'reason', e.actor
  FROM shared_row r JOIN stocktake_item i ON i.id = r.item_id LEFT JOIN record_event e ON e.id = r.official_event
  WHERE r.tenant_id = tenant AND r.count_id = count_name;
  GET DIAGNOSTICS lines = ROW_COUNT;
  PERFORM set_config('spectov.snapshot_seal', tenant || '/' || count_name, true);
  UPDATE approved_report SET line_count = lines, lines_digest = approved_lines_digest(tenant, count_name)
  WHERE tenant_id = tenant AND count_id = count_name;
  PERFORM set_config('spectov.snapshot_seal', '', true);
END $$;

-- Write-once. A header is created only for an approved count; lines are added only in the transaction
-- that created their header; the header is sealed once with its digest. Nothing is updated or deleted later.
CREATE OR REPLACE FUNCTION guard_approved_report() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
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
END $$;
CREATE OR REPLACE TRIGGER approved_report_guard BEFORE INSERT OR UPDATE OR DELETE ON approved_report
  FOR EACH ROW EXECUTE FUNCTION guard_approved_report();

CREATE OR REPLACE FUNCTION guard_approved_report_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM approved_report h WHERE h.tenant_id = NEW.tenant_id
       AND h.count_id = NEW.count_id AND h.lines_digest = repeat('0', 64) AND h.xmin::text = pg_current_xact_id()::xid::text) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'An approved report snapshot is immutable' USING ERRCODE = 'check_violation';
END $$;
CREATE OR REPLACE TRIGGER approved_report_line_guard BEFORE INSERT OR UPDATE OR DELETE ON approved_report_line
  FOR EACH ROW EXECUTE FUNCTION guard_approved_report_line();

CREATE OR REPLACE FUNCTION refuse_report_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'An approved report snapshot is immutable' USING ERRCODE = 'check_violation';
END $$;
CREATE OR REPLACE TRIGGER approved_report_truncate BEFORE TRUNCATE ON approved_report
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_report_truncate();
CREATE OR REPLACE TRIGGER approved_report_line_truncate BEFORE TRUNCATE ON approved_report_line
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_report_truncate();

-- The approval audit row is written after the status change, in the same transaction (H4 Approve), so
-- the snapshot carries the approver and operation of that audit row and commits or rolls back with it.
CREATE OR REPLACE FUNCTION snapshot_on_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM snapshot_approved_report(NEW.tenant_id, NEW.count_id, NEW.actor, NEW.operation_id, NEW.at);
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER count_transition_snapshot AFTER INSERT ON count_transition
  FOR EACH ROW WHEN (NEW.to_status = 'approved') EXECUTE FUNCTION snapshot_on_approval();

-- Backfill: every count approved before this migration, from its own tenant's rows (frozen since approval
-- by the H4 guards). Idempotent: a count that already has a snapshot is skipped.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT s.tenant_id, s.count_id, t.actor, t.operation_id, coalesce(t.at, clock_timestamp()) AS at
    FROM shared_count s LEFT JOIN count_transition t ON t.tenant_id = s.tenant_id AND t.count_id = s.count_id AND t.to_status = 'approved'
    WHERE s.status = 'approved' AND NOT EXISTS (SELECT 1 FROM approved_report r WHERE r.tenant_id = s.tenant_id AND r.count_id = s.count_id)
  LOOP
    PERFORM snapshot_approved_report(c.tenant_id, c.count_id, c.actor, c.operation_id, c.at);
  END LOOP;
END $$;
COMMIT;
