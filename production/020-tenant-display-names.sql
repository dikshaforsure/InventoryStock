-- Tenant-owned human-readable inventory names. Existing rows remain NULL and display their tenant ID.
ALTER TABLE production_tenant ADD COLUMN display_name text;
