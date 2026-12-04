// H5-01 session registry, sign-out and revocation (FR-09, AC-09; approved H5 decision 4).
// Every authenticated request registers or checks its session. Every write re-checks it at commit
// under a shared per-user lock; sign-out and revocation take that lock exclusively, so a write either
// commits before the session ends or is refused (I-H5-2). Nothing here is ever deleted (D-05).
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import type { Principal } from './app.js';
import { availableUntil, classify, fingerprint, wellFormed, type Grant } from './commands.js';

type Db = Pool | PoolClient;
const userText = (value: unknown): value is string =>
  typeof value === 'string' && value !== '' && value.length <= 128 && !value.includes('\0');

// The registry stores a hash of the authenticator's session identifier, never a secret. An
// authenticator without one (the physical fixture) is identified by tenant, user and sign-in time,
// the same identity sameSession() compares.
export function sessionKey(p: Principal): string {
  const id = p.sessionId ? ['id', p.sessionId] : ['principal', p.tenantId, p.userId, p.authenticatedAt];
  return createHash('sha256').update(JSON.stringify(id)).digest('hex');
}

const userLock = (tenantId: string, userId: string) => JSON.stringify(['session-user', tenantId, userId]);

// A session is live when it is not ended and began after the user's revocation watermark.
const liveSql = `SELECT 1 FROM auth_session s
  LEFT JOIN session_revocation v ON v.tenant_id = s.tenant_id AND v.user_id = s.user_id
  WHERE s.session_key = $1 AND s.tenant_id = $2 AND s.user_id = $3 AND s.authenticated_at = $4
    AND s.ended_at IS NULL AND (v.revoked_through IS NULL OR s.authenticated_at > v.revoked_through)`;

// Called once per authenticated request, outside any transaction. A session first seen after its
// user was revoked is recorded as ended.
export async function admit(pool: Pool, p: Principal): Promise<boolean> {
  const key = sessionKey(p);
  await pool.query(`INSERT INTO auth_session
      (session_key, tenant_id, user_id, authenticated_at, first_seen, ended_at, end_reason, ended_by)
    SELECT $1::text, $2::text, $3::text, $4::bigint, $5::bigint, CASE WHEN revoked THEN $5::bigint END,
      CASE WHEN revoked THEN 'revoked' END, CASE WHEN revoked THEN 'revocation-watermark' END
    FROM (SELECT EXISTS (SELECT 1 FROM session_revocation WHERE tenant_id = $2::text AND user_id = $3::text
      AND revoked_through >= $4::bigint) AS revoked) AS r
    ON CONFLICT (session_key) DO NOTHING`, [key, p.tenantId, p.userId, p.authenticatedAt, Date.now()]);
  return (await pool.query(liveSql, [key, p.tenantId, p.userId, p.authenticatedAt])).rowCount === 1;
}

// The commit-time check. Inside a transaction the shared lock is held until COMMIT or ROLLBACK.
export async function live(db: Db, p: Principal): Promise<boolean> {
  await db.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [userLock(p.tenantId, p.userId)]);
  return (await db.query(liveSql, [sessionKey(p), p.tenantId, p.userId, p.authenticatedAt])).rowCount === 1;
}

async function secret(db: Db): Promise<string> {
  return (await db.query('SELECT secret FROM command_authority WHERE singleton')).rows[0].secret;
}
// Five elements with 'session' third: never equal to a count grant ('count' third) or an item grant (four).
function signature(key: string, p: Principal, issued: number) {
  return createHmac('sha256', key).update(JSON.stringify([p.tenantId, p.userId, 'session', '-', issued])).digest('hex');
}
export async function sessionGrant(db: Db, p: Principal): Promise<Grant> {
  const issued = p.authenticatedAt;
  return { issued, signature: signature(await secret(db), p, issued) };
}
async function verifySessionGrant(db: Db, p: Principal, operationId: unknown, grant: unknown): Promise<boolean> {
  if (!wellFormed(operationId, grant)) return false;
  const expected = signature(await secret(db), p, grant.issued);
  return timingSafeEqual(Buffer.from(expected), Buffer.from(grant.signature));
}

type Settled = { outcome: Record<string, unknown> } | { refuse: number };
type Current = (request: Request, principal: Principal, db?: PoolClient) => Promise<boolean>;

export function registerSessions(app: Express, pool: Pool, current: Current) {
  async function runSessionCommand(req: Request, res: Response, kind: 'sign-out' | 'revoke', target: string,
    payload: unknown[], execute: (db: PoolClient, p: Principal) => Promise<Settled>) {
    const p: Principal = res.locals.principal;
    const { operationId, grant } = req.body ?? {};
    if (p.recoveryItem || !await verifySessionGrant(pool, p, operationId, grant)) { res.sendStatus(403); return; }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [JSON.stringify(['session-command', p.tenantId, p.userId, operationId])]);
      // Exclusive per-user locks, in a fixed order, so writes of those users finish first or are refused.
      for (const user of [...new Set([p.userId, target])].sort()) {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [userLock(p.tenantId, user)]);
      }
      if (!await current(req, p, db)) { res.sendStatus(401); return; }
      const print = fingerprint([kind, target, ...payload, grant.issued, grant.signature]);
      const { rows: [prior] } = await db.query(`SELECT fingerprint, outcome FROM session_command
        WHERE tenant_id = $1 AND actor = $2 AND operation_id = $3 AND available_until > clock_timestamp()`,
        [p.tenantId, p.userId, operationId]);
      const decision = classify(prior, print, grant.issued, Date.now());
      if (decision.kind === 'mismatch') { res.status(409).json({ disposition: 'payload-mismatch', operationId }); return; }
      if (decision.kind === 'replay') { res.status(200).json(decision.outcome); return; }
      if (decision.kind === 'expired') { res.status(410).json({ disposition: 'expired', operationId }); return; }
      const settled = await execute(db, p);
      if ('refuse' in settled) { res.sendStatus(settled.refuse); return; }
      const outcome = { ...settled.outcome, operationId, kind };
      await db.query(`INSERT INTO session_command (tenant_id, actor, operation_id, kind, fingerprint, outcome, available_until)
        VALUES ($1, $2, $3, $4, $5, $6, $7)`, [p.tenantId, p.userId, operationId, kind, print, outcome, availableUntil(grant.issued)]);
      await db.query('COMMIT');
      res.status(200).json(outcome);
    } finally {
      try { await db.query('ROLLBACK'); } finally { db.release(); }
    }
  }

  app.get('/api/session/grant', async (req, res) => {
    const p: Principal = res.locals.principal;
    if (p.recoveryItem) { res.sendStatus(403); return; }
    const grant = await sessionGrant(pool, p);
    if (!await current(req, p)) { res.sendStatus(401); return; }
    res.json({ grant });
  });

  // Ends the caller's own session. Local work on the device is kept and locked (D-05 as approved).
  app.post('/api/session/sign-out', async (req, res) => {
    const p: Principal = res.locals.principal;
    const key = sessionKey(p);
    await runSessionCommand(req, res, 'sign-out', p.userId, [key], async (db, actor) => {
      const ended = await db.query(`UPDATE auth_session SET ended_at = $2, end_reason = 'sign-out', ended_by = $3,
          end_operation = $4 WHERE session_key = $1 AND ended_at IS NULL`, [key, Date.now(), actor.userId, req.body.operationId]);
      return ended.rowCount === 1 ? { outcome: { disposition: 'signed-out' } } : { refuse: 401 };
    });
  });

  // A Coordinator ends every session of a user in its own tenant that began up to now, including
  // sessions the registry has not yet seen. Later sign-ins are new sessions under current authorization.
  app.post('/api/sessions/revoke', async (req, res) => {
    const { userId } = req.body ?? {};
    if (!userText(userId)) { res.sendStatus(400); return; }
    await runSessionCommand(req, res, 'revoke', userId, [], async (db, actor) => {
      const { rowCount: coordinator } = await db.query(`SELECT 1 FROM count_coordinator
        WHERE tenant_id = $1 AND actor = $2 AND enabled FOR SHARE`, [actor.tenantId, actor.userId]);
      if (!coordinator) return { refuse: 403 };
      const now = Date.now();
      await db.query(`INSERT INTO session_revocation (tenant_id, user_id, revoked_through) VALUES ($1, $2, $3)
        ON CONFLICT (tenant_id, user_id) DO UPDATE SET revoked_through = GREATEST(session_revocation.revoked_through, EXCLUDED.revoked_through)`,
        [actor.tenantId, userId, now]);
      const { rowCount } = await db.query(`UPDATE auth_session SET ended_at = $3, end_reason = 'revoked', ended_by = $4,
          end_operation = $5 WHERE tenant_id = $1 AND user_id = $2 AND ended_at IS NULL AND authenticated_at <= $3`,
        [actor.tenantId, userId, now, actor.userId, req.body.operationId]);
      return { outcome: { disposition: 'revoked', userId, revokedThrough: now, sessionsEnded: rowCount } };
    });
  });
}
