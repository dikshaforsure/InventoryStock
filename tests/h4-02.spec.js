import { expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders, fixtureHeaders } from './fixture-auth.mjs';
import { once } from 'node:events';
import { createApp } from '../dist/server/app.js';
import { physicalRecovery } from './physical-fixture.mjs';

// H4-02 · AC-03, AC-08, AC-09 · I3-I6. Submit, Return and Approve with receipts and lost-reply recovery.
// Each case creates its own count with H4-only fixture users; Reviewers are delegated per count by the
// fixture (decision 4), so no H1-H3 row is touched.
const origin = 'http://127.0.0.1:4173';
let db;
test.beforeAll(() => { db = new pg.Pool({ connectionString: process.env.DATABASE_URL }); });
test.afterAll(async () => { await db.end(); });

async function api(playwright, actor, headers = fixtureHeaders(actor)) {
  return playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: headers });
}
async function json(response) {
  const text = await response.text();
  return { status: response.status(), body: text && /json/.test(response.headers()['content-type'] ?? '') ? JSON.parse(text) : text };
}
const post = async (client, url, data) => json(await client.post(url, { data }));
const operation = grant => grant.signature + '.' + randomUUID();
async function countGrant(client, countId) { return (await json(await client.get(`/api/counts/${countId}/grant`))).body.grant; }

async function readyCount(playwright, { delegate = 'h4-reviewer' } = {}) {
  const coordinator = await api(playwright, 'coordinator');
  const countId = randomUUID();
  let grant = await countGrant(coordinator, countId);
  const name = 'Review ' + countId.slice(0, 8);
  expect((await post(coordinator, '/api/counts', { countId, name, items: ['north-bibs'], grant, operationId: operation(grant) })).status).toBe(200);
  grant = await countGrant(coordinator, countId);
  const itemId = countId + '/north-bibs';
  expect((await post(coordinator, `/api/counts/${countId}/assignments`,
    { assignments: [{ itemId, userId: 'h4-counter' }], grant, operationId: operation(grant) })).status).toBe(200);
  if (delegate) await db.query(`INSERT INTO count_reviewer(tenant_id,count_id,actor,delegated_by) VALUES ('north',$1,$2,'h4-coordinator')`,
    [countId, delegate]);
  expect((await record(await api(playwright, 'h4counter'), itemId, '10')).body.disposition).toBe('recorded');
  return { countId, itemId, name };
}
// A recording command is prepared while the line is open and may be sent later, after the count closed (I5).
async function prepare(client, itemId, loose, reason) {
  const item = await json(await client.get('/api/item?itemId=' + encodeURIComponent(itemId)));
  const { grant } = (await json(await client.get('/api/record-grant?itemId=' + encodeURIComponent(itemId)))).body;
  return { itemId, baseRevision: item.body.revision, grant, operationId: operation(grant), mode: 'units', cartons: '', loose,
    ...(reason ? { reason } : {}) };
}
const send = (client, command) => post(client, '/api/recordings', command);
const record = async (client, itemId, loose, reason) => send(client, await prepare(client, itemId, loose, reason));
async function transition(client, countId, kind, revision, extra = {}) {
  const grant = await countGrant(client, countId);
  const body = { revision, ...extra, grant, operationId: operation(grant) };
  return { body, result: await post(client, `/api/counts/${countId}/${kind}`, body) };
}
async function audit(countId) {
  const { rows: [row] } = await db.query(`SELECT c.status, c.revision, c.is_open AS open, c.return_reason AS reason,
    (SELECT json_agg(json_build_array(t.kind,t.actor,t.revision) ORDER BY t.id) FROM count_transition t WHERE t.count_id=c.count_id) AS transitions,
    (SELECT count(*)::int FROM count_command k WHERE k.count_id=c.count_id AND k.kind IN ('submit','return','approve')) AS receipts
    FROM shared_count c WHERE c.count_id=$1`, [countId]);
  return row;
}
const status = page => page.getByRole('status', { name: 'Setup status' });
const review = page => page.getByRole('region', { name: 'Review' });

test('H4-02 AC-03: Submit, Return with a reason, fresh sign-in, resubmit and Approve through the UI', async ({ browser, playwright }) => {
  const { countId, itemId, name } = await readyCount(playwright);
  const counterContext = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const counter = await counterContext.newPage();
  await counter.goto('/#/counts/' + countId);
  await expect(counter.getByRole('region', { name: 'Submission readiness' })).toHaveText('Ready to submit.');
  const counterApi = await api(playwright, 'h4counter');
  const beforeSubmit = await prepare(counterApi, itemId, '9', 'late');
  await expect(review(counter).getByRole('button', { name: 'Approve count' })).toHaveCount(0);
  await review(counter).getByRole('button', { name: 'Submit count' }).click();
  await expect(status(counter)).toHaveText('Submit count: done.');
  await expect(counter.getByText('Status: Submitted')).toBeVisible();
  await expect(counter.getByRole('link', { name: 'Count Training bibs' })).toHaveCount(0);
  // I5: a submitted count accepts no recording, including one prepared before Submit.
  expect((await send(counterApi, beforeSubmit)).body.disposition).toBe('closed');
  expect((await json(await counterApi.get('/api/record-grant?itemId=' + encodeURIComponent(itemId)))).status).toBe(403);

  // The delegated Reviewer returns it; Return needs a reason.
  const reviewerContext = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4reviewer') });
  const reviewer = await reviewerContext.newPage();
  await reviewer.goto('/#/counts');
  await expect(reviewer.getByRole('row', { name: new RegExp(name) })).toContainText('Submitted');
  await reviewer.getByRole('link', { name }).click();
  await expect(review(reviewer).getByRole('button', { name: 'Submit count' })).toHaveCount(0);
  await expect(review(reviewer).getByRole('button', { name: 'Return count' })).toBeDisabled();
  await review(reviewer).getByLabel('Return reason').fill('Recount the bibs on Shelf B');
  await review(reviewer).getByRole('button', { name: 'Return count' }).click();
  await expect(status(reviewer)).toHaveText('Return count: done.');
  await expect(reviewer.getByText('Status: Returned')).toBeVisible();

  // Decision 3: the counter's session began before the count closed, so it must sign in again to record,
  // and the command prepared before Submit stays refused after Return.
  expect((await send(counterApi, beforeSubmit)).body.disposition).toBe('closed');
  await counter.reload();
  await expect(counter.getByLabel('Return reason')).toHaveText('Returned: Recount the bibs on Shelf B');
  await expect(counter.getByRole('alert')).toHaveText('Sign in again to record. Recording after Return needs a fresh sign-in.');
  await expect(counter.getByRole('link', { name: 'Count Training bibs' })).toHaveCount(0);
  expect((await record(counterApi, itemId, '9', 'Recounted')).body.disposition).toBe('closed');
  const fresh = await (await playwright.request.newContext({ baseURL: origin })).post('/__fixture/sign-in', { headers: fixtureControlHeaders() });
  const signedIn = await fresh.json();
  await counterContext.setExtraHTTPHeaders(signedIn);
  await counter.reload();
  await expect(counter.getByRole('alert')).toHaveCount(0);
  await expect(counter.getByRole('link', { name: 'Count Training bibs' })).toBeVisible();
  const freshApi = await api(playwright, 'h4signin', signedIn);
  expect((await record(freshApi, itemId, '9', 'One bib torn')).body.disposition).toBe('recorded');
  const beforeApproval = await prepare(freshApi, itemId, '8', 'after approval');
  await counter.reload();
  await expect(counter.getByRole('row', { name: /Training bibs/ })).toContainText('One bib tornVariance explained');
  await review(counter).getByRole('button', { name: 'Submit count' }).click();
  await expect(status(counter)).toHaveText('Submit count: done.');

  await reviewer.reload();
  await review(reviewer).getByRole('button', { name: 'Approve count' }).click();
  await expect(status(reviewer)).toHaveText('Approve count: done.');
  await expect(reviewer.getByText('Status: Approved')).toBeVisible();
  await expect(review(reviewer).getByRole('button', { name: 'Approve count' })).toBeDisabled();

  // Approved is immutable: no recording, no further transition, no direct change.
  expect((await send(freshApi, beforeApproval)).body.disposition).toBe('closed');
  const reviewerApi = await api(playwright, 'h4reviewer');
  expect((await transition(reviewerApi, countId, 'return', 5, { reason: 'too late' })).result)
    .toEqual({ status: 409, body: expect.objectContaining({ disposition: 'illegal-transition', status: 'approved', revision: 5 }) });
  await expect(db.query(`UPDATE shared_row SET quantity=1 WHERE item_id=$1`, [itemId])).rejects.toThrow(/immutable/);
  expect(await audit(countId)).toEqual({ status: 'approved', revision: 5, open: false, reason: null, receipts: 5,
    transitions: [['submit', 'h4-counter', 2], ['return', 'h4-reviewer', 3], ['submit', 'h4-counter', 4], ['approve', 'h4-reviewer', 5]] });
  const { rows } = await db.query(`SELECT r.quantity, e.observation->>'reason' AS reason FROM shared_row r JOIN record_event e ON e.id=r.official_event
    WHERE r.item_id=$1`, [itemId]);
  expect(rows).toEqual([{ quantity: 9, reason: 'One bib torn' }]);
  await counterContext.close();
  await reviewerContext.close();
});

test('H4-02 AC-08: a lost Submit reply and a lost Approve reply are recovered under their original IDs with one effect', async ({ browser, playwright }) => {
  const { countId } = await readyCount(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  let sent;
  const submitUrl = `**/api/counts/${countId}/submit`;
  await page.route(submitUrl, async route => {
    sent = route.request().postDataJSON();
    await route.fetch();
    await route.abort('connectionreset');
  });
  await page.goto('/#/counts/' + countId);
  await review(page).getByRole('button', { name: 'Submit count' }).click();
  await expect(status(page)).toHaveText('Submit count: the outcome is unknown. Check its outcome before retrying.');
  await expect(review(page).getByRole('button', { name: 'Submit count' })).toBeDisabled();
  await page.unroute(submitUrl);
  await page.reload();
  await expect(page.getByRole('region', { name: 'Unconfirmed command' })).toContainText('Submit count has not been confirmed.');
  await page.getByRole('button', { name: 'Check outcome' }).click();
  await expect(status(page)).toHaveText('Submit count: done.');
  await expect(page.getByText('Status: Submitted')).toBeVisible();
  const counter = await api(playwright, 'h4counter');
  expect(await post(counter, `/api/counts/${countId}/submit`, sent))
    .toEqual({ status: 200, body: expect.objectContaining({ disposition: 'submitted', revision: 2, operationId: sent.operationId }) });
  expect((await post(counter, `/api/counts/${countId}/submit`, { ...sent, revision: 2 })).body.disposition).toBe('payload-mismatch');

  // A lost Approve reply, retried under the same command: the retry replays the one effect.
  const reviewerContext = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4reviewer') });
  const reviewer = await reviewerContext.newPage();
  const approveUrl = `**/api/counts/${countId}/approve`;
  await reviewer.route(approveUrl, async route => { await route.fetch(); await route.abort('connectionreset'); });
  await reviewer.goto('/#/counts/' + countId);
  await review(reviewer).getByRole('button', { name: 'Approve count' }).click();
  await expect(status(reviewer)).toHaveText('Approve count: the outcome is unknown. Check its outcome before retrying.');
  await reviewer.unroute(approveUrl);
  await reviewer.getByRole('button', { name: 'Retry with the same command' }).click();
  await expect(status(reviewer)).toHaveText('Approve count: done.');
  await expect(reviewer.getByText('Status: Approved')).toBeVisible();
  expect(await audit(countId)).toEqual({ status: 'approved', revision: 3, open: false, reason: null, receipts: 2,
    transitions: [['submit', 'h4-counter', 2], ['approve', 'h4-reviewer', 3]] });
  await context.close();
  await reviewerContext.close();
});

test('H4-02 AC-09/I4/I6: review is authorized at commit, decided on the exact revision and never run late', async ({ playwright }) => {
  const counter = await api(playwright, 'h4counter');
  const reviewer = await api(playwright, 'h4reviewer');
  const coordinator = await api(playwright, 'coordinator');

  // Decision 4: a Reviewer who recorded in the count may not review it; roles are checked per action.
  const recorded = await readyCount(playwright, { delegate: 'h4-counter' });
  expect((await transition(counter, recorded.countId, 'submit', 1)).result.status).toBe(200);
  expect((await transition(counter, recorded.countId, 'approve', 2)).result.status).toBe(403);
  expect((await transition(coordinator, recorded.countId, 'approve', 2)).result.status).toBe(403);
  // A Reviewer not delegated for this count receives no grant at all.
  expect((await json(await reviewer.get(`/api/counts/${recorded.countId}/grant`))).status).toBe(403);
  expect((await audit(recorded.countId)).transitions).toEqual([['submit', 'h4-counter', 2]]);

  // A Reviewer whose delegation is withdrawn after the grant is refused at commit with no effect.
  const { countId } = await readyCount(playwright);
  expect((await transition(counter, countId, 'submit', 1)).result.status).toBe(200);
  const grant = await countGrant(reviewer, countId);
  await db.query(`UPDATE count_reviewer SET enabled=false WHERE count_id=$1`, [countId]);
  const revoked = await post(reviewer, `/api/counts/${countId}/approve`, { revision: 2, grant, operationId: operation(grant) });
  expect(revoked.status).toBe(403);
  await db.query(`UPDATE count_reviewer SET enabled=true WHERE count_id=$1`, [countId]);
  expect((await audit(countId)).status).toBe('submitted');

  // Return needs a reason; a blank one settles a refusal receipt.
  const blank = await transition(reviewer, countId, 'return', 2, { reason: '   ' });
  expect(blank.result).toEqual({ status: 409, body: expect.objectContaining({ disposition: 'reason-required' }) });
  expect(await post(reviewer, `/api/counts/${countId}/return`, blank.body)).toEqual(blank.result);

  // Approve and Return race on one revision: exactly one wins and the other is stale.
  const [approve, giveBack] = await Promise.all([transition(reviewer, countId, 'approve', 2),
    transition(reviewer, countId, 'return', 2, { reason: 'Check again' })]);
  const results = [approve.result.body.disposition, giveBack.result.body.disposition];
  expect([['approved', 'stale-revision'], ['stale-revision', 'returned']]).toContainEqual(results);
  expect((await audit(countId)).transitions).toHaveLength(2);

  // Submit is blocked by an unready count, with the blockers in its receipt.
  const unready = randomUUID();
  let setup = await countGrant(coordinator, unready);
  expect((await post(coordinator, '/api/counts', { countId: unready, name: 'Unready', items: ['north-cones'], grant: setup, operationId: operation(setup) })).status).toBe(200);
  setup = await countGrant(coordinator, unready);
  expect((await post(coordinator, `/api/counts/${unready}/assignments`, { assignments: [{ itemId: unready + '/north-cones', userId: 'h4-counter' }],
    grant: setup, operationId: operation(setup) })).status).toBe(200);
  const blocked = await transition(counter, unready, 'submit', 1);
  expect(blocked.result).toEqual({ status: 409, body: expect.objectContaining({ disposition: 'blocked',
    blockers: [{ itemId: unready + '/north-cones', kind: 'missing' }] }) });
  // A stale revision is refused even when the count is otherwise ready.
  expect((await record(counter, unready + '/north-cones', '30')).body.disposition).toBe('recorded');
  expect((await transition(counter, unready, 'submit', 2)).result.body.disposition).toBe('stale-revision');

  // A command first presented after its 30-day window never runs.
  const { rows: [{ secret }] } = await db.query('SELECT secret FROM command_authority WHERE singleton');
  const issued = Date.now() - 31 * 86_400_000;
  const signature = createHmac('sha256', secret).update(JSON.stringify(['north', 'h4-counter', 'count', unready, issued])).digest('hex');
  const late = { revision: 1, grant: { issued, signature }, operationId: signature + '.' + randomUUID() };
  expect(await post(counter, `/api/counts/${unready}/submit`, late)).toEqual({ status: 410, body: { disposition: 'expired', operationId: late.operationId } });
  expect((await audit(unready)).status).toBe('open');
  expect((await json(await counter.get('/api/count-commands/' + late.operationId)))).toEqual({ status: 404, body: { disposition: 'unknown' } });
  // A receipt belongs to its actor.
  expect((await json(await reviewer.get('/api/count-commands/' + blocked.body.operationId))).status).toBe(404);
  expect((await json(await counter.get('/api/count-commands/' + blocked.body.operationId))).body.disposition).toBe('blocked');
});

// Slice 6: the same paused variance-reason draft reopened in all four states, and the final report.
async function signInAgain(playwright) {
  const control = await playwright.request.newContext({ baseURL: origin });
  return (await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders() })).json();
}
async function events(itemId) {
  const { rows: [row] } = await db.query(`SELECT (SELECT count(*)::int FROM record_event WHERE item_id=$1) AS events,
    (SELECT quantity FROM shared_row WHERE item_id=$1) AS official`, [itemId]);
  return row;
}

test('H4-02 AC-03: one paused variance-reason draft reopens correctly in Open, Submitted, Returned and Approved', async ({ browser, playwright }) => {
  const { countId, itemId, name } = await readyCount(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  const loose = () => page.getByLabel('Loose units', { exact: true });
  const reason = () => page.getByLabel('Variance reason');
  const record = () => page.getByRole('button', { name: 'Record Count', exact: true });
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await loose().fill('9');
  await reason().fill('One bib fl');
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');

  // Open: the private step resumes with its values and the reason; Record Count is allowed.
  await page.reload();
  await expect(loose()).toHaveValue('9');
  await expect(reason()).toHaveValue('One bib fl');
  await expect(record()).toBeEnabled();
  await expect(page.getByLabel('Return reason')).toHaveCount(0);

  // Submitted: the draft opens read-only, outside the submission, with no commands on this line.
  const counter = await api(playwright, 'h4counter');
  expect((await transition(counter, countId, 'submit', 1)).result.status).toBe(200);
  await page.reload();
  await expect(page.getByLabel('Count state')).toHaveText(/^Status: Submitted · count revision 2 · row revision \d+$/);
  await expect(page.getByRole('status', { name: 'Draft disposition' })).toHaveText(
    'The count is submitted, so your draft opens read-only and stays outside the submission.');
  await expect(page.getByLabel('Draft values')).toContainText('9 units');
  await expect(page.getByLabel('Draft values')).toContainText('One bib fl');
  await expect(page.getByRole('heading', { name: 'Training bibs: your private draft' })).toBeFocused();
  await expect(page.getByRole('region', { name: 'Allowed commands' })).toHaveText('No commands are available to you on this line now.');
  await expect(record()).toHaveCount(0);
  await expect(loose()).toHaveCount(0);
  expect(await events(itemId)).toEqual({ events: 1, official: 10 });

  // Returned: the reason is shown; the earlier session must sign in again, and the draft waits unchanged.
  const reviewer = await api(playwright, 'h4reviewer');
  expect((await transition(reviewer, countId, 'return', 2, { reason: 'Check the torn bib' })).result.status).toBe(200);
  await page.reload();
  await expect(page.getByLabel('Return reason')).toHaveText('Returned: Check the torn bib · count revision 3');
  await expect(page.getByRole('alert')).toHaveText('Sign in again to record. Recording after Return needs a fresh sign-in.');
  await expect(loose()).toHaveValue('9');
  await expect(reason()).toHaveValue('One bib fl');
  await expect(record()).toBeDisabled();
  await context.setExtraHTTPHeaders(await signInAgain(playwright));
  await page.reload();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(loose()).toHaveValue('9');
  await expect(reason()).toHaveValue('One bib fl');
  await expect(record()).toBeEnabled();

  // The counter resubmits without recording the draft; the Reviewer approves.
  await page.goto('/#/counts/' + countId);
  await review(page).getByRole('button', { name: 'Submit count' }).click();
  await expect(status(page)).toHaveText('Submit count: done.');
  expect((await transition(reviewer, countId, 'approve', 4)).result.status).toBe(200);

  // Approved: the immutable report opens; the draft stays separate and cannot change or reopen the count.
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(page.getByLabel('Count state')).toHaveText(/^Status: Approved · count revision 5 · row revision \d+$/);
  await expect(page.getByRole('status', { name: 'Draft disposition' })).toHaveText(
    'The count is approved and cannot be edited or reopened. Your draft is kept separately and cannot change it.');
  await expect(page.getByLabel('Draft values')).toContainText('One bib fl');
  await expect(record()).toHaveCount(0);
  await page.getByRole('link', { name: 'Open final report' }).click();
  await expect(page.getByRole('heading', { name: 'Final report: ' + name })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Approved lines' })).toContainText('Training bibsShelf B1010' + '0h4-counter');
  const audit = page.getByRole('table', { name: 'Audit' });
  await expect(audit.getByRole('row')).toHaveCount(5);
  await expect(audit).toContainText('returnh4-reviewerSubmitted → Returned3Check the torn bib');
  await expect(audit).toContainText('approveh4-reviewerSubmitted → Approved5');
  expect(await events(itemId)).toEqual({ events: 1, official: 10 });
  await context.close();
});

test('H4-02 AC-09: the final report and paused state are read only and authorized', async ({ playwright }) => {
  const { countId, itemId } = await readyCount(playwright);
  const counter = await api(playwright, 'h4counter');
  const other = await api(playwright, 'h4other');
  expect(await json(await counter.get(`/api/counts/${countId}/report`))).toEqual({ status: 409, body: { disposition: 'not-approved', status: 'open' } });
  expect((await json(await other.get(`/api/counts/${countId}/report`))).status).toBe(403);
  expect((await json(await other.get('/api/paused?itemId=' + encodeURIComponent(itemId)))).status).toBe(404);
  expect((await json(await counter.get('/api/paused?itemId='))).status).toBe(400);
  const state = (await json(await counter.get('/api/paused?itemId=' + encodeURIComponent(itemId)))).body;
  expect(state).toMatchObject({ itemId, countId, status: 'open', countRevision: 1, actions: ['submit'], signInRequired: false, official: 10 });
  expect((await transition(counter, countId, 'submit', 1)).result.status).toBe(200);
  expect((await transition(await api(playwright, 'h4reviewer'), countId, 'approve', 2)).result.status).toBe(200);
  const before = await events(itemId);
  const report = (await json(await counter.get(`/api/counts/${countId}/report`))).body;
  expect(report).toMatchObject({ countId, status: 'approved', revision: 3,
    lines: [{ itemId, expected: 10, official: 10, variance: 0, reason: null, recordedBy: 'h4-counter' }] });
  expect(report.audit.map(entry => [entry.kind, entry.actor, entry.revision])).toEqual([['submit', 'h4-counter', 2], ['approve', 'h4-reviewer', 3]]);
  expect(await events(itemId)).toEqual(before);
});

test('H4-02 decision 6: recovery after restart targets the selected item and stays limited to it', async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  // Two lines assigned to h4-counter and one to h4-counter-2, created directly as fixture data.
  const countId = randomUUID();
  await pool.query(`INSERT INTO shared_count(tenant_id,count_id,name,created_by) VALUES ('north',$1,'Recovery','h4-coordinator')`, [countId]);
  for (const [entry, user] of [['north-balls', 'h4-counter'], ['north-cones', 'h4-counter'], ['north-bibs', 'h4-counter-2']]) {
    const id = countId + '/' + entry;
    await pool.query(`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size,catalog_item_id)
      SELECT $1,$2,coalesce(shelf,''),name,on_hand,pack_size,id FROM catalog_item WHERE id=$3`, [id, countId, entry]);
    await pool.query(`INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('north',$1,$2)`, [countId, id]);
    await pool.query(`INSERT INTO count_assignment(tenant_id,user_id,item_id) VALUES ('north',$1,$2)`, [user, id]);
  }
  const principal = { tenantId: 'north', userId: 'h4-counter', authenticatedAt: Date.now() };
  const authenticate = request => request.get('x-enrolled-fixture') === 'dedicated' ? principal : null;
  const start = () => {
    const recovery = physicalRecovery(request => request.get('x-recovery-fixture') === 'fresh' ? principal : null);
    return createApp(pool, authenticate, () => true, recovery.reauthenticate, recovery.beginRecovery, async () => true).listen(0, '127.0.0.1');
  };
  const enrolled = { 'x-enrolled-fixture': 'dedicated', 'x-recovery-fixture': 'fresh' };
  const servers = [];
  try {
    const call = async (server, path, headers = enrolled, method = 'GET') =>
      fetch('http://127.0.0.1:' + server.address().port + path, { headers, method });
    const selected = countId + '/north-cones';
    const one = start(); servers.push(one); await once(one, 'listening');
    const exchanged = await call(one, '/api/recovery-exchange?itemId=' + encodeURIComponent(selected), enrolled, 'POST');
    expect(exchanged.status).toBe(200);
    const { recoveryKey, ...item } = await exchanged.json();
    expect(item.id).toBe(selected);
    expect(item).not.toHaveProperty('count');
    const recovered = { ...enrolled, 'x-spectov-recovery-key': recoveryKey };
    const reopened = await call(one, '/api/item?itemId=' + encodeURIComponent(selected), recovered);
    expect(reopened.status).toBe(200);
    // A recovery session receives no count-level state (status, return reason).
    expect(await reopened.json()).not.toHaveProperty('count');
    // The recovered session reaches only its one verified item, and no count-level read.
    expect((await call(one, '/api/item?itemId=' + encodeURIComponent(countId + '/north-balls'), recovered)).status).toBe(404);
    expect((await call(one, '/api/paused?itemId=' + encodeURIComponent(selected), recovered)).status).toBe(403);
    expect((await call(one, '/api/counts/' + countId, recovered)).status).toBe(403);

    // A line assigned to someone else, or an empty selection, is never exchanged.
    const two = start(); servers.push(two); await once(two, 'listening');
    expect((await call(two, '/api/recovery-exchange?itemId=' + encodeURIComponent(countId + '/north-bibs'), enrolled, 'POST')).status).toBe(403);
    expect((await call(two, '/api/recovery-exchange?itemId=', enrolled, 'POST')).status).toBe(400);
  } finally {
    for (const server of servers) await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
});

// Slice 7 self-audit: a late reply for a screen that was replaced never overwrites the newer one (I2).
test('H4-02 I2: a late count sheet reply never overwrites the sheet shown after it', async ({ browser, playwright }) => {
  const first = await readyCount(playwright);
  const second = await readyCount(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  let release;
  const released = new Promise(resolve => { release = resolve; });
  let held;
  const heldRequest = new Promise(resolve => { held = resolve; });
  await page.route(`**/api/counts/${first.countId}`, async route => {
    const response = await route.fetch();
    held();
    await released;
    await route.fulfill({ response });
  });
  await page.goto('/#/counts/' + first.countId);
  await heldRequest;
  await page.evaluate(id => { location.hash = '#/counts/' + id; }, second.countId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(second.name);
  // The older reply arrives now; the sheet keeps showing the newer count.
  const late = page.waitForResponse(response => response.url().endsWith('/api/counts/' + first.countId));
  release();
  await late;
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(second.name);
  await expect(review(page).getByRole('button', { name: 'Submit count' })).toBeEnabled();
  // The view saved for the newer count belongs to it, not to the count shown before (I8).
  await page.getByLabel('Show').selectOption('discrepancies');
  const saved = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage)
    .filter(key => key.startsWith('spectov-h4-sheet:')).map(key => [key, JSON.parse(localStorage.getItem(key))])));
  expect(saved).toEqual({ ['spectov-h4-sheet:' + JSON.stringify([JSON.stringify(['north', 'h4-counter']), second.countId])]:
    { schemaVersion: 1, countId: second.countId, filter: 'discrepancies', sort: 'shelf', anchor: null } });
  await context.close();
});
