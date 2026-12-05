-- Devices qualified for protected offline work (pilot decision 2026-12-05). Any other signed-in browser
-- is online-only. A Coordinator-run admin command creates a one-time enrollment code; the device redeems
-- it while signed in to the same tenant. Only hashes are stored.
CREATE TABLE production_device (
  tenant_id text NOT NULL REFERENCES production_tenant(id),
  label text NOT NULL CHECK (label ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  code_expires_at timestamptz NOT NULL,
  device_hash text UNIQUE CHECK (device_hash ~ '^[0-9a-f]{64}$'),
  enrolled_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (tenant_id, label),
  CHECK ((device_hash IS NULL) = (enrolled_at IS NULL))
);
