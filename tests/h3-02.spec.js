import { expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureHeaders } from './fixture-auth.mjs';

// H3-02 · FR-07, FR-08, NFR-03 · AC-07, AC-08, AC-13. Every case starts from whatever the
// earlier suite left in the shared fixture row and settles its own conflicts.
const origin = 'http://127.0.0.1:4173';
const item = 'fixture-item';
let db;
test.beforeAll(() => { db = new pg.Pool({ connectionString: process.env.DATABASE_URL }); });
test.afterAll(async () => { await db.end(); });

async function client(playwright, actor) {
  return playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders(actor) });
}
async function json(response) {
  const text = await response.text();
  return { status: response.status(), body: text && /json/.test(response.headers()['content-type'] ?? '') ? JSON.parse(text) : text };
}
async function current(api) { return (await json(await api.get('/api/item'))).body; }
async function grantFor(api) { return (await json(await api.get('/api/record-grant'))).body.grant; }
function command(grant, baseRevision, loose, extra = {}) {
  return { itemId: item, baseRevision, operationId: grant.signature + '.' + randomUUID(), grant,
    mode: 'units', cartons: '', loose: String(loose), reason: null, ...extra };
}
async function record(api, body) { return json(await api.post('/api/recordings', { data: body })); }
async function resolve(api, conflict, body) { return json(await api.post(`/api/conflicts/${conflict}/resolve`, { data: body })); }
async function resolution(api, version, selected, conflict) {
  const detail = conflict ? (await json(await api.get(`/api/conflicts/${conflict}`))).body : undefined;
  const grant = detail?.grant ?? await grantFor(api);
  return { operationId: grant.signature + '.' + randomUUID(), grant, version, selected: String(selected) };
}
async function effects() {
  const { rows: [row] } = await db.query(`SELECT
    (SELECT count(*)::int FROM record_event) AS events, (SELECT count(*)::int FROM count_change) AS changes,
    (SELECT count(*)::int FROM command_outcome) AS outcomes, (SELECT count(*)::int FROM count_conflict) AS conflicts,
    (SELECT count(*)::int FROM count_conflict WHERE resolved_at IS NOT NULL) AS decisions`);
  return row;
}
async function openConflict(tenant = 'north') {
  const { rows } = await db.query(`SELECT f.id,f.version,array_agg(e.actor ORDER BY e.id) AS actors,
    array_agg(e.id::text ORDER BY e.id) AS events FROM count_conflict f
    JOIN conflict_observation m ON m.conflict_id=f.id JOIN record_event e ON e.id=m.event_id
    WHERE f.tenant_id=$1 AND f.item_id=$2 AND f.resolved_at IS NULL GROUP BY f.id,f.version`, [tenant, item]);
  return rows[0];
}
async function delegate(actor, enabled = true) {
  await db.query(`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by,enabled)
    VALUES ('north','Equipment room',$1,'fixture-coordinator',$2)
    ON CONFLICT (tenant_id,count_id,actor) DO UPDATE SET enabled=EXCLUDED.enabled`, [actor, enabled]);
}
// Resolve any conflict left open with the unassigned delegated reviewer, so the next case starts settled.
async function settle(playwright) {
  const open = await openConflict();
  if (!open) return;
  await delegate('fixture-reviewer');
  const api = await client(playwright, 'reviewer');
  const result = await resolve(api, open.id, await resolution(api, open.version, open.events[0], open.id));
  expect(result.body.disposition).toBe('resolved');
  await api.dispose();
}
test.afterEach(async ({ playwright }) => { await settle(playwright); });

test('H3-02 a queued command against a revision changed without an observation stays pending and sendable', async ({ playwright }) => {
  // Runs first: the south row has no official observation yet.
  const south = await client(playwright, 'otherTenant');
  const { rows: [row] } = await db.query("SELECT official_event FROM shared_row WHERE tenant_id='south' AND item_id=$1", [item]);
  test.skip(row.official_event !== null, 'requires a south row without an official observation');
  const base = (await current(south)).revision;
  const queued = command(await grantFor(south), base, 5);
  // The row revision advances without any Record observation (for example a frozen item change).
  await db.query("UPDATE shared_row SET version_offset=version_offset+1 WHERE tenant_id='south' AND item_id=$1", [item]);
  const before = await effects();
  for (let attempt = 0; attempt < 2; attempt++) {
    const refused = await record(south, queued);
    expect(refused).toMatchObject({ status: 409, body: { disposition: 'stale-revision', operationId: queued.operationId } });
  }
  // Nothing is applied and nothing is settled: the command keeps its original base and stays sendable.
  expect(await effects()).toEqual(before);
  expect((await json(await south.get('/api/operations/' + queued.operationId))).body).toEqual({ disposition: 'unknown' });
  await south.dispose();
});

test('H3-02 two different counters compete and an unassigned delegated reviewer resolves', async ({ playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser'), reviewer = await client(playwright, 'reviewer');
  await delegate('fixture-reviewer');
  expect((await reviewer.get('/api/record-grant')).status()).toBe(403); // not assigned to count anything
  const base = (await current(a)).revision;
  const mine = command(await grantFor(a), base, 21), theirs = command(await grantFor(other), base, 22);
  expect((await record(a, mine)).body.disposition).toBe('recorded');
  expect((await record(other, theirs)).body.disposition).toBe('contested');
  const open = await openConflict();
  expect(open.actors).toEqual(['counter', 'another-counter']);
  // Both counters may inspect; neither may resolve, even though another-counter holds a delegation.
  for (const participant of [a, other]) {
    const view = (await json(await participant.get(`/api/conflicts/${open.id}`))).body;
    expect(view).toMatchObject({ canResolve: false });
    expect(view.grant).toBeUndefined();
  }
  const detail = (await json(await reviewer.get(`/api/conflicts/${open.id}`))).body;
  expect(detail).toMatchObject({ canResolve: true, version: open.version });
  const body = await resolution(reviewer, open.version, open.events[1], open.id);
  const decided = await resolve(reviewer, open.id, body);
  expect(decided.body).toMatchObject({ disposition: 'resolved', quantity: 22 });
  expect((await json(await reviewer.get('/api/operations/' + body.operationId))).body).toEqual(decided.body);
  // Revoking the delegation also withdraws the reviewer's receipt reads.
  await delegate('fixture-reviewer', false);
  expect((await json(await reviewer.get('/api/operations/' + body.operationId))).status).toBe(404);
  expect((await json(await reviewer.get(`/api/conflicts/${open.id}`))).status).toBe(404);
  await delegate('fixture-reviewer');
  const { rows: [decision] } = await db.query('SELECT resolved_by,selected_event::text FROM count_conflict WHERE id=$1', [open.id]);
  expect(decision).toEqual({ resolved_by: 'fixture-reviewer', selected_event: open.events[1] });
  await Promise.all([a.dispose(), other.dispose(), reviewer.dispose()]);
});

test('H3-02 keeps both observations in either delivery order, including equal quantities', async ({ playwright }) => {
  const a = await client(playwright, 'a'), b = await client(playwright, 'b'), reviewer = await client(playwright, 'otherUser');
  for (const [first, second, firstLoose, secondLoose] of [[a, b, 31, 32], [b, a, 33, 33]]) {
    const base = (await current(a)).revision;
    const before = await effects();
    const one = command(await grantFor(first), base, firstLoose);
    const two = command(await grantFor(second), base, secondLoose);
    const recorded = await record(first, one);
    expect(recorded.body).toMatchObject({ disposition: 'recorded', revision: base + 1, quantity: firstLoose });
    const contested = await record(second, two);
    expect(contested.body).toMatchObject({ disposition: 'contested', revision: base + 2, quantity: firstLoose,
      conflict: { version: base + 2 } });
    // A lost contested reply recovers by its original ID.
    expect((await json(await second.get('/api/operations/' + two.operationId))).body).toEqual(contested.body);
    const after = await effects();
    expect(after.events - before.events).toBe(2);
    expect(after.conflicts - before.conflicts).toBe(1);
    const open = await openConflict();
    expect(open.version).toBe(base + 2);
    const { rows: kept } = await db.query(`SELECT e.operation_id,e.observation FROM conflict_observation m
      JOIN record_event e ON e.id=m.event_id WHERE m.conflict_id=$1 ORDER BY e.id`, [open.id]);
    // Both stay distinct even at equal quantity, each with its original base revision.
    expect(kept.map(row => [row.operation_id, row.observation.quantity, row.observation.baseRevision]))
      .toEqual([[one.operationId, firstLoose, base], [two.operationId, secondLoose, base]]);
    const official = await db.query('SELECT quantity,official_event::text FROM shared_row WHERE tenant_id=$1 AND item_id=$2', ['north', item]);
    expect(official.rows[0]).toEqual({ quantity: firstLoose, official_event: open.events[0] });
    const detail = await json(await reviewer.get(`/api/conflicts/${open.id}`));
    expect(detail.body).toMatchObject({ version: base + 2, canResolve: true, resolved: false });
    expect(detail.body.observations.map(o => o.observation.quantity)).toEqual([firstLoose, secondLoose]);
    const chosen = await resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[1], open.id));
    expect(chosen.body).toMatchObject({ disposition: 'resolved', quantity: secondLoose, revision: base + 3, conflict: null });
    expect((await current(a))).toMatchObject({ official_quantity: secondLoose, revision: base + 3 });
  }
  await Promise.all([a.dispose(), b.dispose(), reviewer.dispose()]);
});

test('H3-02 multiple competitors share one versioned conflict and a late competitor opens a new version', async ({ playwright }) => {
  const a = await client(playwright, 'a'), reviewer = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  const grant = await grantFor(a);
  const late = command(grant, base, 44);
  const first = await record(a, command(grant, base, 41));
  expect(first.body.disposition).toBe('recorded');
  const second = await record(a, command(grant, base, 42));
  const third = await record(a, command(grant, base, 43));
  expect([second.body.disposition, third.body.disposition]).toEqual(['contested', 'contested']);
  expect(third.body.conflict.id).toBe(second.body.conflict.id);
  expect(third.body.conflict.version).toBe(second.body.conflict.version + 1);
  const open = await openConflict();
  expect(open.events).toHaveLength(3);
  // The version seen before the third competitor is stale.
  const stale = await resolve(reviewer, open.id, await resolution(reviewer, second.body.conflict.version, open.events[1], open.id));
  expect(stale).toMatchObject({ status: 409, body: { disposition: 'stale-conflict' } });
  const decided = await resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[2], open.id));
  expect(decided.body).toMatchObject({ disposition: 'resolved', quantity: 43 });
  // A command queued against the original base arrives after the decision.
  const arrived = await record(a, late);
  expect(arrived.body).toMatchObject({ disposition: 'contested', quantity: 43 });
  expect(arrived.body.conflict.id).not.toBe(open.id);
  const prior = await db.query('SELECT selected_event::text,resolved_by,resolved_at IS NOT NULL AS done FROM count_conflict WHERE id=$1', [open.id]);
  expect(prior.rows[0]).toEqual({ selected_event: open.events[2], resolved_by: 'another-counter', done: true });
  const next = await openConflict();
  expect(next.events).toEqual([open.events[2], (await db.query('SELECT id::text FROM record_event WHERE operation_id=$1', [late.operationId])).rows[0].id]);
  const detail = await json(await reviewer.get(`/api/conflicts/${next.id}`));
  expect(detail.body.decisions.at(-1)).toMatchObject({ version: open.version, selected: open.events[2], quantity: 43 });
  await Promise.all([a.dispose(), reviewer.dispose()]);
});

test('H3-02 a lost resolution response recovers its original result, once', async ({ playwright }) => {
  const a = await client(playwright, 'a'), reviewer = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  const grant = await grantFor(a);
  await record(a, command(grant, base, 51));
  await record(a, command(grant, base, 52));
  const open = await openConflict();
  const body = await resolution(reviewer, open.version, open.events[1], open.id);
  const lookup = await json(await reviewer.get('/api/operations/' + body.operationId));
  expect(lookup).toMatchObject({ status: 404, body: { disposition: 'unknown' } });
  const before = await effects();
  // Concurrent identical deliveries, then an identical retry after the "lost" reply.
  const [one, two] = await Promise.all([resolve(reviewer, open.id, body), resolve(reviewer, open.id, body)]);
  const again = await resolve(reviewer, open.id, body);
  expect(one.body).toMatchObject({ disposition: 'resolved', operationId: body.operationId, quantity: 52 });
  expect(two.body).toEqual(one.body);
  expect(again.body).toEqual(one.body);
  expect((await json(await reviewer.get('/api/operations/' + body.operationId))).body).toEqual(one.body);
  const changed = await resolve(reviewer, open.id, { ...body, selected: open.events[0] });
  expect(changed).toMatchObject({ status: 409, body: { disposition: 'payload-mismatch' } });
  const after = await effects();
  expect([after.changes - before.changes, after.outcomes - before.outcomes, after.decisions - before.decisions]).toEqual([1, 1, 1]);
  await Promise.all([a.dispose(), reviewer.dispose()]);
});

test('H3-02 concurrent different resolutions settle exactly one choice', async ({ playwright }) => {
  const a = await client(playwright, 'a'), reviewer = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  const grant = await grantFor(a);
  await record(a, command(grant, base, 61));
  await record(a, command(grant, base, 62));
  const open = await openConflict();
  const results = await Promise.all([
    resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[0], open.id)),
    resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[1], open.id))]);
  expect(results.map(r => r.body.disposition).sort()).toEqual(['resolved', 'stale-conflict']);
  const winner = results.find(r => r.body.disposition === 'resolved').body;
  const row = await db.query('SELECT quantity,official_event::text FROM shared_row WHERE tenant_id=$1 AND item_id=$2', ['north', item]);
  expect(row.rows[0]).toEqual({ quantity: winner.quantity, official_event: winner.selected });
  await Promise.all([a.dispose(), reviewer.dispose()]);
});

test('H3-02 only an online delegated nonparticipant in the same tenant may resolve', async ({ playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser'), south = await client(playwright, 'otherTenant');
  const southBefore = await current(south);
  const base = (await current(a)).revision;
  const grant = await grantFor(a);
  await record(a, command(grant, base, 71));
  await record(a, command(grant, base, 72));
  const open = await openConflict();
  // A participant cannot resolve even if delegated.
  await delegate('counter');
  expect((await json(await a.get(`/api/conflicts/${open.id}`))).body.canResolve).toBe(false);
  expect((await resolve(a, open.id, await resolution(a, open.version, open.events[0]))).status).toBe(403);
  await delegate('counter', false);
  // A revoked delegation is denied at the request.
  await delegate('another-counter', false);
  expect((await json(await other.get(`/api/conflicts/${open.id}`))).body.canResolve).toBe(false);
  expect((await resolve(other, open.id, await resolution(other, open.version, open.events[0]))).status).toBe(403);
  await delegate('another-counter');
  // Another tenant can neither see nor resolve this conflict, and its row is independent.
  expect((await json(await south.get(`/api/conflicts/${open.id}`))).status).toBe(404);
  // Another tenant's row is independent: recording there opens no conflict here.
  expect(await current(south)).toEqual({ ...southBefore, lease: expect.anything() });
  const southRecorded = await record(south, command(await grantFor(south), southBefore.revision, 7));
  expect(southRecorded.body).toMatchObject({ disposition: 'recorded', quantity: 7, revision: southBefore.revision + 1 });
  expect(await openConflict('south')).toBeUndefined();
  // A selection outside this conflict is refused without effect: another tenant's observation,
  // and a same-tenant observation that is not a member.
  const foreign = (await db.query('SELECT id::text FROM record_event WHERE operation_id=$1', [southRecorded.body.operationId])).rows[0].id;
  const nonMember = (await db.query("SELECT id::text FROM record_event WHERE tenant_id='north' AND NOT (id::text = ANY($1)) ORDER BY id LIMIT 1", [open.events])).rows[0].id;
  for (const outside of [foreign, nonMember]) {
    const untouched = await effects();
    expect((await resolve(other, open.id, await resolution(other, open.version, outside, open.id))).status).toBe(422);
    expect(await effects()).toEqual(untouched);
  }
  expect((await resolve(south, open.id, await resolution(south, open.version, open.events[0]))).status).toBe(403);
  // A session without current reauthentication is rejected even with a delegated capability.
  const offline = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('otherUser', false) });
  expect((await resolve(offline, open.id, await resolution(other, open.version, open.events[0]))).status).toBe(401);
  await Promise.all([a.dispose(), other.dispose(), south.dispose(), offline.dispose()]);
});

test('H3-02 independent rows merge without a conflict', async ({ playwright }) => {
  const a = await client(playwright, 'a');
  const base = (await current(a)).revision;
  const { rows: [{ secret }] } = await db.query('SELECT secret FROM command_authority WHERE singleton');
  const issued = Number(process.env.SPECTOV_SESSION_ISSUED_a);
  const signature = createHmac('sha256', secret).update(JSON.stringify(['north', 'counter', 'fixture-second', issued])).digest('hex');
  const secondRow = (await db.query("SELECT i.revision+r.version_offset AS revision FROM shared_row r JOIN stocktake_item i ON i.id=r.item_id WHERE r.tenant_id='north' AND r.item_id='fixture-second'")).rows[0].revision;
  const elsewhere = { ...command({ issued, signature }, secondRow, 9), itemId: 'fixture-second' };
  const [here, there] = await Promise.all([record(a, command(await grantFor(a), base, 81)), record(a, elsewhere)]);
  expect([here.body.disposition, there.body.disposition]).toEqual(['recorded', 'recorded']);
  expect(await openConflict()).toBeUndefined();
  await a.dispose();
});

test('H3-02 revocation and closure committed before a waiting resolution are enforced at commit', async ({ playwright }) => {
  const a = await client(playwright, 'a'), reviewer = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  const grant = await grantFor(a);
  await record(a, command(grant, base, 91));
  await record(a, command(grant, base, 92));
  const open = await openConflict();
  const waitForLock = async () => {
    for (let i = 0; i < 300; i++) {
      const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'");
      if (rows[0].n) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('resolution did not wait for the count lock');
  };
  const hold = await db.connect();
  try {
    // Revocation commits while the resolution waits on the count.
    await hold.query('BEGIN');
    await hold.query("SELECT 1 FROM shared_count WHERE tenant_id='north' AND count_id='Equipment room' FOR UPDATE");
    const waiting = resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[0], open.id));
    await waitForLock();
    await db.query("UPDATE conflict_resolver SET enabled=false WHERE tenant_id='north' AND actor='another-counter'");
    await hold.query('COMMIT');
    expect((await waiting).status).toBe(403);
    expect((await openConflict()).id).toBe(open.id);
    await delegate('another-counter');

    // Closure commits in the same transaction that holds the count. The waiting resolution sees it closed.
    await hold.query('BEGIN');
    await hold.query("SELECT 1 FROM shared_count WHERE tenant_id='north' AND count_id='Equipment room' FOR UPDATE");
    const late = resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[0], open.id));
    await waitForLock();
    await hold.query("UPDATE shared_count SET is_open=false WHERE tenant_id='north' AND count_id='Equipment room'");
    await hold.query('COMMIT');
    const closed = await late;
    expect(closed).toMatchObject({ status: 409, body: { disposition: 'closed' } });
    expect((await openConflict()).id).toBe(open.id);
    // The refusal is a durable receipt: a lost reply recovers it by the same ID.
    const receipt = await json(await reviewer.get('/api/operations/' + closed.body.operationId));
    expect(receipt.body).toEqual(closed.body);
    // Reopening keeps the H3-01 fence. A grant issued before closure cannot resolve, even as a new operation.
    await db.query("UPDATE shared_count SET is_open=true WHERE tenant_id='north' AND count_id='Equipment room'");
    const fenced = await resolve(reviewer, open.id, await resolution(reviewer, open.version, open.events[0], open.id));
    expect(fenced).toMatchObject({ status: 409, body: { disposition: 'closed' } });
    expect((await openConflict()).id).toBe(open.id);
  } finally {
    // Reopen for the following cases. The fixture count was never closed before this case.
    await hold.query("UPDATE shared_count SET is_open=true,invalidated_at=NULL WHERE tenant_id='north' AND count_id='Equipment room'").catch(() => {});
    hold.release();
  }
  await Promise.all([a.dispose(), reviewer.dispose()]);
});

async function stored(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('heads', 'readonly');
      const keys = tx.objectStore('heads').getAllKeys(), values = tx.objectStore('heads').getAll();
      tx.oncomplete = () => { open.result.close(); resolve(keys.result.map((key, i) => ({ key, value: values.result[i] }))); };
    };
  }));
}
const status = page => page.getByRole('status', { name: 'Recording status' });

test('H3-02 two profiles converge after one explicit resolution recovered from a lost response', async ({ browser }) => {
  const contexts = await Promise.all(['a', 'b', 'otherUser'].map(actor =>
    browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders(actor) })));
  const [pageA, pageB, pageR] = await Promise.all(contexts.map(context => context.newPage()));
  await Promise.all([pageA.goto('/'), pageB.goto('/'), pageR.goto('/')]);
  const base = (await db.query("SELECT i.revision+r.version_offset AS r FROM shared_row r JOIN stocktake_item i ON i.id=r.item_id WHERE r.tenant_id='north' AND r.item_id=$1", [item])).rows[0].r;
  // A saves a private draft that is never recorded. It must not be recorded later without review.
  await pageA.getByLabel('Calculator mode').selectOption('units');
  await pageA.getByLabel('Loose units', { exact: true }).fill('17');
  const quiet = await effects();
  await pageA.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(pageA.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await pageA.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(pageA.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  await pageA.getByRole('button', { name: 'Refresh shared count' }).click();
  // Reads, private drafts and draft sync create no observation, conflict or receipt.
  expect(await effects()).toEqual(quiet);
  // B records offline; the queued command keeps its original base.
  await pageB.getByLabel('Calculator mode').selectOption('units');
  await pageB.getByLabel('Loose units', { exact: true }).fill('12');
  await contexts[1].setOffline(true);
  await pageB.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(pageB)).toHaveText('Record Count queued on this device.');
  // The resolver records nothing, so it stays a nonparticipant. A second profile of the
  // counter records online first through the API.
  const other = await contexts[0].request.post('/api/recordings', { data: command(
    (await (await contexts[0].request.get('/api/record-grant')).json()).grant, base, 11) });
  expect((await other.json()).disposition).toBe('recorded');
  await contexts[1].setOffline(false);
  await pageB.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(pageB)).toContainText('competing observation');
  await expect(pageB.getByRole('status', { name: 'Conflict status' })).toContainText('Official quantity contested');
  const { rows: [kept] } = await db.query(`SELECT e.observation FROM record_event e WHERE e.observation->>'quantity'='12' ORDER BY e.id DESC LIMIT 1`);
  expect(kept.observation.baseRevision).toBe(base);
  // B participated, so it may inspect but not resolve.
  await pageB.getByRole('button', { name: 'Inspect conflict' }).click();
  await expect(pageB.getByRole('region', { name: 'Conflict' })).toContainText('A delegated reviewer who did not record it');
  await expect(pageB.getByRole('button', { name: /Choose observation/ })).toHaveCount(0);

  // The reviewer resolves online; the first reply is lost after the server commits.
  await pageR.getByRole('button', { name: 'Refresh shared count' }).click();
  await pageR.getByRole('button', { name: 'Inspect conflict' }).click();
  let operationId;
  let atDispatch;
  await pageR.route('**/api/conflicts/*/resolve', async route => {
    operationId = route.request().postDataJSON().operationId;
    // The intent is already durable in IndexedDB when the request leaves the page.
    atDispatch = (await stored(pageR)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'))
      .map(entry => [entry.value.command.operationId, entry.value.disposition]);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  });
  await pageR.getByRole('button', { name: /Choose observation 12 / }).click();
  await expect(status(pageR)).toContainText('Check its outcome');
  expect(atDispatch).toEqual([[operationId, 'unknown']]);
  const staged = (await stored(pageR)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'));
  expect(staged.map(entry => [entry.value.command.operationId, entry.value.disposition])).toEqual([[operationId, 'unknown']]);
  await pageR.unroute('**/api/conflicts/*/resolve');
  await pageR.reload();
  await pageR.getByRole('button', { name: 'Check resolution outcome' }).click();
  await expect(status(pageR)).toHaveText('Server confirmed the resolution.');
  const settled = (await stored(pageR)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'));
  expect(settled.map(entry => entry.value.disposition)).toEqual(['resolved']);
  const decisions = await db.query(`SELECT count(*)::int AS n FROM command_outcome WHERE operation_id=$1`, [operationId]);
  expect(decisions.rows[0].n).toBe(1);
  await expect(pageR.getByLabel('Official quantity', { exact: true })).toHaveText('12');

  // Both counter profiles converge on the authoritative row and cursor.
  const { rows: [truth] } = await db.query(`SELECT c.cursor,r.quantity,i.revision+r.version_offset AS revision
    FROM shared_count c JOIN shared_row r USING (tenant_id,count_id) JOIN stocktake_item i ON i.id=r.item_id
    WHERE c.tenant_id='north' AND r.item_id=$1`, [item]);
  for (const page of [pageA, pageB]) {
    // An interrupted pull leaves the cached cursor untouched.
    const cached = (await stored(page)).find(entry => JSON.stringify(entry.key).includes('"shared"'))?.value;
    await page.route('**/api/counts/*/changes*', route => route.abort());
    await page.getByRole('button', { name: 'Refresh shared count' }).click();
    await expect(status(page)).toContainText('Check its outcome');
    expect((await stored(page)).find(entry => JSON.stringify(entry.key).includes('"shared"'))?.value).toEqual(cached);
    await page.unroute('**/api/counts/*/changes*');
    await page.getByRole('button', { name: 'Refresh shared count' }).click();
    await expect(page.getByText(`Shared official quantity ${truth.quantity} · revision ${truth.revision}`)).toBeVisible();
    await expect(page.getByRole('status', { name: 'Conflict status' })).toHaveCount(0);
    const shared = (await stored(page)).find(entry => JSON.stringify(entry.key).includes('"shared"')).value;
    expect(shared.cursor).toBe(truth.cursor);
    expect(shared.rows.find(row => row.itemId === item)).toMatchObject({ quantity: truth.quantity, revision: truth.revision });
  }

  // A's private draft is now stale. It opens blank and offers an explicit, compared choice.
  await pageA.reload();
  const review = pageA.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`official quantity is now 12 at revision ${truth.revision}`);
  await expect(review).toContainText(`Your draft from revision ${base}: 17 units`);
  await expect(pageA.getByLabel('Loose units', { exact: true })).toHaveValue('');
  const draftsBefore = (await stored(pageA)).filter(entry => entry.value?.loose === '17' && entry.value.itemVersion === base);
  expect(draftsBefore.length).toBeGreaterThan(0);
  await review.getByRole('button', { name: `Continue this draft at revision ${truth.revision}` }).click();
  await expect(pageA.getByLabel('Loose units', { exact: true })).toHaveValue('17');
  await pageA.getByRole('button', { name: 'Record Count', exact: true }).click();
  await pageA.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(pageA)).toHaveText('Server confirmed Record Count.');
  const { rows: [latest] } = await db.query(`SELECT observation FROM record_event ORDER BY id DESC LIMIT 1`);
  expect(latest.observation).toMatchObject({ quantity: 17, baseRevision: truth.revision });
  // The stale original is preserved on the device.
  expect((await stored(pageA)).filter(entry => entry.value?.loose === '17' && entry.value.itemVersion === base)).toEqual(draftsBefore);
  await Promise.all(contexts.map(context => context.close()));
});

test('H3-02 N-g review list is limited to current delegations in the same tenant', async ({ playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser'), reviewer = await client(playwright, 'reviewer'),
    south = await client(playwright, 'otherTenant');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 101));
  await record(other, command(await grantFor(other), base, 102));
  const open = await openConflict();
  // Assigned counters without a delegation, and other tenants, get no review list.
  await delegate('counter', false);
  for (const denied of [a, south]) expect((await denied.get('/api/review')).status()).toBe(403);
  await delegate('fixture-reviewer');
  const listed = (await json(await reviewer.get('/api/review'))).body;
  expect(listed).toMatchObject({ scope: JSON.stringify(['north', 'fixture-reviewer']), counts: ['Equipment room'],
    lease: { qualified: true } });
  expect(listed.conflicts).toEqual([expect.objectContaining({ id: open.id, itemId: item, version: open.version, countId: 'Equipment room' })]);
  await delegate('fixture-reviewer', false);
  expect((await reviewer.get('/api/review')).status()).toBe(403);
  await delegate('fixture-reviewer');
  const stale = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer', false) });
  expect((await stale.get('/api/review')).status()).toBe(401);
  await Promise.all([a.dispose(), other.dispose(), reviewer.dispose(), south.dispose(), stale.dispose()]);
});

test('H3-02 N-g an unassigned delegated Reviewer resolves from the review screen and recovers a lost reply', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 111));
  await record(other, command(await grantFor(other), base, 112));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Conflict review', level: 1 })).toBeVisible();
  const list = page.getByRole('list', { name: 'Open conflicts' });
  await expect(list).toContainText(`Equipment room · version ${open.version}`);
  // Keyboard operation through the accessibility tree.
  await list.getByRole('button', { name: 'Inspect conflict for Training cones' }).focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Conflict', exact: true });
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await expect(panel).toContainText('recorded by counter');
  await expect(panel).toContainText('recorded by another-counter');
  let operationId, atDispatch;
  await page.route('**/api/conflicts/*/resolve', async route => {
    operationId = route.request().postDataJSON().operationId;
    atDispatch = (await stored(page)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'))
      .map(entry => [entry.value.command.operationId, entry.value.disposition]);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  });
  await panel.getByRole('button', { name: /Choose observation 112 / }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toContainText('Check its outcome');
  expect(atDispatch).toEqual([[operationId, 'unknown']]);
  await page.unroute('**/api/conflicts/*/resolve');
  await page.reload();
  await page.getByRole('button', { name: 'Check resolution outcome' }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toHaveText('Server confirmed the resolution.');
  await expect(page.getByText('No open conflicts.')).toBeVisible();
  const saved = (await stored(page)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'));
  expect(saved.map(entry => [entry.value.command.operationId, entry.value.disposition])).toEqual([[operationId, 'resolved']]);
  const { rows: [decision] } = await db.query('SELECT resolved_by,selected_event::text FROM count_conflict WHERE id=$1', [open.id]);
  expect(decision).toEqual({ resolved_by: 'fixture-reviewer', selected_event: open.events[1] });
  expect((await db.query('SELECT count(*)::int AS n FROM command_outcome WHERE operation_id=$1', [operationId])).rows[0].n).toBe(1);
  // Without a current delegation the Reviewer gets no review screen.
  await delegate('fixture-reviewer', false);
  await page.reload();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conflict review' })).toHaveCount(0);
  await delegate('fixture-reviewer');
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

test('H3-02 a changed row keeps unsaved input, and a continued draft survives reload', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  const other = await client(playwright, 'b');
  await page.goto('/');
  const loose = page.getByLabel('Loose units', { exact: true });
  await page.getByLabel('Calculator mode').selectOption('units');
  await loose.fill('5');
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  const base = (await current(other)).revision;
  expect((await record(other, command(await grantFor(other), base, 9))).body.disposition).toBe('recorded');
  // Unsaved input, then an online Record Count that finds the row changed.
  await loose.fill('6');
  const before = await effects();
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText('Your unsaved input: 6 units');
  await expect(review).toContainText(`Your draft from revision ${base}: 5 units`);
  // Only continuing the unsaved input is offered; nothing was queued or recorded.
  await expect(review.getByRole('button', { name: `Continue this draft at revision ${base + 1}` })).toBeDisabled();
  await expect(review.getByRole('button', { name: 'Start from the current official quantity' })).toBeDisabled();
  expect((await stored(page)).filter(entry => entry.value?.command)).toEqual([]);
  expect(await effects()).toEqual(before);
  await review.getByRole('button', { name: `Continue my unsaved input at revision ${base + 1}` }).click();
  await expect(loose).toHaveValue('6');
  await expect(review).toHaveCount(0);
  // The continued draft is the current head after a reload, and the earlier draft is kept.
  await page.reload();
  await expect(loose).toHaveValue('6');
  await expect(page.getByRole('region', { name: 'Changed since viewed' })).toHaveCount(0);
  const drafts = (await stored(page)).filter(entry => entry.value?.loose && entry.value.itemId === item && !entry.value.command);
  expect(drafts.map(entry => [entry.value.loose, entry.value.itemVersion]).sort()).toEqual([['5', base], ['6', base + 1]]);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  const { rows: [latest] } = await db.query('SELECT observation FROM record_event ORDER BY id DESC LIMIT 1');
  expect(latest.observation).toMatchObject({ quantity: 6, baseRevision: base + 1 });
  await context.close();
  await other.dispose();
});

test('H3-02 a refused resolution attempt can be replaced only with fresher authority and stays in history', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 121));
  await record(other, command(await grantFor(other), base, 122));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Conflict review', level: 1 })).toBeVisible();
  // The app creates its version-2 store on first use; plant only after that.
  await expect.poll(() => page.evaluate(async () =>
    (await indexedDB.databases()).find(d => d.name === 'spectov-checkpoints')?.version)).toBe(2);
  const reviewKey = JSON.stringify([JSON.stringify(['north', 'fixture-reviewer']), 'review']);
  const issued = Number(process.env.SPECTOV_SESSION_ISSUED_reviewer);
  const plant = (grantIssued, disposition, selected) => page.evaluate(({ reviewKey, id, version, grantIssued, disposition, selected }) =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open('spectov-checkpoints', 2);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => { request.transaction.abort(); };
      request.onsuccess = () => {
        const tx = request.result.transaction('heads', 'readwrite');
        const signature = 'f'.repeat(64);
        tx.objectStore('heads').put({ conflictId: id, disposition, command: { operationId: signature + '.' + crypto.randomUUID(),
          grant: { issued: grantIssued, signature }, version, selected } }, [reviewKey, ['resolution', id, version]]);
        tx.oncomplete = () => { request.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    }), { reviewKey, id: open.id, version: open.version, grantIssued, disposition, selected });
  const inspect = async () => {
    await page.reload();
    await page.getByRole('button', { name: 'Inspect conflict for Training cones' }).click();
  };
  // A refusal under the same session is not replaced: a different choice is reported as pending.
  await plant(issued, 'closed', open.events[0]);
  await inspect();
  await page.getByRole('button', { name: /Choose observation 122 / }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toContainText('already pending');
  // An older refused attempt is replaced by fresh authority and kept as history.
  await plant(issued - 60_000, 'closed', open.events[0]);
  await inspect();
  await page.getByRole('button', { name: /Choose observation 122 / }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toHaveText('Server confirmed the resolution.');
  const entries = (await stored(page)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'));
  expect(entries.map(entry => [entry.key[1].length, entry.value.disposition]).sort()).toEqual([[3, 'resolved'], [5, 'closed']]);
  const { rows: [decision] } = await db.query('SELECT resolved_by,selected_event::text FROM count_conflict WHERE id=$1', [open.id]);
  expect(decision).toEqual({ resolved_by: 'fixture-reviewer', selected_event: open.events[1] });
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

test('H3-02 a Reviewer whose delegation is revoked sees no resolvable conflicts and is not locked out', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 131));
  await record(other, command(await grantFor(other), base, 132));
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Inspect conflict for Training cones' }).click();
  await expect(page.getByRole('button', { name: /Choose observation 132 / })).toBeVisible();
  await delegate('fixture-reviewer', false);
  const before = await effects();
  await page.getByRole('button', { name: /Choose observation 132 / }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toHaveText('Your review delegation is not current. Pending resolutions remain on this device.');
  await expect(page.getByRole('heading', { name: 'Conflict review', level: 1 })).toBeVisible();
  await expect(page.getByText('No open conflicts.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conflict', exact: true })).toHaveCount(0);
  expect(await effects()).toEqual(before);
  await delegate('fixture-reviewer');
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

// ---- Draft lifecycle: durable, discoverable and recoverable across review, edits, reloads and restarts ----
async function snapshot(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(['heads', 'claims'], 'readonly');
      const read = name => ({ keys: tx.objectStore(name).getAllKeys(), values: tx.objectStore(name).getAll() });
      const heads = read('heads'), claims = read('claims');
      tx.oncomplete = () => {
        open.result.close();
        const pairs = ({ keys, values }) => keys.result.map((key, i) => [JSON.stringify(key), JSON.stringify(values.result[i])]);
        resolve({ heads: pairs(heads), claims: pairs(claims) });
      };
    };
  }));
}
// Holds the next draft continuation after server validation, before its local write, and signals arrival.
async function holdContinuation(page) {
  await page.evaluate(() => {
    const query = navigator.locks.query.bind(navigator.locks);
    window.reached = false;
    window.held = new Promise(resolve => { window.release = resolve; });
    navigator.locks.query = async () => { const result = await query(); window.reached = true; await window.held; return result; };
  });
}
async function heads(page) {
  return (await stored(page)).filter(entry => entry.value?.itemId === item && typeof entry.value.loose === 'string' && !entry.value.command)
    .map(entry => ({ key: entry.key, loose: entry.value.loose, itemVersion: entry.value.itemVersion, source: entry.value.source,
      generation: entry.value.generation, operations: entry.value.operations ?? [] }));
}
const units = async (page, value) => {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(value);
};
const saveDraft = async page => {
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
};
async function advanceElsewhere(playwright, loose) {
  const other = await client(playwright, 'b');
  const base = (await current(other)).revision;
  expect((await record(other, command(await grantFor(other), base, loose))).body.disposition).toBe('recorded');
  await other.dispose();
  return base + 1;
}

async function continueRecordEditSave(page, playwright) {
  await units(page, '5');
  await saveDraft(page);
  const base = (await current(await client(playwright, 'a'))).revision;
  const revision = await advanceElsewhere(playwright, 9);
  await page.reload();
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`Your draft from revision ${base}: 5 units`);
  await review.getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  const events = (await effects()).events;
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  expect((await effects()).events).toBe(events + 1);
  await units(page, '777');
  await saveDraft(page);
  return { base, revision };
}

test('H3-02 drafts: a continued, recorded, edited and saved draft is restored, discoverable and reopenable', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  const { base, revision } = await continueRecordEditSave(page, playwright);
  const events = (await effects()).events;
  await page.reload();
  const loose = page.getByLabel('Loose units', { exact: true });
  await expect(loose).toHaveValue('777');
  // IndexedDB holds the latest save at the new revision and the original stale draft untouched.
  const kept = await heads(page);
  expect(kept.find(h => h.loose === '777')).toMatchObject({ itemVersion: revision + 1 });
  expect(kept.some(h => h.loose === '5' && h.itemVersion === base)).toBe(true);
  // Discover: the earlier draft is offered on request; continuing it does not replace 777.
  await page.getByRole('button', { name: /Show drafts from earlier revisions/ }).click();
  const earlier = page.getByRole('region', { name: 'Drafts from earlier revisions' });
  await expect(earlier).toContainText(`Your draft from revision ${base}: 5 units`);
  await earlier.getByRole('button', { name: `Continue this draft at revision ${revision + 1}` }).click();
  await expect(loose).toHaveValue('5');
  // Reopen: the 777 draft is listed and opens with its exact value.
  await page.getByRole('button', { name: 'Find drafts' }).click();
  const picker = page.getByRole('list', { name: 'Drafts' });
  const seven = (await heads(page)).find(h => h.loose === '777');
  await picker.getByRole('button', { name: `Open local draft ${seven.source.slice(0, 8)} · save ${seven.generation}` }).click();
  await expect(loose).toHaveValue('777');
  await page.reload();
  await expect(loose).toHaveValue('777');
  // Editing and saving the reopened draft: a reload restores exactly the latest save.
  await units(page, '778');
  await saveDraft(page);
  await page.reload();
  await expect(loose).toHaveValue('778');
  // Nothing was recorded or sent by any of this, and every draft is still stored.
  expect((await effects()).events).toBe(events);
  const finalHeads = await heads(page);
  expect(finalHeads.filter(h => h.loose === '778' && h.source === seven.source)).toHaveLength(1);
  expect(finalHeads.some(h => h.loose === '5' && h.itemVersion === base)).toBe(true);
  expect(finalHeads.some(h => h.loose === '5' && h.itemVersion === revision + 1)).toBe(true);
  await context.close();
});

test('H3-02 drafts: saving new input instead of continuing keeps the earlier draft discoverable', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '5');
  await saveDraft(page);
  const base = (await current(await client(playwright, 'a'))).revision;
  const revision = await advanceElsewhere(playwright, 9);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Changed since viewed' })).toContainText(`Your draft from revision ${base}: 5 units`);
  const events = (await effects()).events;
  await units(page, '6');
  await expect(page.getByRole('status', { name: 'Unsaved input' })).toContainText('Save your current input');
  await saveDraft(page);
  await page.reload();
  const loose = page.getByLabel('Loose units', { exact: true });
  await expect(loose).toHaveValue('6');
  await page.getByRole('button', { name: 'Show drafts from earlier revisions (1)' }).click();
  const earlier = page.getByRole('region', { name: 'Drafts from earlier revisions' });
  await expect(earlier).toContainText(`Your draft from revision ${base}: 5 units`);
  await earlier.getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await expect(loose).toHaveValue('5');
  const six = (await heads(page)).find(h => h.loose === '6');
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await page.getByRole('list', { name: 'Drafts' }).getByRole('button', { name: `Open local draft ${six.source.slice(0, 8)} · save ${six.generation}` }).click();
  await expect(loose).toHaveValue('6');
  const all = await heads(page);
  expect(all.filter(h => h.loose === '5' && h.itemVersion === base).length).toBeGreaterThan(0);
  expect(all.filter(h => h.loose === '5' && h.itemVersion === revision)).toHaveLength(1);
  expect(all.filter(h => h.loose === '6' && h.itemVersion === revision)).toHaveLength(1);
  expect((await effects()).events).toBe(events);
  await context.close();
});

for (const ending of ['graceful close', 'browser termination']) {
  test(`H3-02 drafts: the latest saved draft survives ${ending} and restart`, async ({ playwright }, info) => {
    const profile = info.outputPath('profile');
    const launch = () => playwright.chromium.launchPersistentContext(profile, {
      channel: process.env.H1_BROWSER_CHANNEL, baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
    let context = await launch();
    let page = await context.newPage();
    await page.goto('/');
    const { revision } = await continueRecordEditSave(page, playwright);
    const saved = await heads(page);
    if (ending === 'browser termination') {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Browser.crash').catch(() => {});
    }
    await context.close().catch(() => {});
    context = await launch();
    page = await context.newPage();
    await page.goto('/');
    await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('777');
    expect(await heads(page)).toEqual(saved);
    expect(saved.find(h => h.loose === '777')).toMatchObject({ itemVersion: revision + 1 });
    await context.close();
  });
}

test('H3-02 drafts: a pending command keeps its base and is never sent automatically across a revision change', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  const posts = [];
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/recordings')) posts.push(request.url()); });
  await page.goto('/');
  await units(page, '8');
  const base = (await current(await client(playwright, 'a'))).revision;
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  await context.setOffline(false);
  const queued = (await stored(page)).find(entry => entry.value?.command)?.value.command;
  expect(queued).toMatchObject({ baseRevision: base, loose: '8' });
  const revision = await advanceElsewhere(playwright, 9);
  const events = (await effects()).events;
  await page.reload();
  // The sent values are not offered for recording again, and nothing is delivered automatically.
  await expect(page.getByRole('button', { name: 'Send recording' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Changed since viewed' })).toHaveCount(0);
  expect(posts).toEqual([]);
  expect((await effects()).events).toBe(events);
  // A new draft at the new revision is saved and restored beside the pending command.
  await units(page, '4');
  await saveDraft(page);
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('4');
  expect((await stored(page)).find(entry => entry.value?.command)?.value).toMatchObject({ command: queued });
  expect(posts).toEqual([]);
  // Only the explicit send delivers it, with its original base, as a competing observation.
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toContainText('competing observation');
  expect(posts).toHaveLength(1);
  const { rows: [sent] } = await db.query('SELECT observation FROM record_event WHERE operation_id=$1', [queued.operationId]);
  expect(sent.observation).toMatchObject({ quantity: 8, baseRevision: base });
  expect(revision).toBeGreaterThan(base);
  await context.close();
});

test('H3-02 drafts: a delayed continuation in another tab never overwrites a newer saved draft', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const tabA = await context.newPage();
  await tabA.goto('/');
  await units(tabA, '5');
  await saveDraft(tabA);
  const base = (await current(await client(playwright, 'a'))).revision;
  const revision = await advanceElsewhere(playwright, 9);
  await tabA.reload();
  await units(tabA, '6');
  await saveDraft(tabA);
  // Continue the earlier draft beside the current one: it opens as a sibling.
  await tabA.getByRole('button', { name: /Show drafts from earlier revisions/ }).click();
  await tabA.getByRole('region', { name: 'Drafts from earlier revisions' })
    .getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await expect(tabA.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  // Find drafts offers the other current draft, not the open sibling.
  const openSibling = (await heads(tabA)).find(h => h.loose === '5' && h.itemVersion === revision);
  const six = (await heads(tabA)).find(h => h.loose === '6');
  await tabA.getByRole('button', { name: 'Find drafts' }).click();
  const picker = tabA.getByRole('list', { name: 'Drafts' });
  await expect(picker.getByRole('button', { name: `Open local draft ${six.source.slice(0, 8)} · save ${six.generation}` })).toBeVisible();
  await expect(picker.getByRole('button', { name: new RegExp(openSibling.source.slice(0, 8)) })).toHaveCount(0);
  // Tab A starts another continuation and is held after server validation, before its local write.
  await holdContinuation(tabA);
  await tabA.getByRole('button', { name: /Show drafts from earlier revisions/ }).click();
  await tabA.getByRole('region', { name: 'Drafts from earlier revisions' })
    .getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await tabA.waitForFunction(() => window.reached === true);
  // Tab B takes the revision slot, records it to a newer revision, saves 777 and closes.
  const tabB = await context.newPage();
  await tabB.goto('/');
  await tabB.getByRole('button', { name: 'Take ownership' }).click();
  await expect(tabB.getByLabel('Loose units', { exact: true })).toHaveValue('6');
  await tabB.getByRole('button', { name: 'Record Count', exact: true }).click();
  await tabB.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(tabB)).toHaveText('Server confirmed Record Count.');
  await units(tabB, '777');
  await saveDraft(tabB);
  const events = (await effects()).events;
  await tabB.close();
  // Tab A resumes against its outdated revision: it writes nothing at all.
  const before = await snapshot(tabA);
  await tabA.evaluate(() => window.release());
  await expect(tabA.getByRole('status', { name: 'Draft review' })).toContainText('reload to compare again');
  expect(await snapshot(tabA)).toEqual(before);
  const stored777 = (await heads(tabA)).filter(h => h.loose === '777');
  expect(stored777).toHaveLength(1);
  expect(stored777[0].itemVersion).toBe(revision + 1);
  await tabA.reload();
  await expect(tabA.getByLabel('Loose units', { exact: true })).toHaveValue('777');
  // Earlier work is all still stored, and nothing further was recorded.
  const all = await heads(tabA);
  expect(all.some(h => h.loose === '5' && h.itemVersion === base)).toBe(true);
  expect(all.some(h => h.loose === '5' && h.itemVersion === revision)).toBe(true);
  expect((await effects()).events).toBe(events);
  await context.close();
});

test('H3-02 drafts: a delayed continuation writes nothing when a newer draft is in a sibling slot', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const tabA = await context.newPage();
  await tabA.goto('/');
  await units(tabA, '5');
  await saveDraft(tabA);
  const revision = await advanceElsewhere(playwright, 9);
  await tabA.reload();
  await units(tabA, '6');
  await saveDraft(tabA);
  // Tab A starts continuing the earlier draft and is held after server validation.
  await holdContinuation(tabA);
  await tabA.getByRole('button', { name: /Show drafts from earlier revisions/ }).click();
  await tabA.getByRole('region', { name: 'Drafts from earlier revisions' })
    .getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await tabA.waitForFunction(() => window.reached === true);
  // Tab B cannot own A's draft, so it saves a separate sibling draft, records it and saves 777 there.
  const tabB = await context.newPage();
  await tabB.goto('/');
  await expect(tabB.getByText('This draft is read-only in this tab.')).toBeVisible();
  await tabB.getByRole('button', { name: 'Save as a separate draft' }).click();
  await expect(tabB.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await tabB.getByRole('button', { name: 'Record Count', exact: true }).click();
  await tabB.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(tabB)).toHaveText('Server confirmed Record Count.');
  await units(tabB, '777');
  await saveDraft(tabB);
  const newer = (await heads(tabB)).find(h => h.loose === '777');
  expect(Array.isArray(newer.key)).toBe(true);
  expect(newer.itemVersion).toBe(revision + 1);
  const events = (await effects()).events;
  await tabB.close();
  // Tab A resumes: zero writes, and it says why.
  const before = await snapshot(tabA);
  await tabA.evaluate(() => window.release());
  await expect(tabA.getByRole('status', { name: 'Draft review' })).toContainText('reload to compare again');
  expect(await snapshot(tabA)).toEqual(before);
  // After a reload the 777 sibling is offered by Find drafts and opens exactly.
  await tabA.reload();
  await tabA.getByRole('button', { name: 'Find drafts' }).click();
  await tabA.getByRole('list', { name: 'Drafts' })
    .getByRole('button', { name: `Open local draft ${newer.source.slice(0, 8)} · save ${newer.generation}` }).click();
  await expect(tabA.getByLabel('Loose units', { exact: true })).toHaveValue('777');
  expect((await effects()).events).toBe(events);
  await context.close();
});

test('H3-02 N-g refreshing the review list clears a conflict that is no longer listed', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 141));
  await record(other, command(await grantFor(other), base, 142));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Inspect conflict for Training cones' }).click();
  await expect(page.getByRole('button', { name: /Choose observation 142 / })).toBeVisible();
  // Another delegated reviewer settles it meanwhile, so the refreshed list no longer contains it.
  await delegate('counter');
  const resolver = await client(playwright, 'b');
  expect((await resolve(resolver, open.id, await resolution(resolver, open.version, open.events[1], open.id))).status).toBe(403);
  await delegate('counter', false);
  const second = await client(playwright, 'reviewer');
  expect((await resolve(second, open.id, await resolution(second, open.version, open.events[0], open.id))).body.disposition).toBe('resolved');
  await page.getByRole('button', { name: 'Refresh conflicts' }).click();
  await expect(page.getByText('No open conflicts.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Conflict', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Choose observation/ })).toHaveCount(0);
  await context.close();
  await Promise.all([a.dispose(), other.dispose(), resolver.dispose(), second.dispose()]);
});

// ---- One regression per defect class found in the 647ee3a review ----
const scopeKey = JSON.stringify([JSON.stringify(['north', 'counter']), item]);
const putRecord = (page, store, key, value) => page.evaluate(({ store, key, value }) => new Promise((resolve, reject) => {
  const open = indexedDB.open('spectov-checkpoints', 2);
  open.onerror = () => reject(open.error);
  open.onupgradeneeded = () => open.transaction.abort();
  open.onsuccess = () => {
    const tx = open.result.transaction(store, 'readwrite');
    tx.objectStore(store).put(value, key);
    tx.oncomplete = () => { open.result.close(); resolve(); };
    tx.onabort = () => reject(tx.error);
  };
}), { store, key, value });

test('H3-02 class A: queue completion never acknowledges input typed while it was pending', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '31');
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let reached = false;
  await page.route('**/api/counts/*/changes*', async route => { reached = true; await gate; await route.continue(); });
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect.poll(() => reached).toBe(true);
  await page.getByLabel('Loose units', { exact: true }).fill('99');
  release();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  // The explicit command is 31; the visible 99 stays unsaved and is not acknowledged.
  const command = (await stored(page)).find(entry => entry.value?.command)?.value.command;
  expect(command.loose).toBe('31');
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('99');
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('');
  // Saving it explicitly keeps it, and a reload restores it.
  await saveDraft(page);
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('99');
  await context.close();
});

test('H3-02 class B: a newer draft in a nested archive slot also stops a continuation', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '5');
  await saveDraft(page);
  const revision = await advanceElsewhere(playwright, 9);
  await page.reload();
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toBeVisible();
  const source = '70000000-0000-4000-8000-000000000007';
  await putRecord(page, 'heads', [scopeKey, [source, 4]], { schemaVersion: 1, itemId: item, itemVersion: revision + 5,
    source, generation: 4, parent: null, mode: 'units', cartons: '', loose: '888', focus: null });
  const before = await snapshot(page);
  await review.getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await expect(page.getByRole('status', { name: 'Draft review' })).toContainText('reload to compare again');
  expect(await snapshot(page)).toEqual(before);
  await context.close();
});

test('H3-02 class C: an empty claimed revision slot does not hide the current base draft', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '42');
  await saveDraft(page);
  const revision = (await current(await client(playwright, 'a'))).revision;
  const base = (await heads(page)).find(h => h.loose === '42');
  expect(base.key).toBe(scopeKey);
  await putRecord(page, 'claims', JSON.stringify([scopeKey, revision]), { token: '0c105ed0-7ab0-4000-8000-000000000001', epoch: 1 });
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('42');
  await context.close();
});

test('H3-02 class D: unsaved first input begun before the row changed gets the comparison', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '7');
  const revision = await advanceElsewhere(playwright, 9);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText('Your unsaved input: 7 units');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();
  expect((await stored(page)).filter(entry => entry.value?.command)).toEqual([]);
  await review.getByRole('button', { name: `Continue my unsaved input at revision ${revision}` }).click();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeEnabled();
  await context.close();
});

test('H3-02 review c787f7e: Save after the comparison keeps the captured revision and still requires a choice', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '7');
  const revision = await advanceElsewhere(playwright, 9);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Changed since viewed' })).toContainText('Your unsaved input: 7 units');
  await saveDraft(page);
  const saved = (await heads(page)).filter(h => h.loose === '7');
  expect(saved.map(h => h.itemVersion)).toEqual([revision - 1]);
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`Your draft from revision ${revision - 1}: 7 units`);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Save draft on this device' })).toBeDisabled();
  // After reload the earlier-revision draft is offered only for comparison, never opened as current input.
  await page.reload();
  await expect(review).toContainText(`Your draft from revision ${revision - 1}: 7 units`);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();
  expect((await stored(page)).filter(entry => entry.value?.command)).toEqual([]);
  await page.getByRole('region', { name: 'Changed since viewed' })
    .getByRole('button', { name: `Continue this draft at revision ${revision}` }).click();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('7');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeEnabled();
  await context.close();
});

test('H3-02 class E: a receipt lookup that finds nothing keeps a known expired state', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 151));
  await record(other, command(await grantFor(other), base, 152));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Conflict review', level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(async () =>
    (await indexedDB.databases()).find(d => d.name === 'spectov-checkpoints')?.version)).toBe(2);
  const reviewKey = JSON.stringify([JSON.stringify(['north', 'fixture-reviewer']), 'review']);
  const signature = 'e'.repeat(64);
  await putRecord(page, 'heads', [reviewKey, ['resolution', open.id, open.version]], { conflictId: open.id, disposition: 'expired-unconfirmed',
    command: { operationId: signature + '.' + randomUUID(), grant: { issued: 1, signature }, version: open.version, selected: open.events[0] } });
  await page.reload();
  await page.getByRole('button', { name: 'Check resolution outcome' }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toHaveText('No receipt was found. The resolution is known to be expired and unconfirmed.');
  const kept = (await stored(page)).filter(entry => JSON.stringify(entry.key).includes('"resolution"'));
  expect(kept.map(entry => entry.value.disposition)).toEqual(['expired-unconfirmed']);
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

// ---- Adversarial pre-review audit of 6c36475: one draft operation at a time, and honest completions ----
const commandsOf = async page => (await stored(page)).filter(e => e.value?.command).map(e => e.value);

test('H3-02 audit F1/F6: no other draft operation can start while a recording is queueing or sending', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '5');
  await saveDraft(page);
  const revision = (await current(await client(playwright, 'a'))).revision;
  const src = '71000000-0000-4000-8000-000000000071';
  await putRecord(page, 'heads', [scopeKey, src], { schemaVersion: 1, itemId: item, itemVersion: revision, source: src, generation: 1,
    parent: null, mode: 'units', cartons: '', loose: '8', focus: null });
  await putRecord(page, 'claims', [scopeKey, src], { token: '0dead000-0000-4000-8000-000000000001', epoch: 1 });
  const controls = ['Find drafts', 'Save draft on this device', 'Sync saved draft'];
  // While the pre-queue comparison is pending.
  let releaseFeed; const feed = new Promise(r => { releaseFeed = r; }); let feedReached = false;
  await page.route('**/api/counts/*/changes*', async route => { feedReached = true; await feed; await route.continue(); }, { times: 1 });
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect.poll(() => feedReached).toBe(true);
  for (const name of controls) await expect(page.getByRole('button', { name })).toBeDisabled();
  releaseFeed();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  // While the recording is being sent.
  let releaseSend; const send = new Promise(r => { releaseSend = r; }); let sendReached = false;
  await page.route('**/api/recordings', async route => { sendReached = true; await send; await route.continue(); }, { times: 1 });
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect.poll(() => sendReached).toBe(true);
  for (const name of controls) await expect(page.getByRole('button', { name })).toBeDisabled();
  releaseSend();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  // The editor kept the recorded draft; the sibling 8 was never written over it.
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  const all = await heads(page);
  expect(all.find(h => h.key === scopeKey)).toMatchObject({ loose: '5', itemVersion: revision + 1 });
  expect(all.find(h => h.source === src)).toMatchObject({ loose: '8', itemVersion: revision });
  await context.close();
});

test('H3-02 audit F2: an opened synced draft from an earlier revision gets the comparison', async ({ browser, playwright }) => {
  const contextA = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const a = await contextA.newPage();
  await a.goto('/');
  await units(a, '5');
  await saveDraft(a);
  await a.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(a.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  await contextA.close();
  const contextB = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const b = await contextB.newPage();
  await b.goto('/');
  await b.getByRole('button', { name: 'Find drafts' }).click();
  await b.getByRole('button', { name: /Open synced draft/ }).first().click();
  await expect(b.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  const revision = await advanceElsewhere(playwright, 9);
  await b.getByRole('button', { name: 'Record Count', exact: true }).click();
  const review = b.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`The open draft from revision ${revision - 1}: 5 units`);
  await expect(b.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();
  expect(await commandsOf(b)).toEqual([]);
  await review.getByRole('button', { name: `Continue the open draft at revision ${revision}` }).click();
  await expect(b.getByRole('button', { name: 'Record Count', exact: true })).toBeEnabled();
  await contextB.close();
});

test('H3-02 audit F3: ownership cannot change in this tab while a sync is in flight', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const tabA = await context.newPage();
  await tabA.goto('/');
  await units(tabA, '5');
  await saveDraft(tabA);
  await tabA.reload();
  let release; const gate = new Promise(r => { release = r; }); let reached = false;
  await tabA.route('**/api/checkpoints', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    reached = true; await gate; await route.continue();
  });
  await tabA.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect.poll(() => reached).toBe(true);
  const tabB = await context.newPage();
  await tabB.goto('/');
  await tabB.getByRole('button', { name: 'Take ownership' }).click();
  await units(tabB, '6');
  await saveDraft(tabB);
  await tabB.close();
  await tabA.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(tabA.getByRole('button', { name: 'Take ownership' })).toBeDisabled();
  release();
  // The sync acknowledgement, whatever it is, refers to the 5 that is still shown.
  await expect(tabA.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  await expect(tabA.getByRole('button', { name: 'Take ownership' })).toBeEnabled();
  await tabA.getByRole('button', { name: 'Take ownership' }).click();
  await expect(tabA.getByLabel('Loose units', { exact: true })).toHaveValue('6');
  await expect(tabA.getByRole('status', { name: 'Device sync' })).toHaveText('');
  await context.close();
});

test('H3-02 audit F4: a refused resend never records a false denied over an unknown outcome', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 161));
  await record(other, command(await grantFor(other), base, 162));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Inspect conflict for Training cones' }).click();
  await page.route('**/api/conflicts/*/resolve', async route => { await route.fetch(); await route.abort(); }, { times: 1 });
  await page.getByRole('region', { name: 'Conflict', exact: true }).getByRole('button', { name: /Choose observation 162 / }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toContainText('Check its outcome');
  await delegate('fixture-reviewer', false);
  await page.getByRole('button', { name: 'Send resolution' }).click();
  await expect(page.getByRole('status', { name: 'Review status' })).toHaveText('You are not authorized to send this now. Its outcome is unchanged.');
  const kept = (await stored(page)).filter(e => JSON.stringify(e.key).includes('"resolution"')).map(e => e.value.disposition);
  expect(kept).toEqual(['unknown']);
  const { rows: [decision] } = await db.query('SELECT resolved_at IS NOT NULL AS resolved FROM count_conflict WHERE id=$1', [open.id]);
  expect(decision.resolved).toBe(true);
  await delegate('fixture-reviewer');
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

test('H3-02 audit F5: the user\'s own confirmed recording does not block the next one', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Refresh shared count' }).click();
  await expect(page.getByText(/Shared official quantity/)).toBeVisible();
  await units(page, '12');
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  // The confirmation message precedes the row refresh; type only after the new row is shown.
  await expect(page.getByLabel('Official quantity')).toHaveText('12');
  await units(page, '13');
  await expect(page.getByText('Changed since viewed. Review the current row before recording.')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Changed since viewed' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeEnabled();
  await context.close();
});

test('H3-02 review d87deef: editing an opened stale synced draft keeps the comparison', async ({ browser, playwright }) => {
  const contextA = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const a = await contextA.newPage();
  await a.goto('/');
  await units(a, '5');
  await saveDraft(a);
  await a.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(a.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  await contextA.close();
  const contextB = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const b = await contextB.newPage();
  await b.goto('/');
  await b.getByRole('button', { name: 'Find drafts' }).click();
  await b.getByRole('button', { name: /Open synced draft/ }).first().click();
  await expect(b.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  const revision = await advanceElsewhere(playwright, 9);
  const record = b.getByRole('button', { name: 'Record Count', exact: true });
  await record.click();
  const review = b.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`The open draft from revision ${revision - 1}: 5 units`);
  await b.getByLabel('Loose units', { exact: true }).fill('8');
  await expect(review).toContainText('Your unsaved input: 8 units');
  await expect(record).toBeDisabled();
  expect(await commandsOf(b)).toEqual([]);
  await review.getByRole('button', { name: `Continue my unsaved input at revision ${revision}` }).click();
  await expect(b.getByLabel('Loose units', { exact: true })).toHaveValue('8');
  await expect(record).toBeEnabled();
  await contextB.close();
});

test('H3-02 review d87deef: a resend from an older Reviewer list keeps a known expiry', async ({ browser, playwright }) => {
  const a = await client(playwright, 'a'), other = await client(playwright, 'otherUser');
  const base = (await current(a)).revision;
  await record(a, command(await grantFor(a), base, 171));
  await record(other, command(await grantFor(other), base, 172));
  const open = await openConflict();
  await delegate('fixture-reviewer');
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('reviewer') });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Conflict review', level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(async () =>
    (await indexedDB.databases()).find(d => d.name === 'spectov-checkpoints')?.version)).toBe(2);
  const reviewKey = JSON.stringify([JSON.stringify(['north', 'fixture-reviewer']), 'review']);
  const slot = [reviewKey, ['resolution', open.id, open.version]];
  const signature = 'f'.repeat(64);
  const entry = { conflictId: open.id, disposition: 'unknown',
    command: { operationId: signature + '.' + randomUUID(), grant: { issued: 1, signature }, version: open.version, selected: open.events[0] } };
  await putRecord(page, 'heads', slot, entry);
  await page.reload();
  const send = page.getByRole('button', { name: 'Send resolution' });
  await expect(send).toBeEnabled();
  // Another tab learns the expiry after this list was rendered.
  await putRecord(page, 'heads', slot, { ...entry, disposition: 'expired-unconfirmed' });
  await page.route('**/api/conflicts/*/resolve', route => route.abort(), { times: 1 });
  await send.click();
  await expect(page.getByRole('status', { name: 'Review status' })).toContainText('Check its outcome');
  const kept = (await stored(page)).filter(e => JSON.stringify(e.key).includes('"resolution"'));
  expect(kept.map(e => e.value.disposition)).toEqual(['expired-unconfirmed']);
  await context.close();
  await Promise.all([a.dispose(), other.dispose()]);
});

test('H3-02 review 71fb14d: sending a queued recording does not rebase separately edited input', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
  const page = await context.newPage();
  await page.goto('/');
  await units(page, '5');
  const record = page.getByRole('button', { name: 'Record Count', exact: true });
  await record.click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await page.getByLabel('Loose units', { exact: true }).fill('8');
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText('Your unsaved input: 8 units');
  await expect(record).toBeDisabled();
  expect((await commandsOf(page)).map(entry => entry.command.loose)).toEqual(['5']);
  await review.getByRole('button', { name: /Continue my unsaved input/ }).click();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('8');
  await expect(record).toBeEnabled();
  await context.close();
});

for (const [known, announced] of [
  ['closed', 'Not sent. The recording outcome is already known: closed. Check its outcome.'],
  ['expired-unconfirmed', 'Not sent. The recording is known to be expired and unconfirmed. Check its outcome.'],
]) {
  test(`H4 I2/I3: a stale recording list neither weakens nor dispatches a known ${known} command`, async ({ browser }) => {
    const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('a') });
    const page = await context.newPage();
    await page.goto('/');
    await units(page, '5');
    await page.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(status(page)).toHaveText('Record Count queued on this device.');
    const send = page.getByRole('button', { name: 'Send recording' });
    await expect(send).toBeEnabled();
    // Another tab learns the outcome after this list was rendered.
    const entry = (await stored(page)).find(e => e.value?.command);
    await putRecord(page, 'heads', entry.key, { ...entry.value, disposition: known });
    let dispatched = 0;
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/api/recordings')) dispatched += 1;
    });
    await send.click();
    await expect(status(page)).toHaveText(announced);
    await expect(send).toBeDisabled();
    expect((await commandsOf(page)).map(e => e.disposition)).toEqual([known]);
    expect(dispatched).toBe(0);
    await context.close();
  });
}
