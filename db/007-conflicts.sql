BEGIN;
-- H3-02 versioned conflicts. Additive and data preserving: no existing row or
-- observation is rewritten except for the official_event backfill below.
ALTER TABLE shared_row ADD COLUMN IF NOT EXISTS official_event bigint REFERENCES record_event(id);
CREATE TABLE IF NOT EXISTS count_conflict (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL,
  item_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  selected_event bigint REFERENCES record_event(id),
  resolved_by text,
  resolved_at timestamptz,
  FOREIGN KEY (tenant_id,item_id) REFERENCES shared_row
);
CREATE UNIQUE INDEX IF NOT EXISTS open_count_conflict ON count_conflict(tenant_id,item_id)
 WHERE resolved_at IS NULL;
CREATE TABLE IF NOT EXISTS conflict_observation (
  conflict_id uuid NOT NULL REFERENCES count_conflict(id),
  event_id bigint NOT NULL REFERENCES record_event(id),
  PRIMARY KEY (conflict_id,event_id)
);
CREATE TABLE IF NOT EXISTS conflict_resolver (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  actor text NOT NULL,
  delegated_by text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id,count_id,actor),
  FOREIGN KEY (tenant_id,count_id) REFERENCES shared_count
);

-- Read-only ownership preflight. Each tenant-owned H3-01 observation must belong to
-- exactly one shared row in its own tenant, and the official quantity of a row with
-- observations must equal its latest observation. Anything else is ambiguous, so
-- the migration stops without guessing or reassigning data.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM record_event e WHERE e.tenant_id IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM shared_row r WHERE r.tenant_id=e.tenant_id AND r.item_id=e.item_id)) THEN
    RAISE EXCEPTION 'H3-02 preflight: an observation has no owning shared row';
  END IF;
  IF EXISTS (SELECT 1 FROM shared_row r JOIN LATERAL (
        SELECT e.observation FROM record_event e
        WHERE e.tenant_id=r.tenant_id AND e.item_id=r.item_id ORDER BY e.id DESC LIMIT 1) latest ON true
      WHERE r.official_event IS NULL AND
        r.quantity IS DISTINCT FROM (latest.observation->>'quantity')::integer) THEN
    RAISE EXCEPTION 'H3-02 preflight: official quantity does not match its latest observation';
  END IF;
END $$;

-- Bind each existing official quantity to the observation that produced it.
UPDATE shared_row r SET official_event=latest.id
 FROM (SELECT DISTINCT ON (tenant_id,item_id) tenant_id,item_id,id FROM record_event
       WHERE tenant_id IS NOT NULL ORDER BY tenant_id,item_id,id DESC) latest
 WHERE r.official_event IS NULL AND latest.tenant_id=r.tenant_id AND latest.item_id=r.item_id;
COMMIT;
