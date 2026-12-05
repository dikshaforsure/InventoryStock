-- Account roles (owner decision, December 5, 2026, third). The Coordinator picks a role at invite and may change
-- it later. The role decides the interface and who appears in each picker; per-count assignment and delegation
-- still decide which counts a person works on, and every server authorization check is unchanged. The
-- Coordinator role is kept in step with count_coordinator, which remains the authority for Coordinator actions.
ALTER TABLE production_account ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'counter'
  CHECK (role IN ('counter', 'reviewer', 'resolver', 'coordinator'));
ALTER TABLE production_invite ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'counter'
  CHECK (role IN ('counter', 'reviewer', 'resolver', 'coordinator'));
UPDATE production_invite SET role = 'coordinator' WHERE coordinator;

-- Existing accounts: Coordinators first, then people whose only work so far is reviewing or resolving.
UPDATE production_account a SET role = 'coordinator' WHERE EXISTS (SELECT 1 FROM count_coordinator c
  WHERE c.tenant_id = a.tenant_id AND c.actor = a.user_id AND c.enabled);
UPDATE production_account a SET role = 'reviewer' WHERE a.role = 'counter'
  AND EXISTS (SELECT 1 FROM count_reviewer d WHERE d.tenant_id = a.tenant_id AND d.actor = a.user_id AND d.enabled)
  AND NOT EXISTS (SELECT 1 FROM count_assignment s WHERE s.tenant_id = a.tenant_id AND s.user_id = a.user_id AND s.assignment_active);
UPDATE production_account a SET role = 'resolver' WHERE a.role = 'counter'
  AND EXISTS (SELECT 1 FROM conflict_resolver d WHERE d.tenant_id = a.tenant_id AND d.actor = a.user_id AND d.enabled)
  AND NOT EXISTS (SELECT 1 FROM count_assignment s WHERE s.tenant_id = a.tenant_id AND s.user_id = a.user_id AND s.assignment_active);
