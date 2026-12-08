// H4 setup, assignment and My Counts. Every count command goes through runCommand: grant and
// authorization are checked inside the transaction (I6), receipts follow commands.ts (I3), and the
// count row is locked first, the same order as recording, resolution and closure.
import type { Express, Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import type { Principal } from './app.js';
import { countFacts, permits, type CountAction } from './authorization.js';
import { availableUntil, classify, countGrant, fingerprint, verifyCountGrant } from './commands.js';
import { hostedPolicy } from './policy.js';
import { acceptsRecording, decideTransition, submissionBlockers, type RowFacts, type TransitionKind } from './lifecycle.js';

export type CommandKind = 'create' | 'assign' | 'submit' | 'return' | 'approve' | 'delegate' | 'withdraw';
type Current = (request: Request, principal: Principal, db?: PoolClient) => Promise<boolean>;
type Lease = (request: Request, principal: Principal) => unknown;
type Settled = { status: number; outcome: Record<string, unknown> } | { refuse: number; body?: unknown };

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
const nonblank = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max && !value.includes('\0');
export const succeeded = ['created', 'assigned', 'unassigned', 'submitted', 'returned', 'approved', 'delegated', 'withdrawn'];
const action: Record<CommandKind, CountAction> = { create: 'create', assign: 'assign', submit: 'submit', return: 'return', approve: 'approve',
  delegate: 'delegate', withdraw: 'delegate' };
// H5 decision 2: the delegated roles and the table that holds each.
const delegationTable = { reviewer: 'count_reviewer', resolver: 'conflict_resolver' } as const;
type DelegatedRole = keyof typeof delegationTable;

async function secret(db: Pool | PoolClient): Promise<string> {
  return (await db.query('SELECT secret FROM command_authority WHERE singleton')).rows[0].secret;
}

// The facts submission readiness is decided on, read under the caller's count lock.
async function lineFacts(db: Pool | PoolClient, tenantId: string, countId: string): Promise<RowFacts[]> {
  const { rows } = await db.query(`SELECT r.item_id AS "itemId", i.expected_quantity AS expected, r.quantity AS official,
      e.observation->>'reason' AS reason, EXISTS (SELECT 1 FROM count_conflict f WHERE f.tenant_id=r.tenant_id
        AND f.item_id=r.item_id AND f.resolved_at IS NULL) AS conflict
    FROM shared_row r JOIN stocktake_item i ON i.id=r.item_id LEFT JOIN record_event e ON e.id=r.official_event
    WHERE r.tenant_id=$1 AND r.count_id=$2 ORDER BY r.item_id`, [tenantId, countId]);
  return rows;
}

async function inTransaction<T>(pool: Pool, work: (db: PoolClient) => Promise<T>, isolation = '') {
  const db = await pool.connect();
  try { await db.query('BEGIN' + isolation); return await work(db); }
  finally { try { await db.query('ROLLBACK'); } finally { db.release(); } }
}

export function registerCounts(app: Express, pool: Pool, current: Current, lease: Lease) {
  // One audited effect per command ID. A refusal without a receipt leaves the outcome to a later retry.
  async function runCommand(req: Request, res: Response, kind: CommandKind, countId: string, payload: unknown[],
    execute: (db: PoolClient, p: Principal) => Promise<Settled>) {
    const p: Principal = res.locals.principal;
    const { operationId, grant } = req.body ?? {};
    if (!verifyCountGrant(await secret(pool), p, countId, operationId, grant)) { res.sendStatus(403); return; }
    await inTransaction(pool, async db => {
      // Concurrent duplicates of one ID wait here, then replay the first receipt.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [JSON.stringify(['count-command', p.tenantId, p.userId, operationId])]);
      await db.query('SELECT 1 FROM shared_count WHERE tenant_id=$1 AND count_id=$2 FOR UPDATE', [p.tenantId, countId]);
      if (!permits(action[kind], await countFacts(db, p, countId, await current(req, p, db), { lock: true }))) { res.sendStatus(403); return; }
      const print = fingerprint([kind, countId, ...payload, grant.issued, grant.signature]);
      const { rows: [prior] } = await db.query(`SELECT fingerprint,outcome FROM count_command
        WHERE tenant_id=$1 AND actor=$2 AND operation_id=$3 AND available_until>clock_timestamp()`, [p.tenantId, p.userId, operationId]);
      const decision = classify(prior, print, grant.issued, Date.now());
      if (decision.kind === 'mismatch') { res.status(409).json({ disposition: 'payload-mismatch', operationId }); return; }
      if (decision.kind === 'replay') {
        const outcome = decision.outcome as { disposition: string };
        res.status(succeeded.includes(outcome.disposition) ? 200 : 409).json(outcome); return;
      }
      if (decision.kind === 'expired') { res.status(410).json({ disposition: 'expired', operationId }); return; }
      const settled = await execute(db, p);
      if ('refuse' in settled) { res.status(settled.refuse).json(settled.body ?? {}); return; }
      const outcome = { ...settled.outcome, operationId, kind, countId };
      await db.query(`INSERT INTO count_command(tenant_id,actor,operation_id,kind,count_id,fingerprint,outcome,available_until)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [p.tenantId, p.userId, operationId, kind, countId, print, outcome, availableUntil(grant.issued)]);
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      await db.query('COMMIT');
      res.status(settled.status).json(outcome);
    });
  }

  app.get('/api/counts', async (req, res) => {
    const p: Principal = res.locals.principal;
    if (p.recoveryItem) { res.sendStatus(403); return; }
    await inTransaction(pool, async db => {
      const { rows: [role] } = await db.query('SELECT EXISTS (SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled) AS coordinator',
        [p.tenantId, p.userId]);
      const { rows } = await db.query(`SELECT * FROM (SELECT c.count_id AS "countId", coalesce(c.name,c.count_id) AS name, c.status, c.revision,
          EXISTS (SELECT 1 FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
            WHERE a.tenant_id=c.tenant_id AND r.count_id=c.count_id AND a.user_id=$2 AND a.assignment_active AND a.can_count) AS counter,
          EXISTS (SELECT 1 FROM count_reviewer v WHERE v.tenant_id=c.tenant_id AND v.count_id=c.count_id AND v.actor=$2 AND v.enabled) AS reviewer,
          (SELECT count(*) FROM shared_row r WHERE r.tenant_id=c.tenant_id AND r.count_id=c.count_id)::int AS lines,
          (SELECT count(*) FROM shared_row r WHERE r.tenant_id=c.tenant_id AND r.count_id=c.count_id AND r.quantity IS NOT NULL)::int AS counted,
          (SELECT count(*) FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
            WHERE a.tenant_id=c.tenant_id AND r.count_id=c.count_id AND a.user_id=$2 AND a.assignment_active AND a.can_count)::int AS mine
        FROM shared_count c WHERE c.tenant_id=$1) v
        WHERE counter OR reviewer OR $3 ORDER BY name, "countId"`, [p.tenantId, p.userId, role.coordinator]);
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      res.json({ scope: JSON.stringify([p.tenantId, p.userId]), coordinator: role.coordinator, lease: lease(req, p),
        counts: rows.map(({ counter, reviewer, ...count }) => ({ ...count,
          roles: [...(counter ? ['counter'] : []), ...(role.coordinator ? ['coordinator'] : []), ...(reviewer ? ['reviewer'] : [])] })) });
    }, ' ISOLATION LEVEL REPEATABLE READ');
  });

  app.get('/api/setup', async (req, res) => {
    const p: Principal = res.locals.principal;
    await inTransaction(pool, async db => {
      if (!permits('create', await countFacts(db, p, '', await current(req, p, db)))) { res.sendStatus(403); return; }
      const { rows } = await db.query(`SELECT ${hostedPolicy.enabled ? 'coalesce(local_code,id)' : 'id'} AS id, name, shelf, pack_size AS "packSize", on_hand AS "onHand" FROM catalog_item
        WHERE tenant_id=$1 AND name IS NOT NULL AND on_hand IS NOT NULL ORDER BY name, id`, [p.tenantId]);
      res.json({ catalog: rows });
    });
  });

  // A grant names one count and is bound to this session; every use is authorized again at commit.
  app.get('/api/counts/:countId/grant', async (req, res) => {
    const p: Principal = res.locals.principal;
    const { countId } = req.params;
    if (!nonblank(countId, 128)) { res.sendStatus(404); return; }
    await inTransaction(pool, async db => {
      const facts = await countFacts(db, p, countId, await current(req, p, db));
      if (!Object.values(action).some(name => permits(name, facts))) { res.sendStatus(403); return; }
      res.json({ countId, grant: countGrant(await secret(db), p, countId, p.authenticatedAt) });
    });
  });

  app.get('/api/counts/:countId', async (req, res) => {
    const p: Principal = res.locals.principal;
    const { countId } = req.params;
    await inTransaction(pool, async db => {
      const facts = await countFacts(db, p, countId, await current(req, p, db));
      if (!permits('read-count', facts)) { res.sendStatus(403); return; }
      const { rows: [count] } = await db.query(`SELECT count_id AS "countId", coalesce(name,count_id) AS name, status, revision,
        return_reason AS "returnReason", invalidated_at FROM shared_count WHERE tenant_id=$1 AND count_id=$2`, [p.tenantId, countId]);
      if (!count) { res.sendStatus(404); return; }
      const { invalidated_at: fence, ...summary } = count;
      // Decision 3: after Return, a session that began before the count closed must sign in again to record.
      const signInRequired = !hostedPolicy.enabled && facts.counter && count.status === 'returned' && Boolean(fence) && p.authenticatedAt <= fence.getTime();
      const actions = (['submit', 'return', 'approve'] as const).filter(name => permits(name, facts));
      // Counters see their own lines; Coordinators and Reviewers see every line and its assignees.
      const everything = facts.coordinator || facts.reviewer;
      // Every line, with the reason carried by its official observation and any open conflict.
      const { rows: all } = await db.query(`SELECT i.id AS "itemId", i.item, i.shelf, i.expected_quantity AS expected,
          i.frozen_pack_size AS "packSize", r.quantity AS official, i.revision + r.version_offset AS revision,
          e.observation->>'reason' AS reason,
          CASE WHEN f.id IS NOT NULL THEN jsonb_build_object('id',f.id,'version',f.version) END AS conflict,
          EXISTS (SELECT 1 FROM count_assignment a WHERE a.tenant_id=r.tenant_id AND a.item_id=r.item_id
            AND a.user_id=$3 AND a.assignment_active AND a.can_count) AS mine,
          CASE WHEN $4 THEN coalesce((SELECT array_agg(a.user_id ORDER BY a.user_id) FROM count_assignment a
            WHERE a.tenant_id=r.tenant_id AND a.item_id=r.item_id AND a.assignment_active), '{}') END AS assignees
        FROM shared_row r JOIN stocktake_item i ON i.id=r.item_id
        LEFT JOIN record_event e ON e.id=r.official_event
        LEFT JOIN count_conflict f ON f.tenant_id=r.tenant_id AND f.item_id=r.item_id AND f.resolved_at IS NULL
        WHERE r.tenant_id=$1 AND r.count_id=$2
        ORDER BY i.shelf, i.item, i.id`, [p.tenantId, countId, p.userId, everything]);
      // Submission readiness covers the whole count (lifecycle.ts); a counter sees the details of its own lines.
      const blockers = submissionBlockers(all.map(row => ({ itemId: row.itemId, expected: row.expected, official: row.official,
        reason: row.reason, conflict: Boolean(row.conflict) })))
        .map(blocker => ({ ...blocker, item: all.find(row => row.itemId === blocker.itemId)?.item ?? null }));
      const lines = all.filter(row => everything || row.mine).map(({ assignees, mine, ...line }) => ({
        ...line, mine, variance: line.official === null ? null : line.official - line.expected, ...(everything ? { assignees } : {}) }));
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      res.json({ ...summary, lines, blockers, actions, signInRequired });
    }, ' ISOLATION LEVEL REPEATABLE READ');
  });

  app.post('/api/counts', async (req, res) => {
    const { countId, name, items } = req.body ?? {};
    if (typeof countId !== 'string' || !uuid.test(countId) || !nonblank(name, 80) || !Array.isArray(items) || !items.length ||
        items.length > 100 || !items.every(id => typeof id === 'string' && slug.test(id)) || new Set(items).size !== items.length) {
      res.sendStatus(400); return;
    }
    await runCommand(req, res, 'create', countId, [name, items], async (db, p) => {
      const taken = await db.query(`SELECT 1 FROM shared_count WHERE tenant_id=$1 AND count_id=$2
        ${hostedPolicy.enabled ? '' : 'UNION ALL SELECT 1 FROM stocktake_item WHERE stocktake=$2'}`, [p.tenantId, countId]);
      if (taken.rowCount) return { refuse: 409, body: { disposition: 'count-exists' } };
      const { rows: catalog } = await db.query(`SELECT id, name, coalesce(shelf,'') AS shelf, pack_size, on_hand FROM catalog_item
        WHERE tenant_id=$1 AND ${hostedPolicy.enabled ? 'coalesce(local_code,id)' : 'id'}=ANY($2) AND name IS NOT NULL AND on_hand IS NOT NULL FOR SHARE`, [p.tenantId, items]);
      if (catalog.length !== items.length) return { refuse: 422 };
      await db.query(`INSERT INTO shared_count(tenant_id,count_id,name,created_by) VALUES ($1,$2,$3,$4)`,
        [p.tenantId, countId, name.trim(), p.userId]);
      // The baseline and pack size are copied once here and frozen by db/008 (I7).
      for (const entry of catalog) {
        const itemId = hostedPolicy.enabled ? crypto.randomUUID() : countId + '/' + entry.id;
        await db.query(`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size,catalog_item_id)
          VALUES ($1,$2,$3,$4,$5,$6,$7)`, [itemId, countId, entry.shelf, entry.name, entry.on_hand, entry.pack_size, entry.id]);
        await db.query('INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ($1,$2,$3)', [p.tenantId, countId, itemId]);
      }
      return { status: 200, outcome: { disposition: 'created', name: name.trim(), revision: 1, lines: catalog.length } };
    });
  });

  app.post('/api/counts/:countId/assignments', async (req, res) => {
    const { countId } = req.params;
    const { assignments, remove = false } = req.body ?? {};
    // Production pilot (owner request, December 5, 2026): on the hosted server a Coordinator can also take a counter
    // off a line of an open count. The assignment is deactivated, never deleted; recordings already made stay.
    if (typeof remove !== 'boolean' || remove && !hostedPolicy.enabled) { res.sendStatus(400); return; }
    if (!nonblank(countId, 128) || !Array.isArray(assignments) || !assignments.length || assignments.length > 200 ||
        !assignments.every(a => a && typeof a.itemId === 'string' && a.itemId.length <= 128 && typeof a.userId === 'string' && slug.test(a.userId)) ||
        new Set(assignments.map(a => JSON.stringify([a.itemId, a.userId]))).size !== assignments.length) {
      res.sendStatus(400); return;
    }
    const pairs: { itemId: string; userId: string }[] = assignments.map(a => ({ itemId: a.itemId, userId: a.userId }));
    await runCommand(req, res, 'assign', countId, remove ? [pairs, 'remove'] : [pairs], async (db, p) => {
      const { rows: [count] } = await db.query('SELECT status, revision, is_open FROM shared_count WHERE tenant_id=$1 AND count_id=$2',
        [p.tenantId, countId]);
      if (!count) return { refuse: 404 };
      if (!acceptsRecording({ status: count.status, revision: count.revision, isOpen: count.is_open }))
        return { status: 409, outcome: { disposition: 'closed' } };
      const { rows: lines } = await db.query('SELECT item_id FROM shared_row WHERE tenant_id=$1 AND count_id=$2 AND item_id=ANY($3)',
        [p.tenantId, countId, pairs.map(pair => pair.itemId)]);
      if (new Set(lines.map(line => line.item_id)).size !== new Set(pairs.map(pair => pair.itemId)).size) return { refuse: 422 };
      if (remove) {
        for (const { itemId, userId } of pairs) await db.query(`UPDATE count_assignment SET assignment_active=false, can_count=false
          WHERE tenant_id=$1 AND user_id=$2 AND item_id=$3`, [p.tenantId, userId, itemId]);
        return { status: 200, outcome: { disposition: 'unassigned', assignments: pairs.length } };
      }
      if (hostedPolicy.enabled) {
        const users = [...new Set(pairs.map(pair => pair.userId))];
        const members = await db.query('SELECT user_id FROM production_account WHERE tenant_id=$1 AND enabled AND user_id=ANY($2) FOR SHARE', [p.tenantId, users]);
        if (members.rowCount !== users.length) return { refuse: 422 };
      }
      for (const { itemId, userId } of pairs) {
        await db.query(`INSERT INTO count_assignment(tenant_id,user_id,item_id) VALUES ($1,$2,$3)
          ON CONFLICT (tenant_id,user_id,item_id) DO UPDATE SET assignment_active=true, can_count=true`, [p.tenantId, userId, itemId]);
        await db.query(`INSERT INTO receipt_reader(tenant_id,actor,item_id) VALUES ($1,$2,$3)
          ON CONFLICT (tenant_id,actor,item_id) DO UPDATE SET enabled=true`, [p.tenantId, userId, itemId]);
      }
      return { status: 200, outcome: { disposition: 'assigned', assignments: pairs.length } };
    });
  });

  // H5 decision 2: a Coordinator delegates or withdraws a Reviewer or a conflict resolver for a count of its
  // own tenant. Self-delegation is allowed; Approve, Return and Resolve still apply their own rules at commit.
  // A delegation is withdrawn, never deleted, and every change appends provenance (db/011). An approved
  // count's delegations no longer change: that refusal settles a receipt, as a closed count does for Assign.
  app.post('/api/counts/:countId/delegations', async (req, res) => {
    const { countId } = req.params;
    const { role, userId, enabled } = req.body ?? {};
    if (!nonblank(countId, 128) || !Object.hasOwn(delegationTable, role) || typeof userId !== 'string' || !slug.test(userId) ||
        typeof enabled !== 'boolean') {
      res.sendStatus(400); return;
    }
    const table = delegationTable[role as DelegatedRole];
    await runCommand(req, res, enabled ? 'delegate' : 'withdraw', countId, [role, userId, enabled], async (db, p) => {
      const { rows: [count] } = await db.query('SELECT status FROM shared_count WHERE tenant_id=$1 AND count_id=$2', [p.tenantId, countId]);
      if (!count) return { refuse: 404 };
      if (count.status === 'approved') return { status: 409, outcome: { disposition: 'count-approved', role, userId } };
      await db.query(`SELECT set_config('spectov.delegation_operation', $1, true), set_config('spectov.delegation_actor', $2, true)`,
        [req.body.operationId, p.userId]);
      if (enabled && hostedPolicy.enabled && !(await db.query(
        'SELECT 1 FROM production_account WHERE tenant_id=$1 AND user_id=$2 AND enabled FOR SHARE', [p.tenantId, userId])).rowCount) return { refuse: 422 };
      const changed = enabled
        ? await db.query(`INSERT INTO ${table}(tenant_id,count_id,actor,delegated_by) VALUES ($1,$2,$3,$4)
            ON CONFLICT (tenant_id,count_id,actor) DO UPDATE SET enabled=true, delegated_by=EXCLUDED.delegated_by
            WHERE NOT ${table}.enabled`, [p.tenantId, countId, userId, p.userId])
        : await db.query(`UPDATE ${table} SET enabled=false WHERE tenant_id=$1 AND count_id=$2 AND actor=$3 AND enabled`,
            [p.tenantId, countId, userId]);
      await db.query(`SELECT set_config('spectov.delegation_operation', '', true), set_config('spectov.delegation_actor', '', true)`);
      return { status: 200, outcome: { disposition: enabled ? 'delegated' : 'withdrawn', role, userId, changed: changed.rowCount === 1 } };
    });
  });

  // The Coordinator's view of a count's delegations: current state and full provenance, oldest first.
  app.get('/api/counts/:countId/delegations', async (req, res) => {
    const p: Principal = res.locals.principal;
    const { countId } = req.params;
    await inTransaction(pool, async db => {
      if (!permits('delegate', await countFacts(db, p, countId, await current(req, p, db)))) { res.sendStatus(403); return; }
      const { rows: [count] } = await db.query('SELECT status FROM shared_count WHERE tenant_id=$1 AND count_id=$2', [p.tenantId, countId]);
      if (!count) { res.sendStatus(404); return; }
      const { rows: delegations } = await db.query(`SELECT 'reviewer' AS role, actor AS "userId", enabled FROM count_reviewer
          WHERE tenant_id=$1 AND count_id=$2
        UNION ALL SELECT 'resolver', actor, enabled FROM conflict_resolver WHERE tenant_id=$1 AND count_id=$2
        ORDER BY role, "userId"`, [p.tenantId, countId]);
      const { rows: history } = await db.query(`SELECT role, actor AS "userId", enabled, source, changed_by AS "changedBy",
          to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
        FROM delegation_event WHERE tenant_id=$1 AND count_id=$2 ORDER BY id`, [p.tenantId, countId]);
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      res.json({ countId, status: count.status, delegations, history });
    }, ' ISOLATION LEVEL REPEATABLE READ');
  });

  // Submit, Return and Approve (I4): one transition on the exact revision the actor reviewed. Every decided
  // outcome, including a refusal, settles a receipt, so a retry under the same ID replays it (I3).
  for (const kind of ['submit', 'return', 'approve'] as const satisfies readonly TransitionKind[]) {
    app.post(`/api/counts/:countId/${kind}`, async (req, res) => {
      const { countId } = req.params;
      const { revision, reason } = req.body ?? {};
      if (!nonblank(countId, 128) || !Number.isSafeInteger(revision) || revision < 1 || (kind === 'return'
        ? typeof reason !== 'string' || reason.length > 512 || reason.includes('\0') : reason !== undefined)) {
        res.sendStatus(400); return;
      }
      await runCommand(req, res, kind, countId, [revision, kind === 'return' ? reason : null], async (db, p) => {
        const { rows: [count] } = await db.query('SELECT status, revision, is_open FROM shared_count WHERE tenant_id=$1 AND count_id=$2',
          [p.tenantId, countId]);
        if (!count) return { refuse: 404 };
        const decision = decideTransition(kind, { status: count.status, revision: count.revision, isOpen: count.is_open },
          { revision, reason }, await lineFacts(db, p.tenantId, countId));
        if (!decision.ok) return { status: 409, outcome: { disposition: decision.disposition,
          ...(decision.blockers ? { blockers: decision.blockers } : {}), status: count.status, revision: count.revision } };
        // Submit and Approve close the count through the unchanged H3 fence; Return reopens it, and the
        // fence stamp from Submit keeps refusing grants from sessions that began before it (decision 3).
        await db.query(`UPDATE shared_count SET status=$3, revision=$4, is_open=$5, return_reason=$6 WHERE tenant_id=$1 AND count_id=$2`,
          [p.tenantId, countId, decision.to, decision.revision, decision.isOpen, decision.reason]);
        await db.query(`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision,reason)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [p.tenantId, countId, p.userId, req.body.operationId, kind, decision.from, decision.to, decision.revision, decision.reason]);
        return { status: 200, outcome: { disposition: decision.to, status: decision.to, revision: decision.revision,
          ...(decision.reason ? { reason: decision.reason } : {}) } };
      });
    });
  }

  // The state a paused private draft reopens against (SPEC "Resuming a private workflow"). Read only: the
  // draft itself never leaves the device. Only a counter assigned to this line may ask, after current
  // access checks; a recovery principal stays limited to its verified item (I6).
  app.get('/api/paused', async (req, res) => {
    const p: Principal = res.locals.principal;
    const { itemId } = req.query;
    if (!nonblank(itemId, 128)) { res.sendStatus(400); return; }
    await inTransaction(pool, async db => {
      const { rows: [line] } = await db.query(`SELECT r.count_id AS "countId", coalesce(c.name,c.count_id) AS "countName", c.status,
          c.revision AS "countRevision", c.return_reason AS "returnReason", c.invalidated_at, i.item, i.shelf,
          i.expected_quantity AS expected, i.frozen_pack_size AS "packSize", r.quantity AS official,
          i.revision + r.version_offset AS "itemRevision"
        FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
        JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id JOIN stocktake_item i ON i.id=r.item_id
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND a.item_id=$3 AND a.assignment_active AND a.can_count`, [p.tenantId, p.userId, itemId]);
      if (!line) { res.sendStatus(404); return; }
      const facts = await countFacts(db, p, line.countId, await current(req, p, db));
      if (!permits('read-count', facts)) { res.sendStatus(403); return; }
      const { invalidated_at: fence, ...state } = line;
      const signInRequired = line.status === 'returned' && Boolean(fence) && p.authenticatedAt <= fence.getTime();
      const actions = (['submit', 'return', 'approve'] as const).filter(name => permits(name, facts));
      res.json({ ...state, itemId, actions, signInRequired, scope: JSON.stringify([p.tenantId, p.userId]), lease: lease(req, p) });
    }, ' ISOLATION LEVEL REPEATABLE READ');
  });

  // The immutable final report of an approved count with its audit. H5 decision 6: the lines come from the
  // tenant's write-once snapshot taken at approval (db/010), never from shared line data read now.
  app.get('/api/counts/:countId/report', async (req, res) => {
    const p: Principal = res.locals.principal;
    const { countId } = req.params;
    await inTransaction(pool, async db => {
      const facts = await countFacts(db, p, countId, await current(req, p, db));
      if (!permits('read-count', facts)) { res.sendStatus(403); return; }
      const { rows: [count] } = await db.query(`SELECT count_id AS "countId", coalesce(name,count_id) AS name, status, revision
        FROM shared_count WHERE tenant_id=$1 AND count_id=$2`, [p.tenantId, countId]);
      if (!count) { res.sendStatus(404); return; }
      if (count.status !== 'approved') { res.status(409).json({ disposition: 'not-approved', status: count.status }); return; }
      const { rows: [snapshot] } = await db.query(`SELECT name, revision, approved_by AS "approvedBy",
          to_char(approved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "approvedAt", line_count AS "lineCount",
          lines_digest AS digest, lines_digest = approved_lines_digest(tenant_id, count_id) AS intact
        FROM approved_report WHERE tenant_id=$1 AND count_id=$2`, [p.tenantId, countId]);
      // A missing or altered snapshot is never replaced by live data: the report is unavailable.
      if (!snapshot?.intact) { res.status(409).json({ disposition: 'report-unavailable' }); return; }
      const everything = facts.coordinator || facts.reviewer;
      const { rows: lines } = await db.query(`SELECT s.item_id AS "itemId", s.item, s.shelf, s.expected, s.pack_size AS "packSize",
          s.official, s.official - s.expected AS variance, s.reason, s.recorded_by AS "recordedBy"
        FROM approved_report_line s
        WHERE s.tenant_id=$1 AND s.count_id=$2 AND ($4 OR EXISTS (SELECT 1 FROM count_assignment a WHERE a.tenant_id=s.tenant_id
          AND a.item_id=s.item_id AND a.user_id=$3 AND a.assignment_active AND a.can_count))
        ORDER BY s.shelf, s.item, s.item_id`, [p.tenantId, countId, p.userId, everything]);
      const { rows: audit } = await db.query(`SELECT kind, actor, from_status AS "from", to_status AS "to", revision, reason,
          to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
        FROM count_transition WHERE tenant_id=$1 AND count_id=$2 ORDER BY id`, [p.tenantId, countId]);
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      const { intact: _, ...sealed } = snapshot;
      res.json({ ...count, name: snapshot.name, revision: snapshot.revision, lines, audit, snapshot: sealed });
    }, ' ISOLATION LEVEL REPEATABLE READ');
  });

  // An original actor reads a count command receipt while still authorized for that count.
  // A missing receipt is reported as unknown, never as a failure.
  app.get('/api/count-commands/:operationId', async (req, res) => {
    const p: Principal = res.locals.principal;
    await inTransaction(pool, async db => {
      const { rows: [receipt] } = await db.query(`SELECT kind, count_id, outcome FROM count_command
        WHERE tenant_id=$1 AND actor=$2 AND operation_id=$3 AND available_until>clock_timestamp() FOR SHARE`,
        [p.tenantId, p.userId, req.params.operationId]);
      const facts = receipt && await countFacts(db, p, receipt.count_id, true);
      const visible = facts && (permits('read-count', facts) || permits(action[receipt.kind as CommandKind], facts));
      if (!await current(req, p, db)) { res.sendStatus(403); return; }
      if (!visible) { res.status(404).json({ disposition: 'unknown' }); return; }
      res.json(receipt.outcome);
    });
  });
}
