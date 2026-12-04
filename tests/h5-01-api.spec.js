import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders, fixtureHeaders } from './fixture-auth.mjs';

// H5-01 · FR-09, NFR-04 · AC-09, AC-14 · the role and tenant API matrix (tests/h5-matrix.mjs).
// Only H5 fixture users are signed out, revoked or downgraded here, so no H1-H4 session changes.
const origin = 'http://127.0.0.1:4173';
let db;
test.beforeAll(() => { db = new pg.Pool({ connectionString: process.env.DATABASE_URL }); });
test.afterAll(async () => { await db.end(); });

async function json(response) {
  const text = await response.text();
  return { status: response.status(), body: text && /json/.test(response.headers()['content-type'] ?? '') ? JSON.parse(text) : text };
}
async function client(playwright, headers) {
  return playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: headers });
}
// A fresh fixture sign-in: a new session for that actor. The previous session of the actor stops working.
async function signIn(playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return client(playwright, await response.json());
}
const get = async (c, url) => json(await c.get(url));
const post = async (c, url, data) => json(await c.post(url, { data }));
const operation = grant => grant.signature + '.' + randomUUID();
const sessionGrant = async c => (await get(c, '/api/session/grant')).body.grant;
const countGrant = async (c, countId) => (await get(c, `/api/counts/${countId}/grant`)).body.grant;

async function signOut(c, operationId) {
  const grant = await sessionGrant(c);
  const body = { grant, operationId: operationId ?? operation(grant) };
  return { body, result: await post(c, '/api/session/sign-out', body) };
}
async function revoke(c, userId) {
  const grant = await sessionGrant(c);
  const body = { userId, grant, operationId: operation(grant) };
  return { body, result: await post(c, '/api/sessions/revoke', body) };
}
async function sessions(tenantId, userId) {
  const { rows } = await db.query(`SELECT end_reason AS reason, ended_by AS by FROM auth_session
    WHERE tenant_id=$1 AND user_id=$2 ORDER BY first_seen, session_key`, [tenantId, userId]);
  return rows;
}
const receipts = async (tenantId, actor) => Number((await db.query(
  'SELECT count(*) FROM session_command WHERE tenant_id=$1 AND actor=$2', [tenantId, actor])).rows[0].count);

// A count with one line assigned to h5-counter, created through the H4 Coordinator commands.
async function assignedLine(playwright) {
  const coordinator = await client(playwright, fixtureHeaders('coordinator'));
  const countId = randomUUID();
  let grant = await countGrant(coordinator, countId);
  expect((await post(coordinator, '/api/counts', { countId, name: 'H5 ' + countId.slice(0, 8), items: ['north-bibs'],
    grant, operationId: operation(grant) })).status).toBe(200);
  grant = await countGrant(coordinator, countId);
  const itemId = countId + '/north-bibs';
  expect((await post(coordinator, `/api/counts/${countId}/assignments`,
    { assignments: [{ itemId, userId: 'h5-counter' }], grant, operationId: operation(grant) })).status).toBe(200);
  return { countId, itemId };
}
async function prepareRecording(c, itemId, loose) {
  const item = await get(c, '/api/item?itemId=' + encodeURIComponent(itemId));
  expect(item.status).toBe(200);
  const { grant } = (await get(c, '/api/record-grant?itemId=' + encodeURIComponent(itemId))).body;
  return { itemId, baseRevision: item.body.revision, grant, operationId: operation(grant), mode: 'units', cartons: '', loose };
}
const userLock = (tenantId, userId) => JSON.stringify(['session-user', tenantId, userId]);
const effects = async itemId => Number((await db.query(
  `SELECT count(*) FROM record_event WHERE item_id=$1`, [itemId])).rows[0].count);

test('H5-01 A11: sign-out ends only that session, with one receipt, and the session never returns', async ({ playwright }) => {
  const device = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5device');
  expect((await get(device, '/api/counts')).status).toBe(200);
  expect((await get(other, '/api/counts')).status).toBe(200);
  const before = await receipts('north', 'h5-counter');

  const { body, result } = await signOut(device);
  expect(result).toEqual({ status: 200, body: { disposition: 'signed-out', operationId: body.operationId, kind: 'sign-out' } });
  // Every route refuses the ended session; the user's other device is unaffected.
  for (const url of ['/api/counts', '/api/item', '/api/checkpoints', '/api/session/grant']) {
    expect((await get(device, url)).status, url).toBe(401);
  }
  expect((await get(other, '/api/counts')).status).toBe(200);
  // An identical retry from the ended session cannot authenticate; from another session it is a changed command.
  expect((await post(device, '/api/session/sign-out', body)).status).toBe(401);
  expect((await post(other, '/api/session/sign-out', body)).body).toEqual({ disposition: 'payload-mismatch', operationId: body.operationId });
  expect(await receipts('north', 'h5-counter')).toBe(before + 1);
  expect((await sessions('north', 'h5-counter')).filter(row => row.reason === 'sign-out').length).toBeGreaterThanOrEqual(1);
  // The record of an ended session is final and retained (D-05).
  await expect(db.query(`UPDATE auth_session SET ended_at=NULL, end_reason=NULL, ended_by=NULL
    WHERE tenant_id='north' AND user_id='h5-counter' AND end_reason='sign-out'`)).rejects.toThrow(/final/);
  await expect(db.query(`DELETE FROM auth_session WHERE tenant_id='north' AND user_id='h5-counter'`)).rejects.toThrow(/retained/);
  for (const table of ['auth_session', 'session_revocation']) {
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await expect(c.query(`TRUNCATE ${table}`)).rejects.toThrow(/retained/);
    } finally {
      await c.query('ROLLBACK');
      c.release();
    }
  }
});

test('H5-01 A10, A3, A4: a Coordinator revokes every session of a user in its own tenant only', async ({ playwright }) => {
  const device = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5device');
  const south = await signIn(playwright, 'h5south');
  for (const c of [device, other, south]) expect((await get(c, '/api/counts')).status).toBe(200);
  const coordinator = await signIn(playwright, 'h5coordinator');
  const before = await receipts('north', 'h5-coordinator');

  const { body, result } = await revoke(coordinator, 'h5-counter');
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ disposition: 'revoked', userId: 'h5-counter', kind: 'revoke', operationId: body.operationId });
  expect(result.body.sessionsEnded).toBeGreaterThanOrEqual(2);
  expect((await get(device, '/api/counts')).status).toBe(401);
  expect((await get(other, '/api/counts')).status).toBe(401);
  // A3: the same user ID in another tenant keeps its session.
  expect((await get(south, '/api/counts')).status).toBe(200);
  // I3: an identical retry replays the receipt and ends nothing more; a changed payload is refused.
  expect(await post(coordinator, '/api/sessions/revoke', body)).toEqual(result);
  expect((await post(coordinator, '/api/sessions/revoke', { ...body, userId: 'h5-other' })).body)
    .toEqual({ disposition: 'payload-mismatch', operationId: body.operationId });
  expect(await receipts('north', 'h5-coordinator')).toBe(before + 1);
  // A later sign-in is a new session, admitted under current authorization.
  expect((await get(await signIn(playwright, 'h5counter'), '/api/counts')).status).toBe(200);
});

test('H5-01 A2, A4, A9: only an enabled Coordinator may revoke, and a refusal has no effect', async ({ playwright }) => {
  const target = await signIn(playwright, 'h5other');
  expect((await get(target, '/api/counts')).status).toBe(200);
  const watermark = async () => (await db.query(`SELECT count(*)::int AS n FROM session_revocation
    WHERE tenant_id='north' AND user_id='h5-other'`)).rows[0].n;
  const before = await watermark();
  for (const [actor, userId] of [['h5counter', 'h5-counter'], ['h5reviewer', 'h5-reviewer']]) {
    const c = await signIn(playwright, actor);
    const prior = await receipts('north', userId);
    expect((await revoke(c, 'h5-other')).result.status, actor).toBe(403);
    expect(await receipts('north', userId)).toBe(prior);
  }
  // A Coordinator of another tenant ends nothing in this tenant.
  const southCoordinator = await signIn(playwright, 'h5southCoordinator');
  expect((await revoke(southCoordinator, 'h5-other')).result.status).toBe(200);
  expect((await get(target, '/api/counts')).status).toBe(200);
  expect(await watermark()).toBe(before);
  // Malformed requests and grants of another user are refused before any effect.
  const coordinator = await signIn(playwright, 'h5coordinator');
  const grant = await sessionGrant(coordinator);
  expect((await post(coordinator, '/api/sessions/revoke', { userId: '', grant, operationId: operation(grant) })).status).toBe(400);
  const foreign = await sessionGrant(target);
  expect((await post(coordinator, '/api/sessions/revoke', { userId: 'h5-other', grant: foreign, operationId: operation(foreign) })).status).toBe(403);
  expect((await get(target, '/api/counts')).status).toBe(200);
});

test('H5-01 A10: a revocation also ends a session the service has not yet seen', async ({ playwright }) => {
  const unseen = await signIn(playwright, 'h5other');
  const coordinator = await signIn(playwright, 'h5coordinator');
  expect((await revoke(coordinator, 'h5-other')).result.status).toBe(200);
  expect((await get(unseen, '/api/counts')).status).toBe(401);
  const rows = await sessions('north', 'h5-other');
  expect(rows.at(-1)).toEqual({ reason: 'revoked', by: 'revocation-watermark' });
  await expect(db.query(`UPDATE session_revocation SET revoked_through=0 WHERE tenant_id='north' AND user_id='h5-other'`))
    .rejects.toThrow(/forward/);
});

test('H5-01 A10 I-H5-2: a write in flight when the session ends is refused at commit with no effect', async ({ playwright }) => {
  const { itemId } = await assignedLine(playwright);
  const device = await signIn(playwright, 'h5counter');
  const command = await prepareRecording(device, itemId, '7');
  // Hold the user's session lock as sign-out and revocation do, then send the write.
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [userLock('north', 'h5-counter')]);
    const pending = post(device, '/api/recordings', command);
    await new Promise(resolve => setTimeout(resolve, 500));
    // The session ends while the write waits at its commit-time check.
    await holder.query(`UPDATE auth_session SET ended_at=$1, end_reason='revoked', ended_by='h5-test'
      WHERE tenant_id='north' AND user_id='h5-counter' AND ended_at IS NULL`, [Date.now()]);
    await holder.query('COMMIT');
    expect((await pending).status).toBe(403);
  } finally {
    holder.release();
  }
  expect(await effects(itemId)).toBe(0);
  expect(Number((await db.query('SELECT count(*) FROM command_outcome WHERE operation_id=$1', [command.operationId])).rows[0].count)).toBe(0);
});

test('H5-01 I-H5-2: sign-out waits for a write that already holds its commit-time check', async ({ playwright }) => {
  const device = await signIn(playwright, 'h5counter');
  expect((await get(device, '/api/counts')).status).toBe(200);
  const grant = await sessionGrant(device);
  const writer = await db.connect();
  try {
    await writer.query('BEGIN');
    await writer.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [userLock('north', 'h5-counter')]);
    let settled = false;
    const pending = post(device, '/api/session/sign-out', { grant, operationId: operation(grant) }).finally(() => { settled = true; });
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    await writer.query('COMMIT');
    expect((await pending).body.disposition).toBe('signed-out');
  } finally {
    writer.release();
  }
});
