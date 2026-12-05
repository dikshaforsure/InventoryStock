-- One editor at a time (pilot, 2026-12-06). For each user and screen, the browser tab that may edit it now.
-- The first tab to open the screen holds it while it stays open (it renews the hold every few seconds);
-- every other tab and device opens it view-only until the holder closes or goes quiet, or the user takes it over.
CREATE TABLE production_editor (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  key text NOT NULL CHECK (length(key) BETWEEN 1 AND 200),
  holder uuid NOT NULL,
  device text NOT NULL CHECK (length(device) BETWEEN 1 AND 80),
  renewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, key)
);
