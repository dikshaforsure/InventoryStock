BEGIN;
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
COMMIT;
