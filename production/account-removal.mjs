const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
const roles = new Set(['counter', 'reviewer', 'resolver', 'coordinator']);
const subjectPattern = /^[!-~]{1,255}$/;

export async function lockCoordinatorAdministration(db, tenantId) {
  if (!slug.test(tenantId ?? '')) throw new Error('Invalid tenant');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`production-coordinator-admin:${tenantId}`]);
}

export async function lockProductionIdentity(db, identity, { shared = false } = {}) {
  const { issuer, subject } = identity ?? {};
  if (typeof issuer !== 'string' || !issuer.startsWith('https://') ||
      typeof subject !== 'string' || !subjectPattern.test(subject)) {
    throw new Error('Invalid verified account identity');
  }
  const lock = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await db.query(`SELECT ${lock}(hashtextextended($1, 0))`,
    [JSON.stringify(['production-account-identity', issuer, subject])]);
}

export async function productionAccountStatus(pool, principal) {
  const { rows } = await pool.query(`SELECT enabled FROM public.production_account
    WHERE tenant_id=$1 AND user_id=$2`, [principal.tenantId, principal.userId]);
  if (!rows.length) return 'unknown';
  return rows[0].enabled === false ? 'disabled' : 'enabled';
}

export async function findProductionAccount(pool, identity) {
  const db = await pool.connect();
  let inTransaction = false;
  try {
    await db.query('BEGIN');
    inTransaction = true;
    await lockProductionIdentity(db, identity, { shared: true });
    const { rows } = await db.query(`SELECT tenant_id AS "tenantId", user_id AS "userId", enabled
      FROM public.production_account WHERE issuer=$1 AND subject=$2`,
    [identity.issuer, identity.subject]);
    if (rows.length > 1) throw new Error('A verified identity has multiple account mappings');
    await db.query('COMMIT');
    inTransaction = false;
    return rows[0] ?? null;
  } catch (error) {
    if (inTransaction) await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

// Disable under the same verified-identity lock used by OIDC lookup. This prevents a login
// callback from reading an enabled mapping while the Coordinator is disabling that account.
export async function disableProductionAccount(db, tenantId, userId, endedBy = 'production-admin') {
  const { rows: [account] } = await db.query(`SELECT issuer, subject FROM production_account
    WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE`, [tenantId, userId]);
  if (!account) throw new Error('No such account in this tenant');
  await lockProductionIdentity(db, account);
  const result = await db.query('UPDATE production_account SET enabled=false WHERE tenant_id=$1 AND user_id=$2', [tenantId, userId]);
  if (!result.rowCount) throw new Error('No such account in this tenant');
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [JSON.stringify(['session-user', tenantId, userId])]);
  const now = Date.now();
  await db.query(`INSERT INTO session_revocation (tenant_id, user_id, revoked_through) VALUES ($1,$2,$3)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET revoked_through=GREATEST(session_revocation.revoked_through, EXCLUDED.revoked_through)`,
  [tenantId, userId, now]);
  await db.query(`UPDATE auth_session SET ended_at=$3, end_reason='revoked', ended_by=$4
    WHERE tenant_id=$1 AND user_id=$2 AND ended_at IS NULL AND authenticated_at <= $3`, [tenantId, userId, now, endedBy]);
}

// Called inside coordinatorWrite(), which holds the tenant administration lock and checks
// the caller's Coordinator grant and live session. Historical and private data are retained.
export async function removeAccount(db, { tenantId, userId, removedBy }) {
  if (!slug.test(tenantId ?? '') || !slug.test(userId ?? '') || !slug.test(removedBy ?? '')) {
    throw new Error('Invalid account removal request');
  }
  if (userId === removedBy) throw new Error('You cannot remove your own account');

  const { rows: [account] } = await db.query(`SELECT a.issuer, a.subject, a.role, a.enabled,
      EXISTS (SELECT 1 FROM count_coordinator c
        WHERE c.tenant_id=a.tenant_id AND c.actor=a.user_id AND c.enabled) AS coordinator
    FROM production_account a
    WHERE a.tenant_id=$1 AND a.user_id=$2
    FOR UPDATE OF a`, [tenantId, userId]);
  if (!account) throw new Error('No such account in this tenant');
  if (!roles.has(account.role)) throw new Error('This account has an unsupported role and cannot be removed safely');

  const isCoordinator = account.role === 'coordinator' || account.coordinator === true;
  if (isCoordinator && account.enabled) {
    const { rows: remaining } = await db.query(`SELECT a.user_id
      FROM production_account a
      JOIN count_coordinator c ON c.tenant_id=a.tenant_id AND c.actor=a.user_id
      WHERE a.tenant_id=$1 AND a.enabled AND c.enabled AND a.user_id<>$2
      ORDER BY a.user_id
      FOR SHARE OF a, c`, [tenantId, userId]);
    if (!remaining.length) throw new Error('The last enabled Coordinator cannot be removed');
  }

  await lockProductionIdentity(db, { issuer: account.issuer, subject: account.subject });
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
    [JSON.stringify(['session-user', tenantId, userId])]);
  const now = Date.now();
  await db.query(`INSERT INTO session_revocation (tenant_id, user_id, revoked_through)
    VALUES ($1, $2, $3)
    ON CONFLICT (tenant_id, user_id) DO UPDATE
      SET revoked_through=GREATEST(session_revocation.revoked_through, EXCLUDED.revoked_through)`,
  [tenantId, userId, now]);
  const sessions = await db.query(`UPDATE auth_session SET ended_at=$3, end_reason='revoked', ended_by=$4
    WHERE tenant_id=$1 AND user_id=$2 AND ended_at IS NULL AND authenticated_at <= $3`,
  [tenantId, userId, now, removedBy]);

  await db.query(`INSERT INTO production_account_retirement (tenant_id, user_id, role, removed_by)
    VALUES ($1, $2, $3, $4)`, [tenantId, userId, account.role, removedBy]);
  const invitations = await db.query(`UPDATE production_invite
    SET email='removed+' || gen_random_uuid()::text || '@deleted.invalid'
    WHERE tenant_id=$1 AND user_id=$2
    RETURNING email`, [tenantId, userId]);
  const removed = await db.query(`DELETE FROM production_account
    WHERE tenant_id=$1 AND user_id=$2
    RETURNING user_id`, [tenantId, userId]);
  if (removed.rowCount !== 1) throw new Error('The account changed while it was being removed');

  return {
    userId,
    role: account.role,
    sessionsEnded: sessions.rowCount,
    invitationsAnonymized: invitations.rowCount,
  };
}
