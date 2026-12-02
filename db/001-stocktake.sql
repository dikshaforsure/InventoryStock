CREATE TABLE IF NOT EXISTS stocktake_item (
  id text PRIMARY KEY,
  stocktake text NOT NULL,
  shelf text NOT NULL,
  item text NOT NULL,
  expected_quantity integer NOT NULL CHECK (expected_quantity >= 0),
  frozen_pack_size integer NOT NULL CHECK (frozen_pack_size > 0),
  official_quantity integer CHECK (official_quantity >= 0)
);
