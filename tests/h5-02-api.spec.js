import { expect, test } from '@playwright/test';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-02 slice 1 · FR-08, NFR-03 · AC-08, AC-13 · the D-06 command-window matrix ("no expired replay").
// Approved H5-02 Q1: no clock seam in product code. Time-relative state is back-dated in fixture data:
// grants are signed here with the database's command secret, and aged receipts are inserted directly,
// so the real production code is tested against the real application and database clocks.
// Windows (server/commands.ts): first execution only while now < issued + 30 d; the receipt answers
// while available_until (issued + 60 d) is later than the database clock. "At the edge" is issued =
// now - 30 d as read here, which the server reads no earlier; "inside" leaves a 20-second margin, so an
// HTTP round trip cannot cross the edge. The exact millisecond edge is pinned by tests/commands.test.mjs.
const origin = 'http://127.0.0.1:4173';
const day = 86_400_000;
const windowMs = 30 * day;
const retentionMs = 60 * day;
const margin = 20_000;
let db;
let secret;

test.beforeAll(async () => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h5-coordinator') ON CONFLICT DO NOTHING`);
  secret = (await db.query('SELECT secret FROM command_authority WHERE singleton')).rows[0].secret;
});
test.afterAll(async () => { await db.end(); });

async function json(response) {
  const text = await response.text();
  return { status: response.status(), body: text && /json/.test(response.headers()['content-type'] ?? '') ? JSON.parse(text) : text };
}
async function signIn(playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await response.json() });
}
const get = async (c, url) => json(await c.get(url));
const post = async (c, url, data) => json(await c.post(url, { data }));
const operation = grant => grant.signature + '.' + randomUUID();
const hmac = parts => createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
const sha = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// The three grant shapes the server signs (server/commands.ts, server/recordings.ts, server/sessions.ts),
// signed here for a chosen issue time. The server itself only ever signs issued = the session's sign-in time.
const countGrantAt = (userId, countId, issued) => ({ issued, signature: hmac(['north', userId, 'count', countId, issued]) });
const itemGrantAt = (userId, itemId, issued) => ({ issued, signature: hmac(['north', userId, itemId, issued]) });
const sessionGrantAt = (userId, session, issued) => ({ issued, session, signature: hmac(['north', userId, 'session', session, issued]) });

const rows = async (sql, args) => (await db.query(sql, args)).rows;
const count = async (sql, args) => Number((await db.query(sql, args)).rows[0].n);
const receiptTable = { count: 'count_command', item: 'command_outcome', session: 'session_command' };
const receiptsFor = (table, op) => count(`SELECT count(*) AS n FROM ${table} WHERE operation_id=$1`, [op]);
const availableMs = async (table, op) => Number((await db.query(
  `SELECT (extract(epoch FROM available_until)*1000)::bigint AS ms FROM ${table} WHERE operation_id=$1`, [op])).rows[0].ms);

// One command family through the window. family: { label, receipts: 'count'|'item'|'session', sign(issued),
// send(grant, operationId, changed), effects(), executed(result), changeable }.
async function throughWindow(family) {
  const table = receiptTable[family.receipts];
  const before = await family.effects();

  // At the edge: a first attempt never runs, writes nothing, and an identical retry is still refused.
  const lateGrant = family.sign(Date.now() - windowMs);
  const lateOp = operation(lateGrant);
  const late = await family.send(lateGrant, lateOp, false);
  expect(late, family.label + ' at the edge').toEqual({ status: 410, body: { disposition: 'expired', operationId: lateOp } });
  expect(await family.send(lateGrant, lateOp, false), family.label + ' edge retry').toEqual(late);
  expect(await family.effects(), family.label + ' edge effects').toEqual(before);
  expect(await receiptsFor(table, lateOp), family.label + ' edge receipt').toBe(0);

  // Inside the window: it runs once, and its receipt is kept until issued + 60 days.
  const grant = family.sign(Date.now() - windowMs + margin);
  const op = operation(grant);
  const result = await family.send(grant, op, false);
  family.executed(result);
  const after = await family.effects();
  expect(after, family.label + ' inside effects').not.toEqual(before);
  expect(await receiptsFor(table, op), family.label + ' inside receipt').toBe(1);
  expect(await availableMs(table, op), family.label + ' receipt retention').toBe(grant.issued + retentionMs);

  // An identical retry (a lost reply) answers with the same receipt and no second effect.
  expect(await family.send(grant, op, false), family.label + ' replay').toEqual(result);
  // A changed payload under the same ID is refused, with no effect.
  if (family.changeable) {
    const changed = await family.send(grant, op, true);
    expect(changed.status, family.label + ' changed payload').toBe(409);
    expect(changed.body.disposition, family.label + ' changed payload').toBe('payload-mismatch');
  }
  expect(await family.effects(), family.label + ' replay effects').toEqual(after);
  expect(await receiptsFor(table, op), family.label + ' one receipt').toBe(1);
  return { grant, op, result };
}

const countEffects = countId => async () => ({
  counts: await count('SELECT count(*) AS n FROM shared_count WHERE count_id=$1', [countId]),
  assignments: await rows(`SELECT user_id, assignment_active FROM count_assignment a JOIN stocktake_item i ON i.id=a.item_id
    WHERE i.stocktake=$1 ORDER BY user_id`, [countId]),
  delegations: await count('SELECT count(*) AS n FROM delegation_event WHERE count_id=$1', [countId]),
  transitions: await rows('SELECT kind, actor FROM count_transition WHERE count_id=$1 ORDER BY id', [countId]),
  status: (await rows('SELECT status, revision FROM shared_count WHERE count_id=$1', [countId]))[0] ?? null,
  receipts: await count('SELECT count(*) AS n FROM count_command WHERE count_id=$1', [countId]),
});
const itemEffects = itemId => async () => ({
  events: await count('SELECT count(*) AS n FROM record_event WHERE item_id=$1', [itemId]),
  resolved: await rows('SELECT id, version, selected_event FROM count_conflict WHERE item_id=$1 ORDER BY id, version', [itemId]),
  changes: await count('SELECT count(*) AS n FROM count_change WHERE item_id=$1', [itemId]),
  receipts: await count('SELECT count(*) AS n FROM command_outcome WHERE item_id=$1', [itemId]),
});
const countPath = (countId, kind) => ({ create: '/api/counts', assign: `/api/counts/${countId}/assignments`,
  delegate: `/api/counts/${countId}/delegations`, withdraw: `/api/counts/${countId}/delegations`,
  submit: `/api/counts/${countId}/submit`, return: `/api/counts/${countId}/return`, approve: `/api/counts/${countId}/approve` })[kind];
function countFamily(c, userId, countId, kind, payload, changed, disposition) {
  return {
    label: kind, receipts: 'count', changeable: true, effects: countEffects(countId),
    sign: issued => countGrantAt(userId, countId, issued),
    send: (grant, operationId, isChanged) => post(c, countPath(countId, kind),
      { ...(isChanged ? changed : payload), grant, operationId }),
    executed: result => { expect(result.status, kind).toBe(200); expect(result.body.disposition, kind).toBe(disposition); },
  };
}
async function recordBody(c, itemId, loose) {
  const item = await get(c, '/api/item?itemId=' + encodeURIComponent(itemId));
  expect(item.status).toBe(200);
  return { itemId, baseRevision: item.body.revision, mode: 'units', cartons: '', loose, reason: 'H5-02 window' };
}
const recordPrint = (b, grant) => sha(['record', b.itemId, b.baseRevision, b.mode, b.cartons, b.loose, b.reason, grant.issued, grant.signature]);

test('H5-02 D-06: every count command runs only inside its 30-day window and replays its receipt, never twice', async ({ playwright }) => {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const counter = await signIn(playwright, 'h5counter');
  const reviewer = await signIn(playwright, 'h5reviewer');
  const countId = randomUUID();
  const itemId = countId + '/north-bibs';
  const name = 'H5-02 window ' + countId.slice(0, 8);

  await throughWindow(countFamily(coordinator, 'h5-coordinator', countId, 'create',
    { countId, name, items: ['north-bibs'] }, { countId, name: name + ' changed', items: ['north-bibs'] }, 'created'));
  await throughWindow(countFamily(coordinator, 'h5-coordinator', countId, 'assign',
    { assignments: [{ itemId, userId: 'h5-counter' }] }, { assignments: [{ itemId, userId: 'h5-other' }] }, 'assigned'));
  await throughWindow(countFamily(coordinator, 'h5-coordinator', countId, 'delegate',
    { role: 'reviewer', userId: 'h5-other', enabled: true }, { role: 'reviewer', userId: 'h5-reviewer', enabled: true }, 'delegated'));
  await throughWindow(countFamily(coordinator, 'h5-coordinator', countId, 'withdraw',
    { role: 'reviewer', userId: 'h5-other', enabled: false }, { role: 'reviewer', userId: 'h5-reviewer', enabled: false }, 'withdrawn'));

  // A recording explains the line, so Submit has no blocker.
  const record = await recordBody(counter, itemId, '7');
  await throughWindow({
    label: 'record', receipts: 'item', changeable: true, effects: itemEffects(itemId),
    sign: issued => itemGrantAt('h5-counter', itemId, issued),
    send: (grant, operationId, isChanged) => post(counter, '/api/recordings', { ...record, ...(isChanged ? { loose: '8' } : {}), grant, operationId }),
    executed: result => { expect(result.status).toBe(200); expect(result.body.disposition).toBe('recorded'); },
  });

  await throughWindow(countFamily(counter, 'h5-counter', countId, 'submit', { revision: 1 }, { revision: 2 }, 'submitted'));
  await db.query(`INSERT INTO count_reviewer(tenant_id,count_id,actor,delegated_by) VALUES ('north',$1,'h5-reviewer','h5-coordinator')
    ON CONFLICT DO NOTHING`, [countId]);
  await throughWindow(countFamily(reviewer, 'h5-reviewer', countId, 'return',
    { revision: 2, reason: 'Recount the bibs' }, { revision: 2, reason: 'Another reason' }, 'returned'));
  // The counter submits again with a grant of its current session, then the Reviewer approves.
  const grant = (await get(counter, `/api/counts/${countId}/grant`)).body.grant;
  expect((await post(counter, `/api/counts/${countId}/submit`, { revision: 3, grant, operationId: operation(grant) })).body.disposition)
    .toBe('submitted');
  await throughWindow(countFamily(reviewer, 'h5-reviewer', countId, 'approve', { revision: 4 }, { revision: 3 }, 'approved'));
  expect((await countEffects(countId)()).transitions.map(t => t.kind)).toEqual(['submit', 'return', 'submit', 'approve']);
});

// A line with two assigned counters whose recordings conflict, and a delegated resolver.
async function conflictLine(playwright) {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  const itemId = countId + '/north-bibs';
  let grant = (await get(coordinator, `/api/counts/${countId}/grant`)).body.grant;
  expect((await post(coordinator, '/api/counts', { countId, name: 'H5-02 conflict ' + countId.slice(0, 8), items: ['north-bibs'],
    grant, operationId: operation(grant) })).status).toBe(200);
  grant = (await get(coordinator, `/api/counts/${countId}/grant`)).body.grant;
  expect((await post(coordinator, `/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' },
    { itemId, userId: 'h5-other' }], grant, operationId: operation(grant) })).status).toBe(200);
  const counter = await signIn(playwright, 'h5counter');
  const other = await signIn(playwright, 'h5other');
  // Both recordings are prepared against the same revision, so the second is contested.
  const prepared = [];
  for (const [c, loose] of [[counter, '9'], [other, '8']]) {
    const body = await recordBody(c, itemId, loose);
    const { grant: g } = (await get(c, '/api/record-grant?itemId=' + encodeURIComponent(itemId))).body;
    prepared.push([c, { ...body, grant: g, operationId: operation(g) }]);
  }
  for (const [c, body] of prepared) expect((await post(c, '/api/recordings', body)).status).toBe(200);
  await db.query(`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by) VALUES ('north',$1,'h5-reviewer','h5-coordinator')
    ON CONFLICT DO NOTHING`, [countId]);
  const resolver = await signIn(playwright, 'h5reviewer');
  const { conflict } = (await get(coordinator, `/api/counts/${countId}`)).body.lines[0];
  const detail = (await get(resolver, `/api/conflicts/${conflict.id}`)).body;
  expect(detail.canResolve).toBe(true);
  return { countId, itemId, resolver, detail, conflictId: conflict.id };
}

test('H5-02 D-06: Resolve runs only inside its window, and an aged resolution receipt stops answering at 60 days', async ({ playwright }) => {
  const { itemId, resolver, detail, conflictId } = await conflictLine(playwright);
  const [first, second] = detail.observations.map(observation => String(observation.id));
  const url = `/api/conflicts/${conflictId}/resolve`;
  const sign = issued => itemGrantAt('h5-reviewer', itemId, issued);
  const send = (selected, grant, operationId) => post(resolver, url, { version: detail.version, selected, grant, operationId });

  // Aged receipts first, while the conflict version is still open. Each is a resolution receipt as the
  // service writes it, for a command issued 45 or 61 days ago. Nothing is resolved by either.
  const effects = itemEffects(itemId);
  const before = await effects();
  for (const [age, answers] of [[45 * day, true], [61 * day, false]]) {
    const grant = sign(Date.now() - age);
    const operationId = operation(grant);
    const outcome = { operationId, disposition: 'resolved', conflictId, version: detail.version, selected: first };
    await db.query(`INSERT INTO command_outcome VALUES ('north','h5-reviewer',$1,$2,$3,$4,$5)`, [operationId, itemId,
      sha(['resolve', conflictId, detail.version, first, grant.issued, grant.signature]), outcome, new Date(grant.issued + retentionMs)]);
    const reply = await send(first, grant, operationId);
    if (answers) expect(reply, 'receipt within 60 days').toEqual({ status: 200, body: outcome });
    else expect(reply, 'receipt past 60 days').toEqual({ status: 410, body: { disposition: 'expired', operationId } });
    expect((await get(resolver, '/api/operations/' + operationId)).status, 'receipt lookup').toBe(answers ? 200 : 404);
    expect(await receiptsFor('command_outcome', operationId)).toBe(1);
  }
  expect(await effects()).toEqual({ ...before, receipts: before.receipts + 2 });

  await throughWindow({
    label: 'resolve', receipts: 'item', changeable: true, effects, sign,
    send: (grant, operationId, isChanged) => send(isChanged ? second : first, grant, operationId),
    executed: result => { expect(result.status).toBe(200); expect(result.body.disposition).toBe('resolved'); },
  });
});

test('H5-02 D-06: sign-out and revocation follow the same windows', async ({ playwright }) => {
  // Sign-out: a later session of the user delivers an earlier session's grant (review S-1 of 5b2f4e4).
  // The earlier sessions are registry rows back-dated by the fixture, one per issue time, as if each had
  // signed in that long ago and been seen. A sign-out names its session inside the signed grant, so no
  // payload can change under the same ID; the changed-payload case is not reachable here.
  const later = await signIn(playwright, 'h5device');
  const keys = [];
  const signOutFamily = {
    label: 'sign-out', receipts: 'session', changeable: false,
    sign: issued => {
      const session = randomBytes(32).toString('hex');
      keys.push(session);
      return { pending: db.query(`INSERT INTO auth_session(session_key,tenant_id,user_id,authenticated_at,first_seen)
        VALUES ($1,'north','h5-counter',$2,$2)`, [session, issued]), ...sessionGrantAt('h5-counter', session, issued) };
    },
    send: async ({ pending, ...grant }, operationId) => { await pending; return post(later, '/api/session/sign-out', { grant, operationId }); },
    effects: async () => ({
      ended: await rows(`SELECT session_key, end_reason FROM auth_session WHERE session_key=ANY($1) AND ended_at IS NOT NULL
        ORDER BY session_key`, [keys]),
      receipts: await count(`SELECT count(*) AS n FROM session_command WHERE tenant_id='north' AND actor='h5-counter'`),
    }),
    executed: result => expect(result).toMatchObject({ status: 200, body: { disposition: 'signed-out', kind: 'sign-out' } }),
  };
  await throughWindow(signOutFamily);
  // The edge session was never ended; only the session signed out inside the window was.
  expect((await signOutFamily.effects()).ended.map(row => row.session_key)).toEqual([keys[1]]);
  expect((await get(later, '/api/counts')).status).toBe(200);

  // Revocation: only a grant of the presenting session is accepted. The service signs that grant with the
  // session's own sign-in time, which lies within its 24-hour lease, so in practice the 24-hour bound applies
  // (H5-01 A13). Back-dated grants of the presenting session show the same 30-day classification.
  const coordinator = await signIn(playwright, 'h5coordinator');
  const own = (await get(coordinator, '/api/session/grant')).body.grant.session;
  await throughWindow({
    label: 'revoke', receipts: 'session', changeable: true,
    sign: issued => sessionGrantAt('h5-coordinator', own, issued),
    send: (grant, operationId, isChanged) => post(coordinator, '/api/sessions/revoke',
      { userId: isChanged ? 'h5-reviewer' : 'h5-other', grant, operationId }),
    effects: async () => ({
      // Earlier tests may already have revoked these users; the watermark only moves forward.
      revoked: await rows(`SELECT user_id, revoked_through::text AS through FROM session_revocation WHERE tenant_id='north'
        AND user_id IN ('h5-other','h5-reviewer') ORDER BY user_id`),
      receipts: await count(`SELECT count(*) AS n FROM session_command WHERE tenant_id='north' AND actor='h5-coordinator'`),
    }),
    executed: result => expect(result).toMatchObject({ status: 200, body: { disposition: 'revoked', userId: 'h5-other', kind: 'revoke' } }),
  });
});

test('H5-02 D-06: aged receipts answer until 60 days and then never cause a second execution', async ({ playwright }) => {
  // One aged receipt per receipt statement: count commands (counts.ts), recordings (recordings.ts) and
  // session commands (sessions.ts). Resolve's statement is covered in its own test above.
  const coordinator = await signIn(playwright, 'h5coordinator');
  for (const [age, answers] of [[45 * day, true], [61 * day, false]]) {
    const countId = randomUUID();
    const grant = countGrantAt('h5-coordinator', countId, Date.now() - age);
    const operationId = operation(grant);
    const body = { countId, name: 'H5-02 aged ' + countId.slice(0, 8), items: ['north-bibs'] };
    const outcome = { disposition: 'created', name: body.name, revision: 1, lines: 1, operationId, kind: 'create', countId };
    await db.query(`INSERT INTO count_command(tenant_id,actor,operation_id,kind,count_id,fingerprint,outcome,executed_at,available_until)
      VALUES ('north','h5-coordinator',$1,'create',$2,$3,$4,$5,$6)`, [operationId, countId,
      sha(['create', countId, body.name, body.items, grant.issued, grant.signature]), outcome, new Date(grant.issued), new Date(grant.issued + retentionMs)]);
    const reply = await post(coordinator, '/api/counts', { ...body, grant, operationId });
    if (answers) expect(reply, 'count receipt within 60 days').toEqual({ status: 200, body: outcome });
    else expect(reply, 'count receipt past 60 days').toEqual({ status: 410, body: { disposition: 'expired', operationId } });
    // The receipt is only answered, never executed: no count exists, and no second receipt was written.
    expect(await count('SELECT count(*) AS n FROM shared_count WHERE count_id=$1', [countId])).toBe(0);
    expect(await receiptsFor('count_command', operationId)).toBe(1);
  }

  // An assigned line with no conflict (the suite leaves no conflict open; H4 invariant no_open_conflict).
  const lineCount = randomUUID();
  const itemId = lineCount + '/north-bibs';
  let setup = (await get(coordinator, `/api/counts/${lineCount}/grant`)).body.grant;
  expect((await post(coordinator, '/api/counts', { countId: lineCount, name: 'H5-02 aged line ' + lineCount.slice(0, 8),
    items: ['north-bibs'], grant: setup, operationId: operation(setup) })).status).toBe(200);
  setup = (await get(coordinator, `/api/counts/${lineCount}/grant`)).body.grant;
  expect((await post(coordinator, `/api/counts/${lineCount}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' }],
    grant: setup, operationId: operation(setup) })).status).toBe(200);
  const counter = await signIn(playwright, 'h5counter');
  const effects = itemEffects(itemId);
  for (const [age, answers] of [[45 * day, true], [61 * day, false]]) {
    const before = await effects();
    const grant = itemGrantAt('h5-counter', itemId, Date.now() - age);
    const operationId = operation(grant);
    const body = await recordBody(counter, itemId, '5');
    const outcome = { operationId, disposition: 'recorded', aged: true };
    await db.query(`INSERT INTO command_outcome VALUES ('north','h5-counter',$1,$2,$3,$4,$5)`,
      [operationId, itemId, recordPrint(body, grant), outcome, new Date(grant.issued + retentionMs)]);
    const reply = await post(counter, '/api/recordings', { ...body, grant, operationId });
    if (answers) expect(reply, 'recording receipt within 60 days').toEqual({ status: 200, body: outcome });
    else expect(reply, 'recording receipt past 60 days').toEqual({ status: 410, body: { disposition: 'expired', operationId } });
    expect((await get(counter, '/api/operations/' + operationId)).status, 'recording receipt lookup').toBe(answers ? 200 : 404);
    expect(await effects()).toEqual({ ...before, receipts: before.receipts + 1 });
  }

  const later = await signIn(playwright, 'h5device');
  for (const [age, answers] of [[45 * day, true], [61 * day, false]]) {
    const session = randomBytes(32).toString('hex');
    const issued = Date.now() - age;
    await db.query(`INSERT INTO auth_session(session_key,tenant_id,user_id,authenticated_at,first_seen) VALUES ($1,'north','h5-counter',$2,$2)`,
      [session, issued]);
    const grant = sessionGrantAt('h5-counter', session, issued);
    const operationId = operation(grant);
    const outcome = { disposition: 'signed-out', operationId, kind: 'sign-out' };
    await db.query(`INSERT INTO session_command(tenant_id,actor,operation_id,kind,fingerprint,outcome,available_until)
      VALUES ('north','h5-counter',$1,'sign-out',$2,$3,$4)`, [operationId,
      sha(['sign-out', 'h5-counter', session, grant.issued, grant.signature]), outcome, new Date(issued + retentionMs)]);
    const reply = await post(later, '/api/session/sign-out', { grant, operationId });
    if (answers) expect(reply, 'session receipt within 60 days').toEqual({ status: 200, body: outcome });
    else expect(reply, 'session receipt past 60 days').toEqual({ status: 410, body: { disposition: 'expired', operationId } });
    // The aged session was never ended by either reply.
    expect(await count('SELECT count(*) AS n FROM auth_session WHERE session_key=$1 AND ended_at IS NULL', [session])).toBe(1);
    expect(await receiptsFor('session_command', operationId)).toBe(1);
  }
});

test('H5-02 D-06: concurrent duplicates near the edge have one effect, and a retry after losing access is refused', async ({ playwright }) => {
  // Count command: two identical deliveries at once, 20 seconds inside the window.
  const coordinator = await signIn(playwright, 'h5coordinator');
  const countId = randomUUID();
  const grant = countGrantAt('h5-coordinator', countId, Date.now() - windowMs + margin);
  const create = { countId, name: 'H5-02 race ' + countId.slice(0, 8), items: ['north-bibs'], grant, operationId: operation(grant) };
  const [a, b] = await Promise.all([post(coordinator, '/api/counts', create), post(coordinator, '/api/counts', create)]);
  expect(a.status).toBe(200);
  expect(b).toEqual(a);
  expect(await count('SELECT count(*) AS n FROM shared_count WHERE count_id=$1', [countId])).toBe(1);
  expect(await receiptsFor('count_command', create.operationId)).toBe(1);

  // Authorization is checked before the receipt: once the Coordinator role is withdrawn, an identical retry
  // is refused (403) and reveals nothing, and nothing more is written.
  await db.query(`UPDATE count_coordinator SET enabled=false WHERE tenant_id='north' AND actor='h5-coordinator'`);
  try {
    expect((await post(coordinator, '/api/counts', create)).status).toBe(403);
  } finally {
    await db.query(`UPDATE count_coordinator SET enabled=true WHERE tenant_id='north' AND actor='h5-coordinator'`);
  }
  expect(await receiptsFor('count_command', create.operationId)).toBe(1);

  // Recording: the same for an item command.
  const itemId = countId + '/north-bibs';
  const assign = (await get(coordinator, `/api/counts/${countId}/grant`)).body.grant;
  expect((await post(coordinator, `/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' }],
    grant: assign, operationId: operation(assign) })).status).toBe(200);
  const counter = await signIn(playwright, 'h5counter');
  const recordGrant = itemGrantAt('h5-counter', itemId, Date.now() - windowMs + margin);
  const record = { ...(await recordBody(counter, itemId, '6')), grant: recordGrant, operationId: operation(recordGrant) };
  const [r1, r2] = await Promise.all([post(counter, '/api/recordings', record), post(counter, '/api/recordings', record)]);
  expect(r1.body.disposition).toBe('recorded');
  expect(r2).toEqual(r1);
  const effects = itemEffects(itemId);
  const after = await effects();
  expect(after.events).toBe(1);
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-counter'`, [itemId]);
  expect((await post(counter, '/api/recordings', record)).status).toBe(403);
  expect(await effects()).toEqual(after);
});

// ---- Slice 3 (approved Q2): cursors are a freshness hint, never an authority ------------------------------
test('H5-02 Q2: an old cursor after an assignment change, and a forged cursor, get a snapshot of what is visible now', async ({ playwright }) => {
  const coordinator = await signIn(playwright, 'h5coordinator');
  const other = await signIn(playwright, 'h5other');
  const countId = randomUUID();
  const [bibs, cones] = [countId + '/north-bibs', countId + '/north-cones'];
  const run = async (url, data) => {
    const { grant } = (await get(coordinator, `/api/counts/${countId}/grant`)).body;
    expect((await post(coordinator, url, { ...data, grant, operationId: operation(grant) })).status).toBe(200);
  };
  await run('/api/counts', { countId, name: 'H5-02 cursor ' + countId.slice(0, 8), items: ['north-bibs', 'north-cones'] });
  await run(`/api/counts/${countId}/assignments`, { assignments: [bibs, cones].map(itemId => ({ itemId, userId: 'h5-other' })) });
  const changes = query => get(other, `/api/counts/${countId}/changes${query}`);

  const first = (await changes('')).body;
  expect(first).toMatchObject({ snapshot: true, after: null });
  expect(first.rows.map(row => row.itemId)).toEqual([bibs, cones]);
  // With access unchanged, the cursor is continued: only the newer change is sent.
  const body = await recordBody(other, bibs, '10');
  const { grant } = (await get(other, '/api/record-grant?itemId=' + encodeURIComponent(bibs))).body;
  expect((await post(other, '/api/recordings', { ...body, reason: null, grant, operationId: operation(grant) })).status).toBe(200);
  const delta = (await changes(`?after=${first.cursor}&visibility=${first.visibility}`)).body;
  expect(delta).toMatchObject({ snapshot: false, after: first.cursor, cursor: first.cursor + 1, visibility: first.visibility });
  expect(delta.rows.map(entry => entry.state.itemId)).toEqual([bibs]);

  // The assignment to cones is withdrawn. The old cursor and digest now get a snapshot of bibs alone.
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-other'`, [cones]);
  const after = (await changes(`?after=${first.cursor}&visibility=${first.visibility}`)).body;
  expect(after).toMatchObject({ snapshot: true, cursor: delta.cursor });
  expect(after.visibility).not.toBe(first.visibility);
  expect(after.rows.map(row => row.itemId)).toEqual([bibs]);
  expect(after.rows[0]).toMatchObject({ quantity: 10 });

  // A cursor past the head, even with the current digest, gets a snapshot; a malformed one is refused.
  const forged = (await changes(`?after=${after.cursor + 100}&visibility=${after.visibility}`)).body;
  expect(forged).toMatchObject({ snapshot: true, cursor: after.cursor, visibility: after.visibility });
  expect(forged.rows).toEqual(after.rows);
  for (const bad of ['-1', '1.5', 'x']) expect((await changes(`?after=${bad}&visibility=${after.visibility}`)).status).toBe(400);
  // Without any visible line the count is refused outright.
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-other'`, [bibs]);
  expect((await changes(`?after=${after.cursor}&visibility=${after.visibility}`)).status).toBe(403);
});
