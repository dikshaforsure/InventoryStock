import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders, fixtureHeaders } from './fixture-auth.mjs';

// H5-01 · FR-09, NFR-04 · AC-09, AC-14 · the role and tenant API matrix (tests/h5-matrix.mjs).
// Only H5 fixture users are signed out, revoked or downgraded here, so no H1-H4 session changes.
const origin = 'http://127.0.0.1:4173';
let db;
// The H5 Coordinators are fixture roles this file creates, as H4-02 delegates its Reviewers, so the seeded
// role set that H4 asserts stays unchanged.
test.beforeAll(async () => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h5-coordinator'),('south','h5-coordinator')
    ON CONFLICT DO NOTHING`);
});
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
  // Review S-2 of 5b2f4e4: an identical retry, from the ended session or from another session of the user,
  // is answered with the same receipt (never a bare 401), and nothing more is ended or recorded.
  expect(await post(device, '/api/session/sign-out', body)).toEqual(result);
  expect(await post(other, '/api/session/sign-out', body)).toEqual(result);
  expect((await get(other, '/api/counts')).status).toBe(200);
  // The ended session still reaches nothing else. A new sign-out from it is told only that it has ended.
  const again = operation(body.grant);
  expect(await post(device, '/api/session/sign-out', { ...body, operationId: again })).toEqual({ status: 200,
    body: { disposition: 'already-ended', operationId: again, kind: 'sign-out' } });
  expect((await post(device, '/api/sessions/revoke', { userId: 'h5-counter', ...body })).status).toBe(401);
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

test('H5-01 review S-1: a sign-out grant names its session, so a later session ends the earlier one, never itself', async ({ playwright }) => {
  const first = await signIn(playwright, 'h5counter');
  expect((await get(first, '/api/counts')).status).toBe(200);
  const grant = await sessionGrant(first);
  const firstKey = grant.session;
  expect(firstKey).toMatch(/^[0-9a-f]{64}$/);
  // The user signs in again before the first sign-out reached the server.
  const second = await signIn(playwright, 'h5counter');
  expect((await get(second, '/api/counts')).status).toBe(200);
  const own = await sessionGrant(second);
  expect(own.session).not.toBe(firstKey);
  const before = await receipts('north', 'h5-counter');
  // A grant whose named session was changed, or a grant of another user, is refused with no effect.
  expect((await post(second, '/api/session/sign-out', { grant: { ...grant, session: own.session }, operationId: operation(grant) })).status).toBe(403);
  const foreign = await sessionGrant(await signIn(playwright, 'h5other'));
  expect((await post(second, '/api/session/sign-out', { grant: foreign, operationId: operation(foreign) })).status).toBe(403);
  // Revocation accepts only a grant of the presenting session.
  expect((await post(second, '/api/sessions/revoke', { userId: 'h5-other', grant, operationId: operation(grant) })).status).toBe(403);
  expect(await receipts('north', 'h5-counter')).toBe(before);
  // The pending sign-out of the first session, sent by the second, ends the first session only.
  const body = { grant, operationId: operation(grant) };
  const result = await post(second, '/api/session/sign-out', body);
  expect(result).toEqual({ status: 200, body: { disposition: 'signed-out', operationId: body.operationId, kind: 'sign-out' } });
  const rows = (await db.query(`SELECT session_key, end_reason FROM auth_session WHERE session_key = ANY($1)`, [[firstKey, own.session]])).rows;
  expect(Object.fromEntries(rows.map(row => [row.session_key, row.end_reason]))).toEqual({ [firstKey]: 'sign-out', [own.session]: null });
  expect((await get(second, '/api/counts')).status).toBe(200);
  // Sent again, it is the same receipt.
  expect(await post(second, '/api/session/sign-out', body)).toEqual(result);
  expect(await receipts('north', 'h5-counter')).toBe(before + 1);
});

test('H5-01 review S-2: an ended session learns only that its own sign-out is settled; another account’s refusal settles nothing', async ({ playwright }) => {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const device = await signIn(playwright, 'h5counter');
  expect((await get(device, '/api/counts')).status).toBe(200);
  const grant = await sessionGrant(device);
  const body = { grant, operationId: operation(grant) };
  // Another account presenting this account's sign-out (its scope named) is refused, and nothing ends.
  const otherAccount = await signIn(playwright, 'h5other');
  const scope = JSON.stringify(['north', 'h5-counter']);
  expect((await json(await otherAccount.post('/api/session/sign-out', { headers: { 'x-spectov-scope': scope }, data: body }))).status).toBe(401);
  expect((await json(await otherAccount.post('/api/session/sign-out', { data: body }))).status).toBe(403);
  expect((await db.query(`SELECT ended_at FROM auth_session WHERE session_key=$1`, [grant.session])).rows[0].ended_at).toBeNull();
  // The session is revoked before its sign-out arrives: the sign-out is confirmed as already ended,
  // without a receipt and without any change.
  const revokeGrant = await sessionGrant(coordinator);
  expect((await post(coordinator, '/api/sessions/revoke', { userId: 'h5-counter', grant: revokeGrant, operationId: operation(revokeGrant) })).status).toBe(200);
  const before = await receipts('north', 'h5-counter');
  expect(await post(device, '/api/session/sign-out', body)).toEqual({ status: 200,
    body: { disposition: 'already-ended', operationId: body.operationId, kind: 'sign-out' } });
  expect(await receipts('north', 'h5-counter')).toBe(before);
  // An ended session cannot use a grant of another session to learn anything.
  const later = await signIn(playwright, 'h5device');
  const laterGrant = await sessionGrant(later);
  expect((await post(device, '/api/session/sign-out', { grant: laterGrant, operationId: operation(laterGrant) })).status).toBe(401);
  expect((await get(device, '/api/session/grant')).status).toBe(401);
});

// ---- Slice 2: the role and tenant matrix over a fixture world -------------------------------------
// A north count with two lines: Training bibs for h5-counter, Training cones for h5-other (a co-counter).
// h5-counter records its line, then saves a private draft of the current revision carrying a unique reason.
const marker = 'h5-private-draft-' + randomUUID();
async function world(playwright) {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  let grant = await countGrant(coordinator, countId);
  const create = { countId, name: 'H5 matrix ' + countId.slice(0, 8), items: ['north-bibs', 'north-cones'], grant, operationId: operation(grant) };
  expect((await post(coordinator, '/api/counts', create)).status).toBe(200);
  const bibs = countId + '/north-bibs';
  const cones = countId + '/north-cones';
  grant = await countGrant(coordinator, countId);
  expect((await post(coordinator, `/api/counts/${countId}/assignments`, { assignments: [{ itemId: bibs, userId: 'h5-counter' },
    { itemId: cones, userId: 'h5-other' }], grant, operationId: operation(grant) })).status).toBe(200);
  const counter = await signIn(playwright, 'h5counter');
  const recording = await prepareRecording(counter, bibs, '9');
  expect((await post(counter, '/api/recordings', recording)).body.disposition).toBe('recorded');
  const item = await get(counter, '/api/item?itemId=' + encodeURIComponent(bibs));
  expect(item.status).toBe(200);
  const { receipt } = (await post(counter, '/api/item-ack', { itemId: bibs, itemVersion: item.body.revision })).body;
  const source = randomUUID();
  const checkpoint = { schemaVersion: 4, itemId: bibs, itemVersion: item.body.revision, source, generation: 1, mode: 'units',
    cartons: '', loose: '8', focus: null, parent: null, reason: marker };
  const saved = await json(await counter.put('/api/checkpoints', { data: { checkpoint, receipt } }));
  expect(saved).toEqual({ status: 200, body: { source, generation: 1 } });
  return { coordinator, counter, countId, bibs, cones, source, receipt, checkpoint, recording, createOperation: create.operationId };
}
// Every private resource of h5-counter, as another principal would ask for it directly. The create
// receipt belongs to the Coordinator, so only other principals are refused it.
function directReads(w, { coordinator = false } = {}) {
  const bibs = encodeURIComponent(w.bibs);
  return {
    [`/api/checkpoints/${w.source}/1`]: [404],
    [`/api/item?itemId=${bibs}`]: [404],
    [`/api/record-grant?itemId=${bibs}`]: [403],
    [`/api/paused?itemId=${bibs}`]: [404],
    [`/api/operations/${w.recording.operationId}`]: [404],
    ...(coordinator ? {} : { [`/api/count-commands/${w.createOperation}`]: [404] }),
  };
}
async function expectNoLeak(c, w, label, options) {
  for (const [url, statuses] of Object.entries(directReads(w, options))) {
    const result = await get(c, url);
    expect(statuses, `${label} ${url} gave ${result.status}`).toContain(result.status);
    expect(JSON.stringify(result.body), `${label} ${url}`).not.toContain(marker);
  }
  const list = await get(c, '/api/checkpoints');
  expect(list.status).toBe(200);
  expect(JSON.stringify(list.body)).not.toContain(w.source);
}
async function expectNoWrite(c, w, label) {
  const before = await effects(w.bibs);
  expect((await post(c, '/api/recordings', w.recording)).status, label).toBe(403);
  expect((await post(c, '/api/item-ack', { itemId: w.bibs, itemVersion: w.checkpoint.itemVersion })).status, label).toBe(409);
  const forged = { ...w.checkpoint, source: randomUUID(), loose: '1' };
  expect((await json(await c.put('/api/checkpoints', { data: { checkpoint: forged, receipt: w.receipt } }))).status, label).toBe(409);
  expect(await effects(w.bibs)).toBe(before);
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM checkpoint_generation WHERE source=$1`, [forged.source]);
  expect(rows[0].n).toBe(0);
}

test('H5-01 A2, A12: another user in the same tenant reads and writes none of a counter’s private work', async ({ playwright }) => {
  const w = await world(playwright);
  // The original actor reads its own receipt and draft.
  expect((await get(w.counter, `/api/operations/${w.recording.operationId}`)).status).toBe(200);
  expect((await get(w.counter, `/api/checkpoints/${w.source}/1`)).body.reason).toBe(marker);
  // A co-counter of the same count, and a user with no role in it.
  const coCounter = await signIn(playwright, 'h5other');
  const stranger = await signIn(playwright, 'h5reviewer');
  for (const [label, c] of [['co-counter', coCounter], ['stranger', stranger]]) {
    await expectNoLeak(c, w, label);
    await expectNoWrite(c, w, label);
  }
  // The co-counter sees the count but only its own line; the stranger sees no count.
  const sheet = await get(coCounter, `/api/counts/${w.countId}`);
  expect(sheet.body.lines.map(line => line.itemId)).toEqual([w.cones]);
  expect((await get(stranger, `/api/counts/${w.countId}`)).status).toBe(403);
  expect((await get(stranger, `/api/counts/${w.countId}/changes`)).status).toBe(403);
  const changes = await get(coCounter, `/api/counts/${w.countId}/changes`);
  expect(changes.body.rows.map(row => row.itemId)).toEqual([w.cones]);
  expect((await get(coCounter, `/api/counts/${w.countId}/report`)).status).toBe(409);
});

test('H5-01 A3: the same user ID in another tenant reaches nothing in this tenant', async ({ playwright }) => {
  const w = await world(playwright);
  const south = await signIn(playwright, 'h5south');
  await expectNoLeak(south, w, 'south');
  await expectNoWrite(south, w, 'south');
  for (const url of [`/api/counts/${w.countId}`, `/api/counts/${w.countId}/changes`, `/api/counts/${w.countId}/report`,
    `/api/counts/${w.countId}/grant`]) {
    expect((await get(south, url)).status, url).toBe(403);
  }
  expect(JSON.stringify((await get(south, '/api/counts')).body)).not.toContain(w.countId);
  // A north grant cannot be replayed in the south tenant.
  const grant = await countGrant(w.counter, w.countId);
  expect((await post(south, `/api/counts/${w.countId}/submit`, { revision: 1, grant, operationId: operation(grant) })).status).toBe(403);
  // A south Coordinator's commands against the north count have no effect.
  const southCoordinator = await signIn(playwright, 'h5southCoordinator');
  // Refused as unknown in its own tenant; nothing about the north count is revealed.
  expect([403, 404]).toContain((await get(southCoordinator, `/api/counts/${w.countId}`)).status);
  const southGrant = await countGrant(southCoordinator, w.countId);
  expect((await post(southCoordinator, `/api/counts/${w.countId}/assignments`, { assignments: [{ itemId: w.bibs, userId: 'h5-counter' }],
    grant: southGrant, operationId: operation(southGrant) })).status).toBe(404);
  const { rows } = await db.query(`SELECT count(*)::int AS n FROM count_assignment WHERE tenant_id='south' AND item_id=ANY($1)`, [[w.bibs, w.cones]]);
  expect(rows[0].n).toBe(0);
});

test('H5-01 A4: a Coordinator manages the count but never reads a counter’s private draft or receipt', async ({ playwright }) => {
  const w = await world(playwright);
  await expectNoLeak(w.coordinator, w, 'coordinator', { coordinator: true });
  await expectNoWrite(w.coordinator, w, 'coordinator');
  // The Coordinator sees every official line and its assignees, without draft content.
  const sheet = await get(w.coordinator, `/api/counts/${w.countId}`);
  expect(sheet.body.lines.map(line => line.itemId).sort()).toEqual([w.bibs, w.cones].sort());
  expect(JSON.stringify(sheet.body)).not.toContain(marker);
  // The Coordinator's own create receipt stays readable to the Coordinator.
  expect((await get(w.coordinator, `/api/count-commands/${w.createOperation}`)).body.disposition).toBe('created');
});

test('H5-01 A5, I-H5-6: withdrawing an assignment denies the line at once and keeps the draft', async ({ playwright }) => {
  const w = await world(playwright);
  const pending = await prepareRecording(w.counter, w.bibs, '6');
  const submitGrant = await countGrant(w.counter, w.countId);
  const withdraw = active => db.query(`UPDATE count_assignment SET assignment_active=$3 WHERE tenant_id='north' AND user_id=$1 AND item_id=$2`,
    ['h5-counter', w.bibs, active]);
  await withdraw(false);
  try {
    const before = await effects(w.bibs);
    expect((await post(w.counter, '/api/recordings', pending)).status).toBe(403);
    expect((await post(w.counter, `/api/counts/${w.countId}/submit`, { revision: 1, grant: submitGrant, operationId: operation(submitGrant) })).status).toBe(403);
    expect(await effects(w.bibs)).toBe(before);
    // The previously valid checkpoint and receipt grant no current access.
    for (const [url, status] of [[`/api/checkpoints/${w.source}/1`, 404], [`/api/item?itemId=${encodeURIComponent(w.bibs)}`, 404],
      [`/api/record-grant?itemId=${encodeURIComponent(w.bibs)}`, 403], [`/api/paused?itemId=${encodeURIComponent(w.bibs)}`, 404],
      [`/api/counts/${w.countId}`, 403], [`/api/operations/${w.recording.operationId}`, 404]]) {
      expect((await get(w.counter, url)).status, url).toBe(status);
    }
    expect((await json(await w.counter.put('/api/checkpoints', { data: { checkpoint: { ...w.checkpoint, generation: 2 }, receipt: w.receipt } }))).status).toBe(409);
    // Nothing is deleted: the draft is retained for when access returns.
    const { rows } = await db.query(`SELECT state->>'reason' AS reason FROM private_checkpoint WHERE source=$1`, [w.source]);
    expect(rows).toEqual([{ reason: marker }]);
  } finally {
    await withdraw(true);
  }
  expect((await get(w.counter, `/api/checkpoints/${w.source}/1`)).body.reason).toBe(marker);
});

test('H5-01 A8: a disabled Coordinator role refuses setup, assignment and revocation, even with an earlier grant', async ({ playwright }) => {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  const grant = await countGrant(coordinator, countId);
  const sessionGrantBefore = await sessionGrant(coordinator);
  const role = enabled => db.query(`UPDATE count_coordinator SET enabled=$1 WHERE tenant_id='north' AND actor='h5-coordinator'`, [enabled]);
  await role(false);
  try {
    expect((await post(coordinator, '/api/counts', { countId, name: 'Downgraded', items: ['north-bibs'], grant, operationId: operation(grant) })).status).toBe(403);
    expect((await get(coordinator, '/api/setup')).status).toBe(403);
    expect((await get(coordinator, `/api/counts/${randomUUID()}/grant`)).status).toBe(403);
    expect((await post(coordinator, '/api/sessions/revoke', { userId: 'h5-other', grant: sessionGrantBefore,
      operationId: operation(sessionGrantBefore) })).status).toBe(403);
    expect((await db.query('SELECT count(*)::int AS n FROM shared_count WHERE count_id=$1', [countId])).rows[0].n).toBe(0);
  } finally {
    await role(true);
  }
});

test('H5-01 A9: a recovery principal reaches only its one item, never sessions, counts or other lines', async ({ playwright }) => {
  const { createApp } = await import('../dist/server/app.js');
  const { physicalRecovery } = await import('./physical-fixture.mjs');
  const { once } = await import('node:events');
  const w = await world(playwright);
  const principal = { tenantId: 'north', userId: 'h5-counter', authenticatedAt: Date.now() };
  const authenticate = request => request.get('x-enrolled-fixture') === 'h5' ? principal : null;
  const recovery = physicalRecovery(request => request.get('x-recovery-fixture') === 'fresh' ? principal : null);
  const server = createApp(db, authenticate, () => true, recovery.reauthenticate, recovery.beginRecovery, async () => true).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const base = 'http://127.0.0.1:' + server.address().port;
    const enrolled = { 'x-enrolled-fixture': 'h5', 'x-recovery-fixture': 'fresh' };
    const exchanged = await fetch(base + '/api/recovery-exchange?itemId=' + encodeURIComponent(w.bibs), { method: 'POST', headers: enrolled });
    expect(exchanged.status).toBe(200);
    const { recoveryKey } = await exchanged.json();
    const headers = { ...enrolled, 'x-spectov-recovery-key': recoveryKey, 'content-type': 'application/json' };
    const call = async (method, path, body) => (await fetch(base + path, { method, headers, body: body && JSON.stringify(body) })).status;
    expect(await call('GET', '/api/item?itemId=' + encodeURIComponent(w.bibs))).toBe(200);
    expect(await call('GET', '/api/session/grant')).toBe(403);
    const grant = { issued: principal.authenticatedAt, signature: '0'.repeat(64) };
    expect(await call('POST', '/api/session/sign-out', { grant, operationId: operation(grant) })).toBe(403);
    expect(await call('POST', '/api/sessions/revoke', { userId: 'h5-other', grant, operationId: operation(grant) })).toBe(403);
    for (const path of ['/api/counts', '/api/review', `/api/counts/${w.countId}`, `/api/counts/${w.countId}/grant`]) {
      expect(await call('GET', path), path).toBe(403);
    }
    expect(await call('GET', '/api/item?itemId=' + encodeURIComponent(w.cones))).toBe(404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('H5-01 A13: a session past its 24-hour lease is refused on every route', async ({ playwright }) => {
  const control = await playwright.request.newContext({ baseURL: origin });
  const expired = await control.post('/__fixture/recovery-session', { headers: fixtureControlHeaders(), data: { state: 'expired' } });
  expect(expired.status()).toBe(200);
  try {
    const c = await client(playwright, await expired.json());
    for (const url of ['/api/item', '/api/record-grant', '/api/checkpoints', '/api/counts', '/api/session/grant']) {
      expect((await get(c, url)).status, url).toBe(401);
    }
  } finally {
    expect((await control.post('/__fixture/recovery-session', { headers: fixtureControlHeaders(), data: { state: 'valid' } })).status()).toBe(200);
  }
});

test('H5-01 A14: cross-origin and non-JSON requests are refused before they can act, and no CORS is granted', async ({ playwright }) => {
  const device = await signIn(playwright, 'h5counter');
  const grant = await sessionGrant(device);
  const body = { grant, operationId: operation(grant) };
  const attempts = [
    [{ origin: 'http://evil.example' }, 403],
    [{ origin: 'http://localhost:4173' }, 403],
    [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'sec-fetch-site': 'same-site' }, 403],
  ];
  for (const [headers, status] of attempts) {
    const response = await device.post('/api/session/sign-out', { headers, data: body });
    expect(response.status(), JSON.stringify(headers)).toBe(status);
    expect(response.headers()['access-control-allow-origin']).toBeUndefined();
  }
  // A simple cross-site form body is never parsed as a command.
  const form = await device.post('/api/session/sign-out', { headers: { 'content-type': 'text/plain' }, data: JSON.stringify(body) });
  expect(form.status()).toBe(415);
  const urlencoded = await device.post('/api/session/sign-out', { form: { operationId: body.operationId } });
  expect(urlencoded.status()).toBe(415);
  // A preflight is never granted.
  const preflight = await device.fetch('/api/session/sign-out', { method: 'OPTIONS', headers: { origin: 'http://evil.example',
    'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
  expect(preflight.headers()['access-control-allow-origin']).toBeUndefined();
  // None of the refused requests had an effect; the same-origin command still works.
  expect((await get(device, '/api/counts')).status).toBe(200);
  const sameOrigin = await device.post('/api/session/sign-out', { headers: { origin, 'sec-fetch-site': 'same-origin' }, data: body });
  expect((await json(sameOrigin)).body.disposition).toBe('signed-out');
});

// ---- Slice 3: H4 carry-overs ---------------------------------------------------------------------
// A count whose one line (Training bibs, expected 10) is assigned to the given users.
async function sharedLine(playwright, users) {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  let grant = await countGrant(coordinator, countId);
  expect((await post(coordinator, '/api/counts', { countId, name: 'H5 S3 ' + countId.slice(0, 8), items: ['north-bibs'],
    grant, operationId: operation(grant) })).status).toBe(200);
  const itemId = countId + '/north-bibs';
  grant = await countGrant(coordinator, countId);
  expect((await post(coordinator, `/api/counts/${countId}/assignments`, { assignments: users.map(userId => ({ itemId, userId })),
    grant, operationId: operation(grant) })).status).toBe(200);
  return { coordinator, countId, itemId };
}
const delegateReviewer = (countId, actor) => db.query(`INSERT INTO count_reviewer(tenant_id,count_id,actor,delegated_by)
  VALUES ('north',$1,$2,'h5-coordinator') ON CONFLICT DO NOTHING`, [countId, actor]);
async function transition(c, countId, kind, revision, extra = {}) {
  const grant = await countGrant(c, countId);
  return post(c, `/api/counts/${countId}/${kind}`, { revision, ...extra, grant, operationId: operation(grant) });
}
const transitions = async countId => (await db.query(`SELECT kind, actor FROM count_transition WHERE count_id=$1 ORDER BY id`, [countId])).rows;

test('H5-01 A6, decision 1: a submitter or anyone assigned in the count can neither return nor approve it', async ({ playwright }) => {
  const { countId, itemId } = await sharedLine(playwright, ['h5-counter', 'h5-other']);
  const counter = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5other');
  expect((await post(counter, '/api/recordings', { ...(await prepareRecording(counter, itemId, '10')) })).body.disposition).toBe('recorded');
  // h5-other recorded nothing but is assigned; h5-counter recorded and submits; both hold a Reviewer delegation.
  for (const actor of ['h5-other', 'h5-counter', 'h5-reviewer']) await delegateReviewer(countId, actor);
  expect((await transition(counter, countId, 'submit', 1)).body.disposition).toBe('submitted');
  for (const [label, c] of [['assigned, recorded nothing', other], ['submitter', counter]]) {
    expect((await transition(c, countId, 'approve', 2)).status, label).toBe(403);
    expect((await transition(c, countId, 'return', 2, { reason: 'no' })).status, label).toBe(403);
    // Role permissions shown to the client omit review; a counter keeps submit.
    expect((await get(c, `/api/counts/${countId}`)).body.actions, label).toEqual(['submit']);
  }
  // Withdrawing the assignment does not make a former assignee independent: no grant is issued, and a
  // grant taken before the withdrawal is refused at commit.
  const earlier = await countGrant(other, countId);
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE item_id=$1 AND user_id='h5-other'`, [itemId]);
  expect((await get(other, `/api/counts/${countId}/grant`)).status).toBe(403);
  expect((await post(other, `/api/counts/${countId}/approve`, { revision: 2, grant: earlier, operationId: operation(earlier) })).status).toBe(403);
  expect(await transitions(countId)).toEqual([{ kind: 'submit', actor: 'h5-counter' }]);
  // An independent Reviewer approves.
  const reviewer = await signIn(playwright, 'h5reviewer');
  expect((await get(reviewer, `/api/counts/${countId}`)).body.actions).toEqual(['return', 'approve']);
  expect((await transition(reviewer, countId, 'approve', 2)).body.disposition).toBe('approved');
});

test('H5-01 A8, H4 N6: a role withdrawn while a command is deciding takes effect before that command commits', async ({ playwright }) => {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  const grant = await countGrant(coordinator, countId);
  const holder = await db.connect();
  try {
    await holder.query('BEGIN');
    await holder.query(`UPDATE count_coordinator SET enabled=false WHERE tenant_id='north' AND actor='h5-coordinator'`);
    let settled = false;
    const pending = post(coordinator, '/api/counts', { countId, name: 'N6 race', items: ['north-bibs'], grant, operationId: operation(grant) })
      .finally(() => { settled = true; });
    await new Promise(resolve => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    await holder.query('COMMIT');
    expect((await pending).status).toBe(403);
  } finally {
    await db.query(`UPDATE count_coordinator SET enabled=true WHERE tenant_id='north' AND actor='h5-coordinator'`);
    holder.release();
  }
  expect((await db.query('SELECT count(*)::int AS n FROM shared_count WHERE count_id=$1', [countId])).rows[0].n).toBe(0);
});

test('H5-01 H4 S4: an open conflict blocks Submit, and a resolved winner without a reason must be recorded again', async ({ playwright }) => {
  const { countId, itemId, coordinator } = await sharedLine(playwright, ['h5-counter', 'h5-other']);
  const counter = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5other');
  // Two explicit recordings against the same revision: the second is contested, and both survive.
  const first = await prepareRecording(counter, itemId, '9');
  const second = await prepareRecording(other, itemId, '8');
  expect((await post(counter, '/api/recordings', first)).body.disposition).toBe('recorded');
  expect((await post(other, '/api/recordings', second)).body.disposition).toBe('contested');
  const blocked = await transition(counter, countId, 'submit', 1);
  expect(blocked.status).toBe(409);
  expect(blocked.body).toMatchObject({ disposition: 'blocked', status: 'open', revision: 1 });
  expect(blocked.body.blockers).toContainEqual({ itemId, kind: 'conflict' });
  // An independent delegated resolver chooses the observation that carries no reason.
  await db.query(`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by) VALUES ('north',$1,'h5-reviewer','h5-coordinator')
    ON CONFLICT DO NOTHING`, [countId]);
  const resolver = await signIn(playwright, 'h5reviewer');
  const { conflict } = (await get(coordinator, `/api/counts/${countId}`)).body.lines[0];
  const detail = (await get(resolver, `/api/conflicts/${conflict.id}`)).body;
  expect(detail.canResolve).toBe(true);
  const chosen = detail.observations.find(observation => observation.observation.quantity === 9);
  const resolved = await post(resolver, `/api/conflicts/${conflict.id}/resolve`, { version: detail.version, selected: String(chosen.id),
    grant: detail.grant, operationId: operation(detail.grant) });
  expect(resolved.body.disposition).toBe('resolved');
  const unexplained = await transition(counter, countId, 'submit', 1);
  expect(unexplained.body.disposition).toBe('blocked');
  expect(unexplained.body.blockers).toEqual([{ itemId, kind: 'unexplained' }]);
  // Recording again with a reason explains the variance, and Submit proceeds.
  expect((await post(counter, '/api/recordings', { ...(await prepareRecording(counter, itemId, '9')), reason: 'One bib torn and discarded' }))
    .body.disposition).toBe('recorded');
  expect((await transition(counter, countId, 'submit', 1)).body.disposition).toBe('submitted');
  expect(await transitions(countId)).toEqual([{ kind: 'submit', actor: 'h5-counter' }]);
});

test('H5-01 A3, decision 6 evidence: approving a count in one tenant leaves another tenant free to work on a shared line', async ({ playwright }) => {
  // Build a line shared by two tenants, as the legacy H1 fixture line is: a north count line also filed in a south count.
  const { countId: northCount, itemId } = await sharedLine(playwright, ['h5-counter']);
  const southCoordinator = await signIn(playwright, 'h5southCoordinator');
  const southCount = randomUUID();
  let grant = await countGrant(southCoordinator, southCount);
  expect((await post(southCoordinator, '/api/counts', { countId: southCount, name: 'H5 shared ' + southCount.slice(0, 8),
    items: ['south-mats'], grant, operationId: operation(grant) })).status).toBe(200);
  await db.query(`INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('south',$1,$2)`, [southCount, itemId]);
  grant = await countGrant(southCoordinator, southCount);
  expect((await post(southCoordinator, `/api/counts/${southCount}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' }],
    grant, operationId: operation(grant) })).status).toBe(200);
  // North counts, submits and approves its count.
  const north = await signIn(playwright, 'h5counter');
  expect((await post(north, '/api/recordings', await prepareRecording(north, itemId, '10'))).body.disposition).toBe('recorded');
  expect((await transition(north, northCount, 'submit', 1)).body.disposition).toBe('submitted');
  await delegateReviewer(northCount, 'h5-reviewer');
  expect((await transition(await signIn(playwright, 'h5reviewer'), northCount, 'approve', 2)).body.disposition).toBe('approved');
  // South still reads, records and resolves its own state on the shared line.
  const south = await signIn(playwright, 'h5south');
  const southItem = await get(south, '/api/item?itemId=' + encodeURIComponent(itemId));
  expect(southItem.status).toBe(200);
  expect(southItem.body.official_quantity).toBeNull();
  expect((await post(south, '/api/recordings', await prepareRecording(south, itemId, '7'))).body.disposition).toBe('recorded');
  expect((await get(north, `/api/counts/${northCount}/report`)).body.lines.map(line => line.official)).toEqual([10]);
  // The residual coupling: the shared line's name and shelf, which the north report shows, are frozen for both
  // tenants. No application path writes them.
  await expect(db.query(`UPDATE stocktake_item SET shelf='Shelf Z' WHERE id=$1`, [itemId])).rejects.toThrow(/immutable/);
});

// ---- Decision 6: tenant-scoped, immutable approved-report snapshots ------------------------------------
// As an owner with full database rights would: triggers off for one committed transaction.
async function asOwner(statements) {
  const owner = await db.connect();
  try {
    await owner.query('BEGIN');
    await owner.query('SET LOCAL session_replication_role = replica');
    for (const [sql, values] of statements) await owner.query(sql, values);
    await owner.query('COMMIT');
  } catch (error) { await owner.query('ROLLBACK'); throw error; } finally { owner.release(); }
}

test('H5-01 decision 6: an approved report is a tenant-scoped, write-once snapshot that shared changes never reach', async ({ playwright }) => {
  const { countId, itemId, coordinator } = await sharedLine(playwright, ['h5-counter', 'h5-other']);
  const counter = await signIn(playwright, 'h5counter');
  expect((await post(counter, '/api/recordings', { ...(await prepareRecording(counter, itemId, '9')), reason: 'One bib torn' }))
    .body.disposition).toBe('recorded');
  // Before approval there is no snapshot and no report.
  expect((await get(coordinator, `/api/counts/${countId}/report`)).status).toBe(409);
  expect((await db.query('SELECT count(*)::int AS n FROM approved_report WHERE count_id=$1', [countId])).rows[0].n).toBe(0);
  expect((await transition(counter, countId, 'submit', 1)).body.disposition).toBe('submitted');
  // h5-other recorded nothing; its assignment is withdrawn before approval (after approval it can no longer change).
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE item_id=$1 AND user_id='h5-other'`, [itemId]);
  await delegateReviewer(countId, 'h5-reviewer');
  const reviewer = await signIn(playwright, 'h5reviewer');
  expect((await transition(reviewer, countId, 'approve', 2)).body.disposition).toBe('approved');

  // The snapshot is written in the approving transaction and carries that audit row's actor and operation.
  const { rows: [approval] } = await db.query(`SELECT actor, operation_id FROM count_transition
    WHERE tenant_id='north' AND count_id=$1 AND to_status='approved'`, [countId]);
  const { rows: [header] } = await db.query(`SELECT tenant_id, approved_by, approve_operation, line_count,
    lines_digest = approved_lines_digest(tenant_id, count_id) AS intact FROM approved_report WHERE count_id=$1`, [countId]);
  expect(header).toEqual({ tenant_id: 'north', approved_by: approval.actor, approve_operation: approval.operation_id,
    line_count: 1, intact: true });
  expect(approval.actor).toBe('h5-reviewer');
  const report = (await get(coordinator, `/api/counts/${countId}/report`)).body;
  expect(report.lines).toEqual([expect.objectContaining({ itemId, item: 'Training bibs', expected: 10, official: 9, variance: -1,
    reason: 'One bib torn', recordedBy: 'h5-counter' })]);
  expect(report.snapshot).toMatchObject({ approvedBy: 'h5-reviewer', lineCount: 1 });
  expect(report.audit.map(row => row.kind)).toEqual(['submit', 'approve']);
  // The assigned counter and the Reviewer read it under current authorization.
  expect((await get(counter, `/api/counts/${countId}/report`)).body.lines.map(line => line.itemId)).toEqual([itemId]);
  expect((await get(reviewer, `/api/counts/${countId}/report`)).body.snapshot.digest).toBe(report.snapshot.digest);

  // Another tenant reaches none of it, whatever its role, including the same user IDs.
  for (const actor of ['h5southCoordinator', 'h5south']) {
    const other = await signIn(playwright, actor);
    const refused = await get(other, `/api/counts/${countId}/report`);
    expect([403, 404], actor).toContain(refused.status);
    expect(JSON.stringify(refused.body), actor).not.toContain('Training bibs');
  }
  // A counter whose assignment was withdrawn sees no line; after approval an assignment no longer changes (decision 2).
  const withdrawn = await get(await signIn(playwright, 'h5other'), `/api/counts/${countId}/report`);
  expect(withdrawn.status === 403 || withdrawn.body.lines.length === 0).toBe(true);
  await expect(db.query(`UPDATE count_assignment SET assignment_active=false WHERE item_id=$1 AND user_id='h5-counter'`, [itemId]))
    .rejects.toThrow(/immutable/);

  // Write-once: no direct write reaches a snapshot, including a forged seal.
  const forged = async sql => {
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('spectov.snapshot_seal', $1, true)`, ['north/' + countId]);
      await c.query(sql, [countId]);
    } finally { await c.query('ROLLBACK').catch(() => {}); c.release(); }
  };
  for (const sql of [
    `UPDATE approved_report SET name='Renamed' WHERE count_id=$1`,
    `UPDATE approved_report SET lines_digest=repeat('0',64) WHERE count_id=$1`,
    `UPDATE approved_report_line SET official=10 WHERE count_id=$1`,
    `DELETE FROM approved_report_line WHERE count_id=$1`,
    `DELETE FROM approved_report WHERE count_id=$1`,
    `INSERT INTO approved_report_line(tenant_id,count_id,item_id,shelf,item,expected,pack_size,official)
       VALUES ('north',$1,'extra','Shelf A','Extra',1,1,1)`,
  ]) await expect(forged(sql), sql).rejects.toThrow(/immutable/);
  await expect(db.query('TRUNCATE approved_report_line')).rejects.toThrow(/immutable/);
  await expect(db.query('TRUNCATE approved_report CASCADE')).rejects.toThrow(/immutable/);
  await expect(db.query(`SELECT snapshot_approved_report('north',$1,'h5-reviewer','again',now())`, [countId])).rejects.toThrow();
  await expect(db.query(`SELECT snapshot_approved_report('north',$1,'x','x',now())`, [randomUUID()])).rejects.toThrow(/approved count/);

  // A change to the shared inventory records, which no application path makes, never reaches the snapshot.
  await asOwner([[`UPDATE stocktake_item SET item='Renamed bibs', shelf='Shelf Z', expected_quantity=99 WHERE id=$1`, [itemId]]]);
  const after = (await get(coordinator, `/api/counts/${countId}/report`)).body;
  expect(after.lines).toEqual(report.lines);
  expect(after.snapshot).toEqual(report.snapshot);
  // A snapshot altered outside the application is detected and never served, nor replaced by live data.
  await asOwner([[`UPDATE approved_report_line SET official=10 WHERE tenant_id='north' AND count_id=$1`, [countId]]]);
  const tampered = await get(coordinator, `/api/counts/${countId}/report`);
  expect(tampered).toEqual({ status: 409, body: { disposition: 'report-unavailable' } });
  // Put both direct changes back, so the database again holds only application-made state.
  await asOwner([[`UPDATE stocktake_item SET item=$2, shelf=$3, expected_quantity=$4 WHERE id=$1`,
    [itemId, report.lines[0].item, report.lines[0].shelf, report.lines[0].expected]],
    [`UPDATE approved_report_line SET official=9 WHERE tenant_id='north' AND count_id=$1`, [countId]]]);
  expect((await get(coordinator, `/api/counts/${countId}/report`)).body).toEqual(report);
});

// ---- Slice 4: delegation management (decision 2, A7, I-H5-4) --------------------------------------------
async function delegation(c, countId, role, userId, enabled, operationId) {
  const grant = await countGrant(c, countId);
  const body = { role, userId, enabled, grant, operationId: operationId ?? operation(grant) };
  return { body, result: await post(c, `/api/counts/${countId}/delegations`, body) };
}
const events = async countId => (await db.query(`SELECT role, actor, enabled, source, changed_by, operation_id
  FROM delegation_event WHERE count_id=$1 ORDER BY id`, [countId])).rows;
const delegationReceipts = async countId => Number((await db.query(
  `SELECT count(*) FROM count_command WHERE count_id=$1 AND kind IN ('delegate','withdraw')`, [countId])).rows[0].count);
async function inRollback(work) {
  const c = await db.connect();
  try { await c.query('BEGIN'); return await work(c); } finally { await c.query('ROLLBACK').catch(() => {}); c.release(); }
}

test('H5-01 A7, I-H5-4: a Coordinator delegates and withdraws Reviewers and resolvers as receipted commands with provenance', async ({ playwright }) => {
  const { countId, itemId, coordinator } = await sharedLine(playwright, ['h5-counter', 'h5-other']);
  const delegated = await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', true);
  expect(delegated.result).toEqual({ status: 200, body: { disposition: 'delegated', role: 'reviewer', userId: 'h5-reviewer', changed: true,
    operationId: delegated.body.operationId, kind: 'delegate', countId } });
  // The same command replays its receipt; the same ID with other details is refused; neither adds an effect.
  expect(await post(coordinator, `/api/counts/${countId}/delegations`, delegated.body)).toEqual(delegated.result);
  expect((await post(coordinator, `/api/counts/${countId}/delegations`, { ...delegated.body, userId: 'h5-other' })).body.disposition)
    .toBe('payload-mismatch');
  // Delegating someone already delegated is a new command with no change and no new provenance.
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', true)).result.body).toMatchObject({ changed: false });
  expect(await events(countId)).toEqual([{ role: 'reviewer', actor: 'h5-reviewer', enabled: true, source: 'command',
    changed_by: 'h5-coordinator', operation_id: delegated.body.operationId }]);
  expect(await delegationReceipts(countId)).toBe(2);
  const reviewer = await signIn(playwright, 'h5reviewer');
  expect((await get(reviewer, `/api/counts/${countId}`)).status).toBe(200);

  // Resolvers: a participant in the conflict may be delegated but cannot resolve it; an independent resolver can,
  // until the delegation is withdrawn, which a grant taken earlier does not survive.
  const counter = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5other');
  const first = await prepareRecording(counter, itemId, '9');
  const second = await prepareRecording(other, itemId, '8');
  expect((await post(counter, '/api/recordings', first)).body.disposition).toBe('recorded');
  expect((await post(other, '/api/recordings', second)).body.disposition).toBe('contested');
  expect((await delegation(coordinator, countId, 'resolver', 'h5-other', true)).result.status).toBe(200);
  expect((await delegation(coordinator, countId, 'resolver', 'h5-reviewer', true)).result.status).toBe(200);
  const { conflict } = (await get(coordinator, `/api/counts/${countId}`)).body.lines[0];
  expect((await get(other, `/api/conflicts/${conflict.id}`)).body.canResolve).toBe(false);
  const detail = (await get(reviewer, `/api/conflicts/${conflict.id}`)).body;
  expect(detail.canResolve).toBe(true);
  const withdrawn = await delegation(coordinator, countId, 'resolver', 'h5-reviewer', false);
  expect(withdrawn.result.body).toMatchObject({ disposition: 'withdrawn', changed: true, kind: 'withdraw' });
  const late = await post(reviewer, `/api/conflicts/${conflict.id}/resolve`, { version: detail.version,
    selected: String(detail.observations[0].id), grant: detail.grant, operationId: operation(detail.grant) });
  expect([403, 404]).toContain(late.status);
  expect((await get(coordinator, `/api/counts/${countId}`)).body.lines[0].conflict).toEqual(conflict);
  // Delegated again, the resolver settles the conflict with a fresh grant, so the suite leaves none open.
  expect((await delegation(coordinator, countId, 'resolver', 'h5-reviewer', true)).result.body.changed).toBe(true);
  const again = (await get(reviewer, `/api/conflicts/${conflict.id}`)).body;
  expect((await post(reviewer, `/api/conflicts/${conflict.id}/resolve`, { version: again.version,
    selected: String(again.observations[0].id), grant: again.grant, operationId: operation(again.grant) })).body.disposition).toBe('resolved');
  expect(await post(coordinator, `/api/counts/${countId}/delegations`, withdrawn.body)).toEqual(withdrawn.result);
  // Withdrawing a Reviewer ends its grants at once; the row is kept and withdrawing again changes nothing.
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', false)).result.body.changed).toBe(true);
  expect((await get(reviewer, `/api/counts/${countId}/grant`)).status).toBe(403);
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', false)).result.body.changed).toBe(false);
  // Self-delegation is allowed; the separation rules still apply at commit.
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-coordinator', true)).result.body.changed).toBe(true);

  const view = (await get(coordinator, `/api/counts/${countId}/delegations`)).body;
  expect(view.delegations).toEqual([
    { role: 'resolver', userId: 'h5-other', enabled: true }, { role: 'resolver', userId: 'h5-reviewer', enabled: true },
    { role: 'reviewer', userId: 'h5-coordinator', enabled: true }, { role: 'reviewer', userId: 'h5-reviewer', enabled: false }]);
  expect(view.history.map(entry => [entry.role, entry.userId, entry.enabled, entry.source, entry.changedBy])).toEqual([
    ['reviewer', 'h5-reviewer', true, 'command', 'h5-coordinator'], ['resolver', 'h5-other', true, 'command', 'h5-coordinator'],
    ['resolver', 'h5-reviewer', true, 'command', 'h5-coordinator'], ['resolver', 'h5-reviewer', false, 'command', 'h5-coordinator'],
    ['resolver', 'h5-reviewer', true, 'command', 'h5-coordinator'], ['reviewer', 'h5-reviewer', false, 'command', 'h5-coordinator'], ['reviewer', 'h5-coordinator', true, 'command', 'h5-coordinator']]);
  // Every provenance row names the receipted command that made it.
  expect(Number((await db.query(`SELECT count(*) FROM delegation_event e WHERE e.count_id=$1 AND NOT EXISTS (SELECT 1 FROM count_command k
    WHERE k.tenant_id=e.tenant_id AND k.actor=e.changed_by AND k.operation_id=e.operation_id AND k.count_id=e.count_id)`, [countId])).rows[0].count)).toBe(0);
});

test('H5-01 A7, A2-A4, A8: only an enabled Coordinator of the count\'s tenant changes delegations, and a refusal has no effect', async ({ playwright }) => {
  const { countId, coordinator } = await sharedLine(playwright, ['h5-counter']);
  await delegateReviewer(countId, 'h5-reviewer');
  const before = [await events(countId), await delegationReceipts(countId)];
  const counter = await signIn(playwright, 'h5counter');
  const reviewer = await signIn(playwright, 'h5reviewer');
  for (const [label, c] of [['counter', counter], ['Reviewer', reviewer]]) {
    const grant = await countGrant(c, countId);
    expect((await post(c, `/api/counts/${countId}/delegations`, { role: 'reviewer', userId: 'h5-other', enabled: true, grant,
      operationId: operation(grant) })).status, label).toBe(403);
    expect((await get(c, `/api/counts/${countId}/delegations`)).status, label).toBe(403);
  }
  // A Coordinator of another tenant reaches neither the count nor its delegations.
  const south = await signIn(playwright, 'h5southCoordinator');
  expect([403, 404]).toContain((await delegation(south, countId, 'reviewer', 'h5-other', true)).result.status);
  expect((await get(south, `/api/counts/${countId}/delegations`)).status).toBe(404);
  // Malformed details are refused before anything is decided.
  for (const details of [{ role: 'coordinator' }, { userId: 'Not A Slug' }, { enabled: 'yes' }]) {
    const grant = await countGrant(coordinator, countId);
    expect((await post(coordinator, `/api/counts/${countId}/delegations`, { role: 'reviewer', userId: 'h5-other', enabled: true,
      ...details, grant, operationId: operation(grant) })).status, JSON.stringify(details)).toBe(400);
  }
  // A Coordinator role disabled after its grant is refused at commit.
  const grant = await countGrant(coordinator, countId);
  await db.query(`UPDATE count_coordinator SET enabled=false WHERE tenant_id='north' AND actor='h5-coordinator'`);
  try {
    expect((await post(coordinator, `/api/counts/${countId}/delegations`, { role: 'resolver', userId: 'h5-other', enabled: true, grant,
      operationId: operation(grant) })).status).toBe(403);
  } finally {
    await db.query(`UPDATE count_coordinator SET enabled=true WHERE tenant_id='north' AND actor='h5-coordinator'`);
  }
  expect([await events(countId), await delegationReceipts(countId)]).toEqual(before);
  expect((await db.query(`SELECT count(*)::int AS n FROM conflict_resolver WHERE count_id=$1`, [countId])).rows[0].n).toBe(0);
});

test('H5-01 decision 2, I-H5-4: an approved count\'s delegations, assignments and journal no longer change, and history is append-only', async ({ playwright }) => {
  const { countId, itemId, coordinator } = await sharedLine(playwright, ['h5-counter']);
  const counter = await signIn(playwright, 'h5counter');
  expect((await post(counter, '/api/recordings', await prepareRecording(counter, itemId, '10'))).body.disposition).toBe('recorded');
  expect((await transition(counter, countId, 'submit', 1)).body.disposition).toBe('submitted');
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', true)).result.status).toBe(200);
  expect((await transition(await signIn(playwright, 'h5reviewer'), countId, 'approve', 2)).body.disposition).toBe('approved');
  const before = await events(countId);

  // The command settles a refusal receipt, which replays as a refusal.
  const refused = await delegation(coordinator, countId, 'resolver', 'h5-other', true);
  expect(refused.result).toEqual({ status: 409, body: { disposition: 'count-approved', role: 'resolver', userId: 'h5-other',
    operationId: refused.body.operationId, kind: 'delegate', countId } });
  expect(await post(coordinator, `/api/counts/${countId}/delegations`, refused.body)).toEqual(refused.result);
  expect((await delegation(coordinator, countId, 'reviewer', 'h5-reviewer', false)).result.body.disposition).toBe('count-approved');
  expect((await get(coordinator, `/api/counts/${countId}/delegations`)).body).toMatchObject({ status: 'approved',
    delegations: [{ role: 'reviewer', userId: 'h5-reviewer', enabled: true }] });

  // Direct writes are refused too.
  for (const [sql, message] of [
    [`UPDATE count_reviewer SET enabled=false WHERE count_id=$1`, /immutable/],
    [`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by) VALUES ('north',$1,'h5-other','h5-coordinator')`, /immutable/],
    [`DELETE FROM count_reviewer WHERE count_id=$1`, /never deleted/],
    [`UPDATE count_assignment SET can_count=false WHERE item_id=(SELECT item_id FROM shared_row WHERE count_id=$1)`, /immutable/],
    [`INSERT INTO count_assignment(tenant_id,user_id,item_id) SELECT 'north','h5-other',item_id FROM shared_row WHERE count_id=$1`, /immutable/],
    [`INSERT INTO count_change(tenant_id,count_id,cursor,item_id,state) SELECT 'north',$1,999,item_id,'{}' FROM shared_row WHERE count_id=$1`, /immutable/],
    [`UPDATE count_change SET state='{}' WHERE count_id=$1`, /immutable/],
    [`UPDATE delegation_event SET enabled=false WHERE count_id=$1`, /append-only/],
    [`DELETE FROM delegation_event WHERE count_id=$1`, /append-only/],
  ]) await expect(inRollback(c => c.query(sql, [countId])), sql).rejects.toThrow(message);
  for (const [sql, message] of [['TRUNCATE count_reviewer', /never deleted/], ['TRUNCATE conflict_resolver', /never deleted/],
    ['TRUNCATE delegation_event', /append-only/], ['TRUNCATE count_assignment CASCADE', /immutable/], ['TRUNCATE count_change', /immutable/]])
    await expect(inRollback(c => c.query(sql)), sql).rejects.toThrow(message);
  // Even on an open count, a delegation is withdrawn, never deleted, and keeps its delegate.
  const open = await sharedLine(playwright, ['h5-counter']);
  await delegateReviewer(open.countId, 'h5-reviewer');
  await expect(inRollback(c => c.query(`DELETE FROM count_reviewer WHERE count_id=$1`, [open.countId]))).rejects.toThrow(/never deleted/);
  await expect(inRollback(c => c.query(`UPDATE count_reviewer SET actor='h5-other' WHERE count_id=$1`, [open.countId])))
    .rejects.toThrow(/keeps its tenant/);
  // A direct change is still recorded, as direct.
  expect((await events(open.countId)).map(e => [e.actor, e.source, e.changed_by])).toEqual([['h5-reviewer', 'direct', 'h5-coordinator']]);
  expect(await events(countId)).toEqual(before);
});

test('H5-01 I-H5-3: a request naming another account scope is refused before it can act', async ({ playwright }) => {
  const counter = await signIn(playwright, 'h5counter');
  const scope = (await get(counter, '/api/counts')).body.scope;
  expect(scope).toBe(JSON.stringify(['north', 'h5-counter']));
  expect((await json(await counter.get('/api/counts', { headers: { 'x-spectov-scope': scope } }))).status).toBe(200);
  for (const other of [JSON.stringify(['north', 'h5-other']), JSON.stringify(['south', 'h5-counter']), '', 'north']) {
    const refused = await counter.get('/api/counts', { headers: { 'x-spectov-scope': other } });
    expect(refused.status(), other).toBe(401);
    expect(refused.headers()['cache-control']).toBe('no-store');
    const grant = await sessionGrant(counter);
    expect((await counter.post('/api/session/sign-out', { headers: { 'x-spectov-scope': other },
      data: { grant, operationId: operation(grant) } })).status(), other).toBe(401);
  }
  // The refused sign-outs had no effect: the session is still live.
  expect((await get(counter, '/api/counts')).status).toBe(200);
});
