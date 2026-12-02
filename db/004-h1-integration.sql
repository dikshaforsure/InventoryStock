CREATE TABLE IF NOT EXISTS catalog_item (
  id text PRIMARY KEY,
  pack_size integer NOT NULL CHECK (pack_size > 0)
);

ALTER TABLE stocktake_item ADD COLUMN IF NOT EXISTS catalog_item_id text REFERENCES catalog_item(id);

CREATE TABLE IF NOT EXISTS record_event (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id text NOT NULL REFERENCES stocktake_item(id)
);

-- Keep assignment changes from implicitly making a deferred deletion decision.
ALTER TABLE item_acknowledgment
  DROP CONSTRAINT IF EXISTS item_acknowledgment_tenant_id_user_id_item_id_fkey,
  ADD FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment;

ALTER TABLE private_checkpoint
  DROP CONSTRAINT IF EXISTS private_checkpoint_tenant_id_user_id_item_id_fkey,
  ADD FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment;

ALTER TABLE checkpoint_generation
  DROP CONSTRAINT IF EXISTS checkpoint_generation_tenant_id_user_id_item_id_fkey,
  ADD FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment;
