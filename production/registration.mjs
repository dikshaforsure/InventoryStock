import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { upsertCatalog } from './catalog.mjs';
import { transaction } from './config.mjs';
import { normalEmail } from './invites.mjs';

export const registrationEnabled = () => process.env.COORDINATOR_REGISTRATION === 'true';
export const DEFAULT_INVENTORY_NAME = 'My Inventory';
export function normalizeInventoryName(value) {
  if (typeof value !== 'string') return DEFAULT_INVENTORY_NAME;
  const name = value.trim();
  if (!name) return DEFAULT_INVENTORY_NAME;
  return name.length <= 80 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

// All membership decisions for a subject use the same lock, including completion
// of an invitation choice after the browser returns.
export function resolveMembership(pool, identity, catalog, choice, inventoryName) {
  return transaction(pool, async db => {
    const { issuer, subject } = identity;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify(['membership', issuer, subject])]);
    const { rows: [bound] } = await db.query(`SELECT tenant_id AS "tenantId",user_id AS "userId",enabled
      FROM production_account WHERE issuer=$1 AND subject=$2 FOR SHARE`, [issuer, subject]);
    if (bound) return bound.enabled ? { tenantId: bound.tenantId, userId: bound.userId } : null;
    const email = normalEmail(identity.email);
    if (!email) return null;
    let tenantId, userId, role;
    if (catalog !== undefined) {
      if (!registrationEnabled() || !['empty','sample'].includes(catalog)) return null;
      tenantId = randomUUID();
      userId = 'coordinator';
      role = 'coordinator';
      const tenantName = normalizeInventoryName(inventoryName) ?? DEFAULT_INVENTORY_NAME;
      await db.query('INSERT INTO production_tenant(id, display_name) VALUES ($1,$2)', [tenantId, tenantName]);
      if (catalog === 'sample') await upsertCatalog(db, tenantId,
        JSON.parse(await readFile(new URL('./demo-catalog.json', import.meta.url), 'utf8')));
    } else {
      const { rows } = await db.query(`SELECT tenant_id AS "tenantId",user_id AS "userId",role,invited_at::text AS stamp
        FROM production_invite WHERE email=$1 AND claimed_at IS NULL AND withdrawn_at IS NULL
        ORDER BY tenant_id FOR UPDATE`, [email]);
      if (!choice && rows.length > 1) return { choices: rows, identity };
      const invite = choice ? rows.find(row => row.tenantId === choice.tenantId && row.stamp === choice.stamp &&
        row.role === choice.role && row.userId === choice.userId) : rows[0];
      if (!invite) return null;
      ({ tenantId, userId, role } = invite);
      await db.query('UPDATE production_invite SET claimed_at=now() WHERE tenant_id=$1 AND email=$2', [tenantId,email]);
    }
    await db.query(`INSERT INTO production_account(tenant_id,user_id,issuer,subject,role)
      VALUES ($1,$2,$3,$4,$5)`, [tenantId,userId,issuer,subject,role]);
    if (role === 'coordinator') await db.query('INSERT INTO count_coordinator(tenant_id,actor) VALUES ($1,$2)', [tenantId,userId]);
    return { tenantId, userId };
  });
}
