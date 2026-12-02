ALTER TABLE stocktake_item ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS count_assignment (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  item_id text NOT NULL REFERENCES stocktake_item(id),
  PRIMARY KEY (tenant_id, user_id, item_id)
);

CREATE TABLE IF NOT EXISTS item_acknowledgment (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  item_id text NOT NULL,
  item_revision integer NOT NULL,
  receipt uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (tenant_id, user_id, item_id, item_revision),
  FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS private_checkpoint (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  source uuid NOT NULL,
  generation integer NOT NULL CHECK (generation > 0),
  item_id text NOT NULL,
  state jsonb NOT NULL,
  PRIMARY KEY (tenant_id, user_id, source),
  FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment ON DELETE CASCADE
);
