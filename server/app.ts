import express, { type Request } from 'express';
import type { Pool, PoolClient } from 'pg';
import { fileURLToPath } from 'node:url';
import { commandGrant, registerRecordings } from './recordings.js';
import { grantPrincipal, hostedPolicy, leaseExpiry } from './policy.js';
import { registerCounts } from './counts.js';
import { admit, live, registerSessions } from './sessions.js';
import { validVersionFields } from './checkpoint-schema.js';

type RecoveryItem = { id: string; revision: number };
// sessionId: the authenticator's session identifier, stored only as a hash (H5-01 session registry).
export type Principal = { tenantId: string; userId: string; authenticatedAt: number; sessionId?: string; recoveryItem?: RecoveryItem };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const assignedItem = `
  FROM scoped_stocktake_item AS item
  JOIN count_assignment AS assignment ON assignment.item_id = item.id
  WHERE item.tenant_id = $1 AND assignment.tenant_id = $1 AND assignment.user_id = $2
    AND assignment.assignment_active AND assignment.can_count AND item.stocktake_open
`;

function withinRecoveryItem(principal: Principal, id: unknown, revision: unknown) {
  const item = principal.recoveryItem;
  return !item || (item.id === id && item.revision === revision);
}

// undefined: malformed; null: no selection.
type CountState = { countId: string; status: string; revision: number; returnReason: string | null; closedAt: number | null };
// H4 count state shown in the editor. Decision 3: after Return, a session that began at or before the
// count's latest closure must sign in again to record (the same comparison as the recording fence).
function countView({ closedAt, ...count }: CountState, authenticatedAt: number) {
  // Hosted (owner decision, December 5, 2026, third): a returned count is editable at once, no fresh sign-in.
  return { ...count, signInRequired: !hostedPolicy.enabled && count.status === 'returned' && closedAt !== null && authenticatedAt <= closedAt };
}

function selection(request: Request): string | null | undefined {
  const { itemId } = request.query;
  if (itemId === undefined) return null;
  return textField(itemId) && itemId ? itemId : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;
}

function textField(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && !value.includes('\0') &&
    Buffer.from(value, 'utf8').toString('utf8') === value;
}

function checkpointFrom(input: unknown) {
  const { schemaVersion, itemId, itemVersion, source, generation, mode, cartons, loose, focus, parent, operations, reason } = record(input);
  if (!validVersionFields({ schemaVersion, operations, reason }) ||
      !textField(itemId) || !itemId || !positiveInteger(itemVersion) ||
      typeof source !== 'string' || !uuid.test(source) || !positiveInteger(generation) ||
      (mode !== 'cartons' && mode !== 'units') || !textField(cartons) || !textField(loose)) return null;

  const { field, start, end } = record(focus);
  const operand = field === 'loose' ? loose : field === 'cartons' && mode === 'cartons' ? cartons : null;
  if (focus !== null && (operand === null || typeof start !== 'number' || typeof end !== 'number' ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > operand.length)) return null;

  const { source: parentSource, generation: parentGeneration } = record(parent);
  if (parent != null && (typeof parentSource !== 'string' || !uuid.test(parentSource) ||
      parentSource === source || !positiveInteger(parentGeneration))) return null;

  return {
    schemaVersion, itemId, itemVersion, source, generation, mode, cartons, loose,
    ...(schemaVersion === 3 || schemaVersion === 4 && operations !== undefined ? { operations } : {}),
    ...(schemaVersion === 4 ? { reason } : {}),
    focus: focus === null ? null : { field, start, end },
    parent: parent == null ? null : { source: parentSource as string, generation: parentGeneration as number },
  };
}

// A device profile: true for a device qualified for protected offline work, 'online' for an online-only
// device (pilot decision 2026-12-05: it may work while connected, never offline and never through
// protected recovery), false for neither.
export type DeviceProfile = boolean | 'online';
export function createApp(pool: Pool, authenticate: (request: Request) => Principal | null = () => null,
  qualifiedProfile: (request: Request, principal: Principal) => DeviceProfile = () => false,
  reauthenticate: (request: Request) => Principal | null = () => null,
  beginRecovery?: (request: Request, item: RecoveryItem) => Promise<string | null>,
  verifyTarget: (request: Request) => Promise<boolean> = async () => true) {
  const app = express();
  function sameSession(original: Principal, current: Principal | null) {
    return current !== null && current.tenantId === original.tenantId &&
      current.userId === original.userId && current.authenticatedAt === original.authenticatedAt;
  }
  // H4: an optional selected item narrows the default first-assigned item; eligibility is unchanged.
  async function assignedRow(principal: Principal, selected: string | null = null) {
    const { rows } = await pool.query(`
      SELECT item.id, item.stocktake, item.shelf, item.item, item.expected_quantity,
             item.frozen_pack_size, item.official_quantity, item.revision,
             (SELECT json_build_object('countId', c.count_id, 'status', c.status, 'revision', c.revision,
                'returnReason', c.return_reason, 'closedAt', floor(extract(epoch FROM c.invalidated_at) * 1000))
              FROM shared_row r JOIN shared_count c ON c.tenant_id = r.tenant_id AND c.count_id = r.count_id
              WHERE r.tenant_id = $1 AND r.item_id = item.id) AS count
      ${assignedItem}
      AND ($3::text IS NULL OR (item.id = $3 AND item.revision = $4))
      AND ($5::text IS NULL OR item.id = $5)
      ORDER BY item.id LIMIT 1
    `, [principal.tenantId, principal.userId, principal.recoveryItem?.id ?? null,
      principal.recoveryItem?.revision ?? null, selected]);
    return rows[0];
  }
  function itemResponse(row: RecoveryItem & { count?: CountState | null }, request: Request, principal: Principal) {
    const { tenantId, userId, authenticatedAt: issued } = principal;
    const { count, ...item } = row;
    // A recovery principal is limited to its one verified item and receives no count-level state (I6).
    return { ...item, ...(count && !principal.recoveryItem ? { count: countView(count, issued) } : {}), scope: JSON.stringify([tenantId, userId]),
      lease: { issued, serverNow: Date.now(), expires: leaseExpiry(issued),
        qualified: qualifiedProfile(request, principal) } };
  }
  app.disable('x-powered-by');
  // H5-01 AC-14 cross-origin controls, before authentication: the service answers only its own origin.
  // A browser marks a cross-site request with Sec-Fetch-Site or Origin; a request body must be JSON, so a
  // plain cross-site form can never deliver a command. No CORS header is ever sent.
  app.use('/api', (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    const site = request.get('sec-fetch-site');
    const origin = request.get('origin');
    if (site !== undefined && site !== 'same-origin' && site !== 'none' ||
        origin !== undefined && origin !== `${request.protocol}://${request.get('host')}`) {
      response.sendStatus(403);
      return;
    }
    const hasBody = Number(request.get('content-length') ?? 0) > 0 || request.get('transfer-encoding') !== undefined;
    if (hasBody && !request.is('application/json')) {
      response.sendStatus(415);
      return;
    }
    next();
  });
  app.use('/api', async (request, response, next) => {
    response.set('Cache-Control', 'no-store');
    const principal = authenticate(request);
    const fresh = reauthenticate(request);
    if (!principal) {
      response.sendStatus(401);
      return;
    }
    const exchange = beginRecovery && request.method === 'POST' && request.path === '/recovery-exchange';
    if (!exchange && !sameSession(principal, fresh)) {
      response.sendStatus(beginRecovery && request.method === 'GET' && request.path === '/item' ? 428 : 401);
      return;
    }
    response.locals.principal = exchange ? principal : fresh;
    // H5-01 I-H5-3: a page names the account scope it was loaded for. A page left over from another
    // account or tenant (after a switch in the same browser) reaches nothing under the new identity.
    const claimed = request.get('x-spectov-scope');
    const { tenantId, userId } = response.locals.principal as Principal;
    if (claimed !== undefined && claimed !== JSON.stringify([tenantId, userId])) {
      response.sendStatus(401);
      return;
    }
    // H5-01: a signed-out or revoked session is refused on every route (I-H5-2).
    if (!await admit(pool, response.locals.principal)) {
      // The one exception: a retried sign-out of this very session may learn that it is settled
      // (confirmEnded, review S-2). It reaches nothing else and changes nothing.
      if (request.method === 'POST' && request.path === '/session/sign-out') {
        response.locals.ended = true;
        next();
        return;
      }
      response.sendStatus(401);
      return;
    }
    next();
  }, express.json({ limit: '16kb' }));

  // With a transaction client, the session check holds its lock until that transaction ends.
  const current = async (request: Request, principal: Principal, db?: PoolClient) =>
    Boolean(qualifiedProfile(request, principal)) && await verifyTarget(request) && sameSession(principal, reauthenticate(request)) &&
    await live(db ?? pool, principal);
  registerRecordings(app, pool, current);
  const lease = (request: Request, p: Principal) => ({ issued: p.authenticatedAt, serverNow: Date.now(),
    expires: leaseExpiry(p.authenticatedAt), qualified: qualifiedProfile(request, p) });
  registerSessions(app, pool, current, lease);
  registerCounts(app, pool, current, lease);
  // N-g: a delegated Reviewer without an item assignment sees only the open conflicts in the
  // counts it may resolve. Online only; resolution itself is authorized again per request.
  app.get('/api/review', async (request, response) => {
    const p: Principal = response.locals.principal;
    if (p.recoveryItem) { response.sendStatus(403); return; }
    const { rows: delegations } = await pool.query(`SELECT d.count_id FROM conflict_resolver d
      JOIN shared_count c ON c.tenant_id=d.tenant_id AND c.count_id=d.count_id
      WHERE d.tenant_id=$1 AND d.actor=$2 AND d.enabled AND c.is_open ORDER BY d.count_id`, [p.tenantId, p.userId]);
    if (!delegations.length) { response.sendStatus(403); return; }
    const { rows: conflicts } = await pool.query(`SELECT f.id,f.item_id AS "itemId",f.version,r.count_id AS "countId",
      coalesce(c.name,c.count_id) AS "countName",
      i.shelf,i.item FROM conflict_resolver d
      JOIN shared_count c ON c.tenant_id=d.tenant_id AND c.count_id=d.count_id
      JOIN shared_row r ON r.tenant_id=c.tenant_id AND r.count_id=c.count_id
      JOIN count_conflict f ON f.tenant_id=r.tenant_id AND f.item_id=r.item_id AND f.resolved_at IS NULL
      JOIN stocktake_item i ON i.id=r.item_id
      WHERE d.tenant_id=$1 AND d.actor=$2 AND d.enabled AND c.is_open AND i.stocktake_open
      ORDER BY r.count_id,f.item_id`, [p.tenantId, p.userId]);
    if (!await current(request, p)) { response.sendStatus(403); return; }
    response.json({ scope: JSON.stringify([p.tenantId, p.userId]), counts: delegations.map(row => row.count_id), conflicts,
      lease: { issued: p.authenticatedAt, serverNow: Date.now(), expires: leaseExpiry(p.authenticatedAt),
        qualified: qualifiedProfile(request, p) } });
  });
  app.get('/api/record-grant', async (request, response) => {
    const p: Principal = response.locals.principal;
    const selected = selection(request);
    if (selected === undefined) { response.sendStatus(400); return; }
    const item = await assignedRow(p, selected);
    if (!item) { response.sendStatus(403); return; }
    const grant = await commandGrant(pool,grantPrincipal(p),item.id);
    if (!await current(request,p)) { response.sendStatus(403); return; }
    response.json({itemId:item.id,grant});
  });
  if (beginRecovery) app.post('/api/recovery-exchange', async (request, response) => {
    const principal: Principal = response.locals.principal;
    // Decision 6: recovery may target the selected item; it is still limited to one verified assigned item.
    const selected = selection(request);
    if (selected === undefined) { response.sendStatus(400); return; }
    const item = await assignedRow(principal, selected);
    if (!item || qualifiedProfile(request, principal) !== true || !await verifyTarget(request)) {
      response.sendStatus(403);
      return;
    }
    const recoveryKey = await beginRecovery(request, { id: item.id, revision: item.revision });
    if (!recoveryKey) {
      response.sendStatus(403);
      return;
    }
    // The exchange starts a recovery session limited to this item: no count-level state (I6).
    response.json({ ...itemResponse({ ...item, count: null }, request, principal), recoveryKey });
  });

  app.post('/api/recovery-validation', async (request, response) => {
    const original: Principal = response.locals.principal;
    const { itemId, itemVersion } = record(request.body);
    if (!textField(itemId) || !positiveInteger(itemVersion)) {
      response.sendStatus(400);
      return;
    }
    if (!withinRecoveryItem(original, itemId, itemVersion) || !qualifiedProfile(request, original)) {
      response.sendStatus(403);
      return;
    }
    const { rowCount } = await pool.query(
      `SELECT 1 ${assignedItem} AND item.id = $3 AND item.revision = $4`,
      [original.tenantId, original.userId, itemId, itemVersion],
    );
    if (!rowCount || !await verifyTarget(request)) {
      response.sendStatus(403);
      return;
    }
    if (!sameSession(original, reauthenticate(request))) {
      response.sendStatus(403);
      return;
    }
    response.json({ itemId, itemVersion, scope: JSON.stringify([original.tenantId, original.userId]),
      authenticatedAt: original.authenticatedAt });
  });

  app.get('/api/item', async (request, response) => {
    const principal: Principal = response.locals.principal;
    const selected = selection(request);
    if (selected === undefined) { response.sendStatus(400); return; }
    const item = await assignedRow(principal, selected);
    if (!item) {
      response.sendStatus(404);
      return;
    }
    if (!await verifyTarget(request) || !sameSession(principal, reauthenticate(request))) {
      response.sendStatus(401);
      return;
    }
    response.json(itemResponse(item, request, principal));
  });

  app.post('/api/item-ack', async (request, response) => {
    const principal: Principal = response.locals.principal;
    const { tenantId, userId } = principal;
    const { itemId, itemVersion } = record(request.body);
    if (!textField(itemId) || !positiveInteger(itemVersion)) {
      response.sendStatus(400);
      return;
    }
    if (!withinRecoveryItem(principal, itemId, itemVersion)) {
      response.sendStatus(403);
      return;
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows } = await db.query(`
      INSERT INTO item_acknowledgment (tenant_id, user_id, item_id, item_revision)
      SELECT $1, $2, item.id, item.revision
      ${assignedItem} AND item.id = $3 AND item.revision = $4
      ON CONFLICT (tenant_id, user_id, item_id, item_revision)
      DO UPDATE SET item_revision = EXCLUDED.item_revision
      RETURNING receipt
    `, [tenantId, userId, itemId, itemVersion]);
      const current = await verifyTarget(request) && sameSession(principal, reauthenticate(request)) && await live(db, principal);
      if (!rows[0] || !current) {
        await db.query('ROLLBACK');
        response.sendStatus(current ? 409 : 401);
        return;
      }
      await db.query('COMMIT');
      response.json(rows[0]);
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
  });

  app.put('/api/checkpoints', async (request, response) => {
    const principal: Principal = response.locals.principal;
    const { tenantId, userId } = principal;
    const { checkpoint: input, receipt, historyOnly = false } = record(request.body);
    const checkpoint = checkpointFrom(input);
    if (!checkpoint || typeof receipt !== 'string' || !uuid.test(receipt) || typeof historyOnly !== 'boolean') {
      response.sendStatus(400);
      return;
    }
    if (!withinRecoveryItem(principal, checkpoint.itemId, checkpoint.itemVersion)) {
      response.sendStatus(403);
      return;
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      if (!sameSession(principal, reauthenticate(request))) {
        await db.query('ROLLBACK');
        response.sendStatus(401);
        return;
      }
      const { rows } = await db.query(`
      WITH retained AS (
        INSERT INTO checkpoint_generation (tenant_id, user_id, source, generation, item_id, state)
        SELECT $1, $2, $3, $4, item.id, $5
        ${assignedItem} AND item.id = $6 AND item.revision = $7
        AND EXISTS (
          SELECT 1 FROM item_acknowledgment
          WHERE tenant_id = $1 AND user_id = $2 AND item_id = $6 AND item_revision = $7 AND receipt = $8
        )
        AND NOT EXISTS (
          SELECT 1 FROM unnest($12::text[]) AS dependency(id)
          WHERE NOT EXISTS (
            SELECT 1 FROM command_outcome
            WHERE tenant_id=$1 AND actor=$2 AND item_id=$6 AND operation_id=dependency.id
              AND outcome->>'disposition' IN ('recorded','contested')
          )
        )
        AND ($9::uuid IS NULL OR EXISTS (
          SELECT 1 FROM checkpoint_generation
          WHERE tenant_id = $1 AND user_id = $2 AND item_id = $6 AND source = $9 AND generation = $10
          AND (state->'itemVersion' = to_jsonb($7::integer) OR $12::text[] <> ARRAY[]::text[])
        ))
        ON CONFLICT (tenant_id, user_id, source, generation)
        DO UPDATE SET state = EXCLUDED.state
        WHERE checkpoint_generation.item_id = EXCLUDED.item_id
        AND checkpoint_generation.state = EXCLUDED.state
        RETURNING tenant_id, user_id, source, generation, item_id, state
      ), published AS (
        INSERT INTO private_checkpoint (tenant_id, user_id, source, generation, item_id, state)
        SELECT tenant_id, user_id, source, generation, item_id, state FROM retained WHERE NOT $11::boolean
        ON CONFLICT (tenant_id, user_id, source)
        DO UPDATE SET generation = EXCLUDED.generation, state = EXCLUDED.state
        WHERE private_checkpoint.item_id = EXCLUDED.item_id
        AND private_checkpoint.state->'parent' = EXCLUDED.state->'parent'
        AND (private_checkpoint.generation < EXCLUDED.generation OR
             (private_checkpoint.generation = EXCLUDED.generation AND private_checkpoint.state = EXCLUDED.state))
        RETURNING source, generation
      )
      SELECT source, generation FROM published
      UNION ALL SELECT source, generation FROM retained WHERE $11::boolean
      `, [
        tenantId, userId, checkpoint.source, checkpoint.generation, JSON.stringify(checkpoint),
        checkpoint.itemId, checkpoint.itemVersion, receipt,
        checkpoint.parent?.source ?? null, checkpoint.parent?.generation ?? null, historyOnly, checkpoint.operations ?? [],
      ]);
      if (!rows[0]) {
        await db.query('ROLLBACK');
        response.sendStatus(409);
        return;
      }
      if (!await verifyTarget(request) || !sameSession(principal, reauthenticate(request)) || !await live(db, principal)) {
        await db.query('ROLLBACK');
        response.sendStatus(401);
        return;
      }
      await db.query('COMMIT');
      response.json(rows[0]);
    } catch (cause) {
      await db.query('ROLLBACK');
      throw cause;
    } finally {
      db.release();
    }
  });

  app.get('/api/checkpoints', async (request, response) => {
    const principal: Principal = response.locals.principal;
    const { tenantId, userId } = principal;
    const { rows } = await pool.query(`
      SELECT saved.source, saved.generation, saved.item_id AS "itemId"
      FROM private_checkpoint AS saved
      WHERE saved.tenant_id = $1 AND saved.user_id = $2
      AND ($3::text IS NULL OR (saved.item_id = $3 AND saved.state->'itemVersion' = to_jsonb($4::integer)))
      AND EXISTS (SELECT 1 ${assignedItem} AND item.id = saved.item_id
        AND saved.state->'itemVersion' = to_jsonb(item.revision))
      ORDER BY saved.source
    `, [tenantId, userId, principal.recoveryItem?.id ?? null, principal.recoveryItem?.revision ?? null]);
    if (!await verifyTarget(request) || !sameSession(principal, reauthenticate(request))) {
      response.sendStatus(401);
      return;
    }
    response.json(rows);
  });

  app.get('/api/checkpoints/:source/:generation', async (request, response) => {
    const principal: Principal = response.locals.principal;
    const { tenantId, userId } = principal;
    const { source } = request.params;
    const generation = Number(request.params.generation);
    if (!uuid.test(source) || !positiveInteger(generation)) {
      response.sendStatus(404);
      return;
    }
    const { rows } = await pool.query(`
      SELECT saved.state
      FROM checkpoint_generation AS saved
      WHERE saved.tenant_id = $1 AND saved.user_id = $2
      AND saved.source = $3 AND saved.generation = $4
      AND ($5::text IS NULL OR (saved.item_id = $5 AND saved.state->'itemVersion' = to_jsonb($6::integer)))
      AND EXISTS (SELECT 1 ${assignedItem} AND item.id = saved.item_id
        AND saved.state->'itemVersion' = to_jsonb(item.revision))
    `, [tenantId, userId, source, generation, principal.recoveryItem?.id ?? null, principal.recoveryItem?.revision ?? null]);
    if (!rows[0]) {
      response.sendStatus(404);
      return;
    }
    if (!await verifyTarget(request) || !sameSession(principal, reauthenticate(request))) {
      response.sendStatus(401);
      return;
    }
    response.json(rows[0].state);
  });

  app.use(express.static(fileURLToPath(new URL('../client', import.meta.url))));
  return app;
}
