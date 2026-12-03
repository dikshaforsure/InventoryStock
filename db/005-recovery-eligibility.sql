ALTER TABLE stocktake_item ADD COLUMN IF NOT EXISTS stocktake_open boolean NOT NULL DEFAULT true;
ALTER TABLE count_assignment ADD COLUMN IF NOT EXISTS can_count boolean NOT NULL DEFAULT true;
ALTER TABLE count_assignment ADD COLUMN IF NOT EXISTS assignment_active boolean NOT NULL DEFAULT true;
