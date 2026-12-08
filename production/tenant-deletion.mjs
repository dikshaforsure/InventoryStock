import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { sessionKey } from '../dist/server/sessions.js';
import { coordinatorOf, coordinatorWrite, escape } from './invites.mjs';
import { lockCoordinatorAdministration, lockProductionIdentity } from './account-removal.mjs';

const challengeLifetimeMs = 5 * 60 * 1000;
const maximumNameAttempts = 5;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
const digest = value => createHash('sha256').update(value, 'utf8').digest('hex');

function equalDigest(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' ||
      !/^[0-9a-f]{64}$/.test(left) || !/^[0-9a-f]{64}$/.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

export function hasFreshAuthentication(principal, now = Date.now()) {
  const at = principal?.reauthenticatedAt;
  return Number.isSafeInteger(at) && Number.isSafeInteger(now) &&
    at <= now + 30_000 && now - at <= challengeLifetimeMs;
}

function displayName(tenant) {
  return tenant?.display_name?.length ? tenant.display_name : tenant?.id;
}

function validatePrincipal(principal) {
  if (!slug.test(principal?.tenantId ?? '') || !slug.test(principal?.userId ?? '') ||
      !Number.isSafeInteger(principal?.authenticatedAt)) {
    throw new Error('A valid signed-in Coordinator session is required.');
  }
}

export async function createTenantDeletionChallenge(pool, principal) {
  validatePrincipal(principal);
  if (!hasFreshAuthentication(principal)) {
    throw new Error('Reauthenticate with Google before deleting this inventory.');
  }
  const token = randomBytes(32).toString('base64url');
  const name = await coordinatorWrite(pool, principal, async db => {
    const result = await db.query(
      'SELECT id, display_name FROM public.production_tenant WHERE id=$1 FOR SHARE',
      [principal.tenantId]);
    const tenant = result.rows[0];
    if (!tenant) throw new Error('This inventory no longer exists.');
    const name = displayName(tenant);
    if (typeof name !== 'string' || !name.length || name.length > 80 ||
        /[\u0000-\u001f\u007f]/.test(name)) {
      throw new Error('The inventory name is not valid for a secure deletion confirmation. Update its name first.');
    }
    await db.query(
      'DELETE FROM public.production_tenant_deletion_challenge WHERE tenant_id=$1 AND actor=$2',
      [principal.tenantId, principal.userId]);
    await db.query(
      "INSERT INTO public.production_tenant_deletion_challenge " +
      "(token_hash,tenant_id,actor,session_key,inventory_name_hash,attempts,created_at,expires_at) " +
      "VALUES ($1,$2,$3,$4,$5,0,clock_timestamp(),clock_timestamp()+interval '5 minutes')",
      [digest(token), principal.tenantId, principal.userId, sessionKey(principal), digest(name)]);
    return name;
  });
  return { token, inventoryName: name };
}

async function acquireInventoryLocks(db, tenantId) {
  await lockCoordinatorAdministration(db, tenantId);

  const tenantResult = await db.query(
    'SELECT id,display_name FROM public.production_tenant WHERE id=$1 FOR UPDATE', [tenantId]);
  const tenant = tenantResult.rows[0];
  if (!tenant) throw new Error('This inventory no longer exists.');

  const identityResult = await db.query(
    'SELECT issuer,subject FROM public.production_account WHERE tenant_id=$1 ORDER BY issuer,subject',
    [tenantId]);
  for (const identity of identityResult.rows) await lockProductionIdentity(db, identity);

  const userResult = await db.query([
    'SELECT user_id AS id FROM public.production_account WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.auth_session WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.session_revocation WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.production_workspace WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.production_editor WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.production_invite WHERE tenant_id=$1',
    'UNION SELECT invited_by FROM public.production_invite WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.count_assignment WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.item_acknowledgment WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.private_checkpoint WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.checkpoint_generation WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.count_coordinator WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.count_reviewer WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.conflict_resolver WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.command_outcome WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.count_command WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.count_transition WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.session_command WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.delegation_event WHERE tenant_id=$1',
    'UNION SELECT changed_by FROM public.delegation_event WHERE tenant_id=$1',
    'UNION SELECT delegated_by FROM public.count_reviewer WHERE tenant_id=$1',
    'UNION SELECT delegated_by FROM public.conflict_resolver WHERE tenant_id=$1',
    'UNION SELECT resolved_by FROM public.count_conflict WHERE tenant_id=$1',
    'UNION SELECT created_by FROM public.shared_count WHERE tenant_id=$1',
    'UNION SELECT approved_by FROM public.approved_report WHERE tenant_id=$1',
    'UNION SELECT user_id FROM public.production_account_retirement WHERE tenant_id=$1',
    'UNION SELECT removed_by FROM public.production_account_retirement WHERE tenant_id=$1',
    'UNION SELECT actor FROM public.record_event WHERE tenant_id=$1',
    'ORDER BY id'
  ].join('\n'), [tenantId]);
  for (const row of userResult.rows) {
    if (typeof row.id !== 'string' || !row.id) continue;
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [JSON.stringify(['session-user', tenantId, row.id])]);
  }
  return tenant;
}

async function lockTenantRows(db, tenantId) {
  const locks = [
    'SELECT user_id FROM public.production_account WHERE tenant_id=$1 ORDER BY user_id FOR UPDATE',
    'SELECT email FROM public.production_invite WHERE tenant_id=$1 ORDER BY email FOR UPDATE',
    'SELECT id FROM public.catalog_item WHERE tenant_id=$1 ORDER BY id FOR UPDATE',
    'SELECT count_id FROM public.shared_count WHERE tenant_id=$1 ORDER BY count_id FOR UPDATE',
    'SELECT item_id FROM public.shared_row WHERE tenant_id=$1 ORDER BY item_id FOR UPDATE',
    'SELECT user_id,item_id FROM public.count_assignment WHERE tenant_id=$1 ORDER BY user_id,item_id FOR UPDATE'
  ];
  for (const sql of locks) await db.query(sql, [tenantId]);
}

async function prepareItemManifest(db, tenantId) {
  await db.query(
    'CREATE TEMP TABLE spectov_tenant_purge_items (item_id text PRIMARY KEY) ON COMMIT DROP');
  await db.query([
    'INSERT INTO pg_temp.spectov_tenant_purge_items(item_id)',
    'SELECT DISTINCT i.id FROM public.stocktake_item i',
    'WHERE EXISTS (SELECT 1 FROM public.shared_row r WHERE r.tenant_id=$1 AND r.item_id=i.id)',
    'OR EXISTS (SELECT 1 FROM public.count_assignment a WHERE a.tenant_id=$1 AND a.item_id=i.id)',
    'OR EXISTS (SELECT 1 FROM public.record_event e WHERE e.tenant_id=$1 AND e.item_id=i.id)',
    'OR EXISTS (SELECT 1 FROM public.catalog_item c WHERE c.tenant_id=$1 AND c.id=i.catalog_item_id)'
  ].join('\n'), [tenantId]);
  await db.query([
    'SELECT i.id FROM public.stocktake_item i',
    'JOIN pg_temp.spectov_tenant_purge_items p ON p.item_id=i.id',
    'ORDER BY i.id FOR UPDATE'
  ].join('\n'));
  await db.query([
    'SELECT id FROM public.record_event',
    'WHERE tenant_id=$1 OR (tenant_id IS NULL AND item_id IN',
    '(SELECT item_id FROM pg_temp.spectov_tenant_purge_items))',
    'ORDER BY id FOR UPDATE'
  ].join('\n'), [tenantId]);
}

async function assertNoForeignOwnership(db, tenantId) {
  const checks = [
    [
      'SELECT EXISTS (SELECT 1 FROM pg_temp.spectov_tenant_purge_items p ' +
      'JOIN public.shared_row r ON r.item_id=p.item_id WHERE r.tenant_id<>$1) AS found',
      'Some inventory lines are also referenced by another inventory. Nothing was deleted.'
    ],
    [
      'SELECT EXISTS (SELECT 1 FROM pg_temp.spectov_tenant_purge_items p ' +
      'JOIN public.count_assignment a ON a.item_id=p.item_id WHERE a.tenant_id<>$1) AS found',
      'Some inventory assignments are shared with another inventory. Nothing was deleted.'
    ],
    [
      'SELECT EXISTS (SELECT 1 FROM pg_temp.spectov_tenant_purge_items p ' +
      'JOIN public.record_event e ON e.item_id=p.item_id ' +
      'WHERE e.tenant_id IS NOT NULL AND e.tenant_id<>$1) AS found',
      'Some inventory observations belong to another inventory. Nothing was deleted.'
    ],
    [
      [
        'SELECT EXISTS (SELECT 1 FROM public.record_event e',
        'WHERE (e.tenant_id=$1 OR (e.tenant_id IS NULL AND EXISTS',
        '(SELECT 1 FROM pg_temp.spectov_tenant_purge_items p WHERE p.item_id=e.item_id)))',
        'AND (EXISTS (SELECT 1 FROM public.shared_row r WHERE r.official_event=e.id AND r.tenant_id<>$1)',
        'OR EXISTS (SELECT 1 FROM public.count_conflict f WHERE f.selected_event=e.id AND f.tenant_id<>$1)',
        'OR EXISTS (SELECT 1 FROM public.conflict_observation o',
        'JOIN public.count_conflict f ON f.id=o.conflict_id',
        'WHERE o.event_id=e.id AND f.tenant_id<>$1))',
        ') AS found'
      ].join('\n'),
      'An observation is referenced by another inventory. Nothing was deleted.'
    ],
    [
      'SELECT EXISTS (SELECT 1 FROM public.stocktake_item i ' +
      'JOIN public.shared_count c ON c.tenant_id=$1 AND c.count_id=i.stocktake ' +
      'WHERE NOT EXISTS (SELECT 1 FROM pg_temp.spectov_tenant_purge_items p WHERE p.item_id=i.id)) AS found',
      'Legacy stocktake lines share an inventory count identifier but have no unambiguous tenant owner. Nothing was deleted.'
    ],
    [
      'SELECT EXISTS (SELECT 1 FROM public.catalog_item c ' +
      'JOIN public.stocktake_item i ON i.catalog_item_id=c.id ' +
      'WHERE c.tenant_id=$1 AND NOT EXISTS ' +
      '(SELECT 1 FROM pg_temp.spectov_tenant_purge_items p WHERE p.item_id=i.id)) AS found',
      'Some catalog entries are referenced by records outside this inventory. Nothing was deleted.'
    ]
  ];
  for (const [sql, message] of checks) {
    const result = await db.query(sql, [tenantId]);
    if (result.rows[0].found) throw new Error(message);
  }
}

const managedTenantTables = new Set([
  'production_tenant_deletion_challenge', 'production_account', 'production_device', 'production_invite',
  'production_workspace', 'production_editor', 'production_account_retirement', 'auth_session',
  'session_revocation', 'session_command', 'shared_count', 'shared_row', 'count_assignment',
  'item_acknowledgment', 'private_checkpoint', 'checkpoint_generation', 'receipt_reader',
  'command_outcome', 'count_change', 'count_conflict', 'conflict_resolver',
  'count_coordinator', 'count_reviewer', 'count_command', 'count_transition', 'approved_report',
  'approved_report_line', 'delegation_event', 'record_event', 'catalog_item'
]);

async function assertNoUnmanagedTenantRows(db, tenantId) {
  const { rows } = await db.query(`
    SELECT t.tablename AS table_name
    FROM pg_catalog.pg_tables t
    WHERE t.schemaname='public'
      AND EXISTS (
        SELECT 1 FROM information_schema.columns c
        WHERE c.table_schema=t.schemaname AND c.table_name=t.tablename
          AND c.column_name='tenant_id'
      )
    ORDER BY t.tablename
  `);
  for (const { table_name: table } of rows) {
    if (managedTenantTables.has(table)) continue;
    if (!/^[a-z_][a-z0-9_]*$/.test(table)) {
      throw new Error('The inventory contains a table with an unsupported identifier. Nothing was deleted.');
    }
    const quoted = '"' + table.replaceAll('"', '""') + '"';
    const result = await db.query(
      'SELECT EXISTS (SELECT 1 FROM public.' + quoted + ' WHERE tenant_id=$1) AS found', [tenantId]);
    if (result.rows[0].found) {
      throw new Error('An inventory-owned table is not covered by the purge manifest (' + table +
        '). Nothing was deleted; an administrator must update the purge safely first.');
    }
  }
}

async function purgeTenantRows(db, tenantId) {
  await db.query("SELECT set_config('spectov.tenant_purge_tenant',$1,true)", [tenantId]);

  const directDeletes = [
    'production_tenant_deletion_challenge',
    'production_workspace',
    'production_editor',
    'production_device',
    'production_invite',
    'production_account_retirement',
    'production_account',
    'auth_session',
    'session_revocation',
    'session_command',
    'item_acknowledgment',
    'private_checkpoint',
    'checkpoint_generation',
    'receipt_reader',
    'command_outcome',
    'count_change'
  ];
  for (const table of directDeletes) {
    await db.query('DELETE FROM public.' + table + ' WHERE tenant_id=$1', [tenantId]);
  }

  await db.query(
    'DELETE FROM public.conflict_observation o USING public.count_conflict f ' +
    'WHERE o.conflict_id=f.id AND f.tenant_id=$1', [tenantId]);
  const remainingObservations = await db.query(
    'SELECT EXISTS (SELECT 1 FROM public.conflict_observation o ' +
    'JOIN public.count_conflict f ON f.id=o.conflict_id WHERE f.tenant_id=$1) AS found',
    [tenantId]);
  if (remainingObservations.rows[0].found) {
    throw new Error('Some inventory conflict observations remain. The transaction was rolled back.');
  }

  const countDeletes = [
    'count_conflict',
    'conflict_resolver',
    'count_reviewer',
    'count_transition',
    'approved_report_line',
    'approved_report',
    'count_command',
    'delegation_event',
    'count_coordinator',
    'shared_row',
    'count_assignment',
    'shared_count'
  ];
  for (const table of countDeletes) {
    await db.query('DELETE FROM public.' + table + ' WHERE tenant_id=$1', [tenantId]);
  }

  await db.query([
    'DELETE FROM public.record_event',
    'WHERE tenant_id=$1 OR (tenant_id IS NULL AND item_id IN',
    '(SELECT item_id FROM pg_temp.spectov_tenant_purge_items))'
  ].join('\n'), [tenantId]);
  await db.query(
    'DELETE FROM public.stocktake_item i USING pg_temp.spectov_tenant_purge_items p WHERE i.id=p.item_id');
  await db.query('DELETE FROM public.catalog_item WHERE tenant_id=$1', [tenantId]);

  const tenantDelete = await db.query('DELETE FROM public.production_tenant WHERE id=$1', [tenantId]);
  if (tenantDelete.rowCount !== 1) throw new Error('The inventory could not be fully removed.');

  for (const table of managedTenantTables) {
    const result = await db.query(
      'SELECT EXISTS (SELECT 1 FROM public.' + table + ' WHERE tenant_id=$1) AS found', [tenantId]);
    if (result.rows[0].found) {
      throw new Error('The inventory still has related database records. The transaction was rolled back.');
    }
  }
  await assertNoUnmanagedTenantRows(db, tenantId);
  const remainingItems = await db.query(
    'SELECT EXISTS (SELECT 1 FROM public.stocktake_item i ' +
    'JOIN pg_temp.spectov_tenant_purge_items p ON p.item_id=i.id) AS found');
  if (remainingItems.rows[0].found) {
    throw new Error('Some inventory lines are still referenced. The transaction was rolled back.');
  }
}

export async function confirmTenantDeletion(pool, principal, options) {
  validatePrincipal(principal);
  if (!hasFreshAuthentication(principal)) {
    throw new Error('Reauthenticate with Google before deleting this inventory.');
  }
  const token = options?.token;
  const submittedName = options?.inventoryName;
  if (options?.acknowledged !== true || typeof token !== 'string' || !tokenPattern.test(token) ||
      typeof submittedName !== 'string' || !submittedName.length || submittedName.length > 80) {
    throw new Error('Complete the confirmation exactly as shown.');
  }

  const db = await pool.connect();
  let inTransaction = false;
  try {
    await db.query('BEGIN');
    inTransaction = true;
    await db.query('SET LOCAL search_path TO public');
    await db.query("SET LOCAL lock_timeout TO '10s'");
    await db.query("SET LOCAL statement_timeout TO '30s'");

    const tenant = await acquireInventoryLocks(db, principal.tenantId);
    const account = await db.query(
      'SELECT 1 FROM public.production_account WHERE tenant_id=$1 AND user_id=$2 AND enabled FOR UPDATE',
      [principal.tenantId, principal.userId]);
    const coordinator = await db.query(
      'SELECT 1 FROM public.count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled FOR SHARE',
      [principal.tenantId, principal.userId]);
    if (!account.rowCount || !coordinator.rowCount) {
      throw new Error('Only the active Coordinator can delete this inventory.');
    }

    const live = await db.query([
      'SELECT 1 FROM public.auth_session s',
      'LEFT JOIN public.session_revocation v ON v.tenant_id=s.tenant_id AND v.user_id=s.user_id',
      'WHERE s.session_key=$1 AND s.tenant_id=$2 AND s.user_id=$3 AND s.authenticated_at=$4',
      'AND s.ended_at IS NULL AND (v.revoked_through IS NULL OR s.authenticated_at>v.revoked_through)'
    ].join('\n'), [sessionKey(principal), principal.tenantId, principal.userId, principal.authenticatedAt]);
    if (!live.rowCount) throw new Error('Your session has ended. Sign in again.');

    const challengeResult = await db.query([
      'SELECT token_hash,inventory_name_hash,attempts',
      'FROM public.production_tenant_deletion_challenge',
      'WHERE token_hash=$1 AND tenant_id=$2 AND actor=$3 AND session_key=$4',
      'AND expires_at>clock_timestamp() AND attempts<5 FOR UPDATE'
    ].join('\n'), [digest(token), principal.tenantId, principal.userId, sessionKey(principal)]);
    const challenge = challengeResult.rows[0];
    if (!challenge) throw new Error('The confirmation expired or is invalid. Start the deletion process again.');

    const currentName = displayName(tenant);
    if (!equalDigest(challenge.inventory_name_hash, digest(currentName))) {
      await db.query(
        'DELETE FROM public.production_tenant_deletion_challenge WHERE token_hash=$1', [challenge.token_hash]);
      await db.query('COMMIT');
      inTransaction = false;
      return { deleted: false, stale: true, inventoryName: currentName };
    }

    if (!equalDigest(challenge.inventory_name_hash, digest(submittedName))) {
      const attempts = challenge.attempts + 1;
      if (attempts >= maximumNameAttempts) {
        await db.query(
          'DELETE FROM public.production_tenant_deletion_challenge WHERE token_hash=$1', [challenge.token_hash]);
      } else {
        await db.query(
          'UPDATE public.production_tenant_deletion_challenge SET attempts=$2 WHERE token_hash=$1',
          [challenge.token_hash, attempts]);
      }
      await db.query('COMMIT');
      inTransaction = false;
      return {
        deleted: false,
        mismatch: true,
        attemptsRemaining: Math.max(0, maximumNameAttempts - attempts),
        inventoryName: currentName
      };
    }

    await lockTenantRows(db, principal.tenantId);
    await prepareItemManifest(db, principal.tenantId);
    await assertNoForeignOwnership(db, principal.tenantId);
    await assertNoUnmanagedTenantRows(db, principal.tenantId);
    await purgeTenantRows(db, principal.tenantId);

    await db.query('COMMIT');
    inTransaction = false;
    return { deleted: true, inventoryName: currentName };
  } catch (error) {
    if (inTransaction) await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

function challengeForm({ token, name, error, attemptsRemaining }) {
  const attempts = Number.isInteger(attemptsRemaining)
    ? attemptsRemaining === 0
      ? '<p role="alert">The confirmation attempts were used. Start again and reauthenticate.</p>'
      : '<p role="alert">The name did not match. ' + attemptsRemaining + ' attempt' +
        (attemptsRemaining === 1 ? '' : 's') + ' remain.</p>'
    : '';
  return '<h1>Delete inventory permanently</h1>' +
    '<p>This action permanently deletes <b>' + escape(name) +
    '</b>, every count and report in it, all associated accounts and invitations, and the server-side work saved by its members.</p>' +
    '<p><b>This cannot be undone from InventoryStocks.</b> Every member will lose access and must be invited into another inventory to work again.</p>' +
    '<p>To continue, type the inventory name exactly as displayed below. Matching is case-sensitive and includes spaces.</p>' +
    '<p class="exact-name"><b>' + escape(name) + '</b></p>' +
    attempts + (error ? '<p role="alert">' + escape(error) + '</p>' : '') +
    '<form method="post" action="/admin/delete-inventory/confirm">' +
    '<input type="hidden" name="token" value="' + escape(token) + '">' +
    '<label for="inventory-confirm-name">Inventory name</label>' +
    '<input id="inventory-confirm-name" name="inventoryName" type="text" value="" maxlength="80" ' +
      'autocomplete="off" autocapitalize="off" spellcheck="false" required>' +
    '<label class="check"><input type="checkbox" name="acknowledged" value="yes" required> ' +
      'I understand that all server-side inventory data and member access will be permanently deleted.</label>' +
    '<p><button type="submit" class="danger">Permanently delete this inventory</button> ' +
    '<a href="/admin/delete-inventory">Cancel</a></p></form>';
}

export function registerTenantDeletionRoutes(app, { pool, origin, liveSession, page, clearSession }) {
  const coordinator = coordinatorOf(pool, liveSession);
  async function requireCoordinator(req) {
    return coordinator(req).catch(() => null);
  }

  app.get('/admin/delete-inventory', async (req, res) => {
    const principal = await requireCoordinator(req);
    if (!principal) {
      return page(res, 403, '<h1>Access denied</h1><p>Only a signed-in Coordinator can delete an inventory.</p>');
    }
    const result = await pool.query(
      'SELECT id,display_name FROM public.production_tenant WHERE id=$1', [principal.tenantId]);
    const tenant = result.rows[0];
    if (!tenant) return page(res, 404, '<h1>Inventory not found</h1>');
    const name = displayName(tenant);
    if (!hasFreshAuthentication(principal)) {
      return page(res, 200,
        '<h1>Danger zone</h1><section class="card"><h2>Delete inventory permanently</h2>' +
        '<p>This permanently deletes <b>' + escape(name) +
        '</b>, its records and reports, all member accounts and invitations, and server-side saved work.</p>' +
        '<p>Google reauthentication is required immediately before the deletion process can begin.</p>' +
        '<p><a href="/admin/delete-inventory/reauth">Reauthenticate with Google</a> · ' +
        '<a href="/#/counts">Cancel</a></p></section>', 'danger');
    }
    return page(res, 200,
      '<h1>Danger zone</h1><section class="card"><h2>Delete inventory permanently</h2>' +
      '<p>You are about to permanently delete <b>' + escape(name) + '</b> and release all of its members.</p>' +
      '<p>This removes all server-side inventory data, including counts, observations, conflicts, reports, invitations, accounts, sessions and saved workspace state.</p>' +
      '<p>Devices that are already offline cannot be remotely signed out. Their existing offline lease may allow local work to continue until its 24-hour expiry, but pending records will not sync to this deleted inventory. Local browser data cannot be remotely erased. Database-provider backups may also retain historical copies until their configured retention period expires.</p>' +
      '<p>Deletion is irreversible from this application. Google reauthentication and an exact inventory-name confirmation are required.</p>' +
      '<form method="post" action="/admin/delete-inventory/challenge"><button type="submit" class="danger">Continue to permanent deletion</button></form>' +
      '<p><a href="/#/counts">Cancel</a></p></section>', 'danger');
  });

  app.post('/admin/delete-inventory/challenge', async (req, res) => {
    if (req.get('origin') !== origin.origin) return page(res, 403, '<h1>Request refused</h1>');
    const principal = await requireCoordinator(req);
    if (!principal) return page(res, 403, '<h1>Access denied</h1>');
    try {
      const challenge = await createTenantDeletionChallenge(pool, principal);
      return page(res, 200, challengeForm({
        token: challenge.token, name: challenge.inventoryName
      }), 'danger');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Deletion could not be started.';
      return page(res, message.includes('Reauthenticate') ? 403 : 400,
        '<h1>Deletion not started</h1><p role="alert">' + escape(message) + '</p>' +
        '<p><a href="/admin/delete-inventory/reauth">Reauthenticate with Google</a> · ' +
        '<a href="/admin/delete-inventory">Back</a></p>', 'danger');
    }
  });

  app.post('/admin/delete-inventory/confirm', async (req, res) => {
    if (req.get('origin') !== origin.origin) return page(res, 403, '<h1>Request refused</h1>');
    const principal = await requireCoordinator(req);
    if (!principal) return page(res, 403, '<h1>Access denied</h1>');
    try {
      const result = await confirmTenantDeletion(pool, principal, {
        token: req.body?.token,
        inventoryName: req.body?.inventoryName,
        acknowledged: req.body?.acknowledged === 'yes'
      });
      if (result.stale) {
        return page(res, 409,
          '<h1>Inventory name changed</h1><p>The inventory name changed to <b>' +
          escape(result.inventoryName) + '</b> after confirmation began. Start again with the current name.</p>' +
          '<p><a href="/admin/delete-inventory">Return to deletion</a></p>', 'danger');
      }
      if (result.mismatch) {
        return page(res, 400, challengeForm({
          token: req.body.token, name: result.inventoryName, attemptsRemaining: result.attemptsRemaining
        }), 'danger');
      }
      if (!result.deleted) throw new Error('The inventory was not deleted.');

      res.append('Set-Cookie', clearSession());
      res.append('Set-Cookie', '__Host-spectov-context=; Path=/; Secure; SameSite=Lax; Max-Age=0');
      return page(res, 200,
        '<h1>Inventory deleted</h1><p><b>' + escape(result.inventoryName) +
        '</b> and its server-side inventory records have been permanently removed.</p>' +
        '<p>All members have lost access to this inventory. You have been signed out.</p>' +
        '<p><a href="/welcome">Return to homepage</a></p>');
    } catch (error) {
      const message = error instanceof Error && error.message
        ? error.message : 'Deletion could not be completed. No changes were committed.';
      return page(res, 400,
        '<h1>Deletion not completed</h1><p role="alert">' + escape(message) + '</p>' +
        '<p>No partial deletion was committed. <a href="/admin/delete-inventory">Return to the deletion page</a>.</p>',
        'danger');
    }
  });
}
