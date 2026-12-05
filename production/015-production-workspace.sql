-- Cross-device resume (pilot, 2026-12-05). A user's unfinished screen state, synced on request from one
-- device so another device can resume it. One entry per user and screen key; version counts syncs.
CREATE TABLE production_workspace (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 300),
  route text NOT NULL CHECK (route ~ '^/[^/]' OR route = '/'),
  state jsonb NOT NULL CHECK (pg_column_size(state) < 32768),
  device text NOT NULL CHECK (length(device) BETWEEN 1 AND 80),
  version integer NOT NULL CHECK (version > 0),
  synced_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, key)
);
