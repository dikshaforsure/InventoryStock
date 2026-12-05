BEGIN;
CREATE TABLE IF NOT EXISTS command_authority (
  singleton boolean PRIMARY KEY CHECK (singleton),
  secret uuid NOT NULL DEFAULT gen_random_uuid()
);
INSERT INTO command_authority(singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS shared_count (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  cursor integer NOT NULL DEFAULT 0,
  is_open boolean NOT NULL DEFAULT true,
  invalidated_at timestamptz,
  PRIMARY KEY (tenant_id,count_id)
);
CREATE TABLE IF NOT EXISTS shared_row (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  item_id text NOT NULL REFERENCES stocktake_item(id),
  version_offset integer NOT NULL DEFAULT 0,
  quantity integer CHECK (quantity >= 0),
  PRIMARY KEY (tenant_id,item_id),
  FOREIGN KEY (tenant_id,count_id) REFERENCES shared_count
);
CREATE TABLE IF NOT EXISTS command_outcome (
  tenant_id text NOT NULL,
  actor text NOT NULL,
  operation_id text NOT NULL,
  item_id text NOT NULL,
  fingerprint text NOT NULL,
  outcome jsonb NOT NULL,
  available_until timestamptz NOT NULL,
  PRIMARY KEY (tenant_id,actor,operation_id),
  FOREIGN KEY (tenant_id,item_id) REFERENCES shared_row
);
CREATE TABLE IF NOT EXISTS count_change (
  tenant_id text NOT NULL,
  count_id text NOT NULL,
  cursor integer NOT NULL,
  item_id text NOT NULL,
  state jsonb NOT NULL,
  PRIMARY KEY (tenant_id,count_id,cursor),
  FOREIGN KEY (tenant_id,item_id) REFERENCES shared_row
);
ALTER TABLE record_event ADD COLUMN IF NOT EXISTS tenant_id text,
  ADD COLUMN IF NOT EXISTS actor text, ADD COLUMN IF NOT EXISTS operation_id text,
  ADD COLUMN IF NOT EXISTS observation jsonb, ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS record_event_operation ON record_event(tenant_id,actor,operation_id);
CREATE TABLE IF NOT EXISTS receipt_reader (
 tenant_id text NOT NULL, actor text NOT NULL, item_id text NOT NULL,
 enabled boolean NOT NULL DEFAULT true,
 PRIMARY KEY (tenant_id,actor,item_id),
 FOREIGN KEY (tenant_id,actor,item_id) REFERENCES count_assignment
);
CREATE OR REPLACE FUNCTION fence_closed_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_open AND NOT NEW.is_open THEN NEW.invalidated_at=clock_timestamp(); END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER shared_count_closure BEFORE UPDATE OF is_open ON shared_count
 FOR EACH ROW EXECUTE FUNCTION fence_closed_count();
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM stocktake_item i WHERE
    (i.official_quantity IS NOT NULL OR EXISTS (SELECT FROM record_event e WHERE e.item_id=i.id AND e.tenant_id IS NULL))
    AND (SELECT count(DISTINCT a.tenant_id) FROM count_assignment a WHERE a.item_id=i.id) <> 1)
  THEN RAISE EXCEPTION 'Existing official observation requires explicit tenant ownership'; END IF;
END $$;
INSERT INTO shared_count(tenant_id,count_id)
 SELECT DISTINCT a.tenant_id,i.stocktake FROM count_assignment a JOIN stocktake_item i ON i.id=a.item_id
 ON CONFLICT DO NOTHING;
INSERT INTO shared_row(tenant_id,count_id,item_id,quantity)
 SELECT DISTINCT a.tenant_id,i.stocktake,i.id,i.official_quantity FROM count_assignment a JOIN stocktake_item i ON i.id=a.item_id
 ON CONFLICT DO NOTHING;
CREATE OR REPLACE VIEW scoped_stocktake_item AS
 SELECT r.tenant_id,i.id,i.stocktake,i.shelf,i.item,i.expected_quantity,i.frozen_pack_size,
 r.quantity AS official_quantity,i.revision+r.version_offset AS revision,(c.is_open AND i.stocktake_open) AS stocktake_open
 FROM shared_row r JOIN stocktake_item i ON i.id=r.item_id JOIN shared_count c USING(tenant_id,count_id);
COMMIT;
