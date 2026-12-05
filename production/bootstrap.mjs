import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { database, httpsUrl, transaction } from './config.mjs';
import { createInvite } from './invites.mjs';

const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
const text = (value, max) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= max && !/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(value);
const integer = (value, min) => Number.isInteger(value) && value >= min && value <= 2147483647;
const catalogFields = ['id', 'name', 'shelf', 'packSize', 'onHand'];

async function catalog(db, tenant, filename) {
  let items;
  try {
    items = JSON.parse(await readFile(filename, 'utf8'));
  } catch {
    throw new Error('Catalog input must be readable JSON');
  }
  if (!Array.isArray(items) || !items.length) throw new Error('Expected a nonempty catalog array');
  const ids = new Set();
  for (const [index, item] of items.entries()) {
    if (!item || Object.keys(item).length !== catalogFields.length || !catalogFields.every(key => Object.hasOwn(item, key)) ||
        typeof item.id !== 'string' || !slug.test(item.id) || ids.has(item.id) ||
        !text(item.name, 120) || !text(item.shelf, 120) || !integer(item.packSize, 1) || !integer(item.onHand, 0)) {
      throw new Error(`Invalid or duplicate catalog row ${index + 1}`);
    }
    ids.add(item.id);
  }
  // Acquire conflicting catalog row locks in a consistent order across imports.
  items.sort((a, b) => a.id.localeCompare(b.id));
  for (const { id, name, shelf, packSize, onHand } of items) {
    const result = await db.query(`INSERT INTO catalog_item (id, tenant_id, name, shelf, pack_size, on_hand)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE
      SET name=EXCLUDED.name, shelf=EXCLUDED.shelf, pack_size=EXCLUDED.pack_size, on_hand=EXCLUDED.on_hand
      WHERE catalog_item.tenant_id=EXCLUDED.tenant_id`, [id, tenant, name.trim(), shelf.trim(), packSize, onHand]);
    if (result.rowCount !== 1) throw new Error('Catalog identifier is already owned outside this tenant');
  }
}

async function account(db, tenant, user, issuer, subject) {
  httpsUrl(issuer, 'issuer');
  if (!text(issuer, 2048) || issuer !== issuer.trim() || !/^[\x21-\x7e]{1,255}$/.test(subject)) {
    throw new Error('Invalid OIDC issuer or subject');
  }
  const result = await db.query(`INSERT INTO production_account (tenant_id,user_id,issuer,subject)
    VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id,user_id) DO NOTHING`, [tenant, user, issuer, subject]);
  if (result.rowCount === 0) {
    const existing = await db.query(`SELECT 1 FROM production_account
      WHERE tenant_id=$1 AND user_id=$2 AND issuer=$3 AND subject=$4 AND enabled`, [tenant, user, issuer, subject]);
    if (!existing.rowCount) throw new Error('Account already exists with a different or disabled identity');
  }
}

async function provisionRole(db, tenant, user, role, target, delegator) {
  const enabled = await db.query(`SELECT user_id FROM production_account WHERE tenant_id=$1 AND enabled
    AND user_id=ANY($2) ORDER BY user_id FOR SHARE`, [tenant, delegator ? [user, delegator] : [user]]);
  if (!enabled.rows.some(row => row.user_id === user)) throw new Error('Enabled account required');
  if (role === 'coordinator') {
    await db.query('INSERT INTO count_coordinator (tenant_id,actor) VALUES ($1,$2) ON CONFLICT DO NOTHING', [tenant, user]);
    return;
  }
  if (role === 'counter') {
    const row = await db.query(`SELECT c.count_id FROM shared_count c JOIN shared_row r USING (tenant_id,count_id)
      WHERE c.tenant_id=$1 AND r.item_id=$2 AND c.is_open AND c.status IN ('open','returned') FOR UPDATE OF c`, [tenant, target]);
    if (!row.rowCount) throw new Error('Counter requires a line in an open count in this tenant');
    const result = await db.query(`INSERT INTO count_assignment (tenant_id,user_id,item_id)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [tenant, user, target]);
    if (result.rowCount) await db.query(`INSERT INTO receipt_reader (tenant_id,actor,item_id)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [tenant, user, target]);
    return;
  }
  const count = await db.query(`SELECT 1 FROM shared_count WHERE tenant_id=$1 AND count_id=$2
    AND status<>'approved' FOR UPDATE`, [tenant, target]);
  const coordinator = await db.query(`SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled FOR SHARE`,
    [tenant, delegator]);
  if (!count.rowCount || !coordinator.rowCount || !enabled.rows.some(row => row.user_id === delegator)) {
    throw new Error('Delegation requires an eligible count and an enabled coordinator in this tenant');
  }
  const table = role === 'reviewer' ? 'count_reviewer' : 'conflict_resolver';
  await db.query(`INSERT INTO ${table} (tenant_id,count_id,actor,delegated_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT DO NOTHING`, [tenant, target, user, delegator]);
}

// Disabling refuses future sign-ins and ends every session that began up to now (H5-01 watermark).
async function disable(db, tenant, user) {
  const result = await db.query('UPDATE production_account SET enabled=false WHERE tenant_id=$1 AND user_id=$2', [tenant, user]);
  if (!result.rowCount) throw new Error('No such account in this tenant');
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [JSON.stringify(['session-user', tenant, user])]);
  const now = Date.now();
  await db.query(`INSERT INTO session_revocation (tenant_id, user_id, revoked_through) VALUES ($1,$2,$3)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET revoked_through=GREATEST(session_revocation.revoked_through, EXCLUDED.revoked_through)`,
    [tenant, user, now]);
  await db.query(`UPDATE auth_session SET ended_at=$3, end_reason='revoked', ended_by='production-admin'
    WHERE tenant_id=$1 AND user_id=$2 AND ended_at IS NULL AND authenticated_at <= $3`, [tenant, user, now]);
}

// A one-time code, valid for 15 minutes, that qualifies the device redeeming it for offline work.
// Re-issuing a code for a label replaces that device: the earlier one becomes online-only.
async function device(db, tenant, label) {
  const code = randomBytes(18).toString('base64url');
  const hash = createHash('sha256').update(code).digest('hex');
  await db.query(`INSERT INTO production_device (tenant_id,label,code_hash,code_expires_at)
    VALUES ($1,$2,$3,now() + interval '15 minutes') ON CONFLICT (tenant_id,label) DO UPDATE
    SET code_hash=EXCLUDED.code_hash, code_expires_at=EXCLUDED.code_expires_at, device_hash=NULL, enrolled_at=NULL, revoked_at=NULL`,
    [tenant, label, hash]);
  return `Within 15 minutes, sign in on the device and open /device/enroll?code=${code}`;
}

async function deviceRevoke(db, tenant, label) {
  const result = await db.query(`UPDATE production_device SET revoked_at=now() WHERE tenant_id=$1 AND label=$2
    AND revoked_at IS NULL`, [tenant, label]);
  if (!result.rowCount) throw new Error('No such active device in this tenant');
}

const [command, tenant, ...args] = process.argv.slice(2);
const [user, role, target, delegator] = args;
const roleArgs = { coordinator: 2, counter: 3, reviewer: 4, resolver: 4 };
const valid = slug.test(tenant ?? '') && (
  (command === 'tenant' && args.length === 0) ||
  (command === 'catalog' && args.length === 1 && user.length > 0) ||
  (command === 'user' && args.length === 3 && slug.test(user)) ||
  (command === 'disable' && args.length === 1 && slug.test(user)) ||
  (command === 'invite' && [2, 3].includes(args.length) && (args[2] === undefined || args[2] === 'coordinator')) ||
  (['device', 'device-revoke'].includes(command) && args.length === 1 && slug.test(user)) ||
  (command === 'role' && Object.hasOwn(roleArgs, role) && args.length === roleArgs[role] && slug.test(user) &&
    (target === undefined || text(target, 160)) && (delegator === undefined || slug.test(delegator))));

if (!valid) throw new Error('See production/README.md for tenant, user, role and catalog commands');

const pool = await database();
try {
  const message = await transaction(pool, async db => {
    if (command === 'tenant') {
      await db.query('INSERT INTO production_tenant VALUES ($1) ON CONFLICT DO NOTHING', [tenant]);
      return;
    }
    const result = await db.query('SELECT 1 FROM production_tenant WHERE id=$1 FOR SHARE', [tenant]);
    if (!result.rowCount) throw new Error('Provision the tenant first');
    if (command === 'catalog') return catalog(db, tenant, user);
    if (command === 'user') return account(db, tenant, ...args);
    if (command === 'disable') return disable(db, tenant, user);
    if (command === 'device') return device(db, tenant, user);
    if (command === 'invite') return createInvite(db, { tenantId: tenant, email: args[0], userId: args[1],
      coordinator: args[2] === 'coordinator', invitedBy: 'production-admin' });
    if (command === 'device-revoke') return deviceRevoke(db, tenant, user);
    return provisionRole(db, tenant, ...args);
  });
  console.log(typeof message === 'string' ? message : `${command} operation complete`);
} catch (error) {
  console.error(error.code ? `${command} failed (${error.code})` : error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
