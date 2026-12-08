-- Preserve existing physical keys and support old catalog readers during rollout.
ALTER TABLE catalog_item ADD COLUMN local_code text
  CHECK (local_code IS NULL OR (tenant_id IS NOT NULL AND local_code ~ '^[a-z0-9][a-z0-9-]{0,63}$'));
CREATE UNIQUE INDEX catalog_item_tenant_code ON catalog_item (tenant_id,(coalesce(local_code,id)));
DROP INDEX production_invite_open_email;
CREATE INDEX production_invite_pending_email ON production_invite (email)
  WHERE claimed_at IS NULL AND withdrawn_at IS NULL;
-- Older application instances claim by email alone. Reject ambiguous bulk claims.
CREATE FUNCTION single_invite_claim() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT count(*) FROM new_rows n JOIN old_rows o USING (tenant_id,email)
      WHERE n.claimed_at IS NOT NULL AND o.claimed_at IS NULL) > 1 THEN
    RAISE EXCEPTION 'Ambiguous invitation claim';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER single_invite_claim AFTER UPDATE ON production_invite
  REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows
  FOR EACH STATEMENT EXECUTE FUNCTION single_invite_claim();
