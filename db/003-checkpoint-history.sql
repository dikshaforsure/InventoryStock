CREATE TABLE IF NOT EXISTS checkpoint_generation (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  source uuid NOT NULL,
  generation integer NOT NULL CHECK (generation > 0),
  item_id text NOT NULL,
  state jsonb NOT NULL,
  PRIMARY KEY (tenant_id, user_id, source, generation),
  FOREIGN KEY (tenant_id, user_id, item_id) REFERENCES count_assignment ON DELETE CASCADE
);

UPDATE private_checkpoint
SET state = state || '{"parent":null}'::jsonb
WHERE NOT state ? 'parent';

INSERT INTO checkpoint_generation (tenant_id, user_id, source, generation, item_id, state)
SELECT tenant_id, user_id, source, generation, item_id, state FROM private_checkpoint
ON CONFLICT DO NOTHING;
