import { expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureHeaders } from './fixture-auth.mjs';

// H4-01 · FR-01, FR-09 · AC-01, AC-08, AC-09. Setup, assignment and My Counts. Each case creates its own
// count with H4-only fixture users, so the H1-H3 fixture rows are never touched.
const origin = 'http://127.0.0.1:4173';
let db;
test.beforeAll(() => { db = new pg.Pool({ connectionString: process.env.DATABASE_URL }); });
test.afterAll(async () => { await db.end(); });

async function api(playwright, actor) {
  return playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders(actor) });
}
async function json(response) {
  const text = await response.text();
  return { status: response.status(), body: text && /json/.test(response.headers()['content-type'] ?? '') ? JSON.parse(text) : text };
}
async function grant(client, countId) { return json(await client.get(`/api/counts/${countId}/grant`)); }
async function createBody(client, name, items = ['north-cones', 'north-bibs']) {
  const countId = randomUUID();
  const { body } = await grant(client, countId);
  return { countId, name, items, grant: body.grant, operationId: body.grant.signature + '.' + randomUUID() };
}
async function assignBody(client, countId, assignments) {
  const { body } = await grant(client, countId);
  return { assignments, grant: body.grant, operationId: body.grant.signature + '.' + randomUUID() };
}
const post = async (client, url, data) => json(await client.post(url, { data }));
async function effects(countId) {
  const { rows: [row] } = await db.query(`SELECT
    (SELECT count(*)::int FROM shared_count WHERE count_id=$1) AS counts,
    (SELECT count(*)::int FROM shared_row WHERE count_id=$1) AS rows,
    (SELECT count(*)::int FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id WHERE r.count_id=$1) AS assignments,
    (SELECT count(*)::int FROM count_command WHERE count_id=$1) AS receipts`, [countId]);
  return row;
}
const status = page => page.getByRole('status', { name: 'Setup status' });

test('H4-01 AC-01: a Coordinator creates and assigns a count whose baseline and pack size stay frozen', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('coordinator') });
  const page = await context.newPage();
  const name = 'Kit room ' + randomUUID().slice(0, 8);
  await page.goto('/#/setup');
  await page.getByLabel('Count name').fill(name);
  await page.getByLabel('Training cones (pack 12, on hand 30)').check();
  await page.getByLabel('Training bibs (pack 1, on hand 10)').check();
  await page.getByRole('button', { name: 'Create count' }).click();
  await expect(status(page)).toHaveText('Create count: done.');
  await expect(page.getByRole('heading', { name })).toBeVisible();
  const countId = decodeURIComponent(new URL(page.url()).hash.slice('#/setup/'.length));

  await page.getByRole('checkbox', { name: 'Assign Training cones' }).check();
  await page.getByRole('checkbox', { name: 'Assign Training bibs' }).check();
  await page.getByLabel('Counter').fill('h4-counter');
  await page.getByRole('button', { name: 'Assign' }).click();
  await expect(status(page)).toHaveText('Assign counters: done.');
  const cones = page.getByRole('row', { name: /Training cones/ });
  await expect(cones).toContainText('h4-counter');
  expect(await effects(countId)).toEqual({ counts: 1, rows: 2, assignments: 2, receipts: 2 });

  // The catalog changes after setup; the count keeps the values it froze.
  await db.query(`UPDATE catalog_item SET pack_size=24, on_hand=99 WHERE id='north-cones'`);
  try {
    await expect(db.query(`UPDATE stocktake_item SET frozen_pack_size=24 WHERE id=$1`, [countId + '/north-cones'])).rejects.toThrow(/frozen/);
    await page.reload();
    await expect(cones).toContainText('Shelf A' + '30' + '12');
    const { rows } = await db.query(`SELECT expected_quantity,frozen_pack_size FROM stocktake_item WHERE id=$1`, [countId + '/north-cones']);
    expect(rows).toEqual([{ expected_quantity: 30, frozen_pack_size: 12 }]);
  } finally {
    await db.query(`UPDATE catalog_item SET pack_size=12, on_hand=30 WHERE id='north-cones'`);
  }

  // The assigned counter sees it in My Counts; an unassigned counter neither sees nor reads it.
  const counter = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const mine = await counter.newPage();
  await mine.goto('/#/counts');
  await expect(mine.getByRole('row', { name: new RegExp(name) })).toContainText('Open2 lines assigned to you; 0 of 2 counted');
  await expect(mine.getByRole('link', { name: 'Set up a count' })).toHaveCount(0);
  const other = await api(playwright, 'h4other');
  expect((await json(await other.get('/api/counts'))).body.counts.map(c => c.countId)).not.toContain(countId);
  expect((await json(await other.get(`/api/counts/${countId}`))).status).toBe(403);
  expect((await grant(other, countId)).status).toBe(403);
  await context.close();
  await counter.close();
});

test('H4-01 AC-08: a lost Create reply is recovered under its original ID with one effect', async ({ browser, playwright }) => {
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('coordinator') });
  const page = await context.newPage();
  const name = 'Lost reply ' + randomUUID().slice(0, 8);
  let sent;
  await page.route('**/api/counts', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    sent = route.request().postDataJSON();
    await route.fetch();           // the server commits the command
    await route.abort('connectionreset'); // and the reply never arrives
  });
  await page.goto('/#/setup');
  await page.getByLabel('Count name').fill(name);
  await page.getByLabel('Match balls (pack 6, on hand 24)').check();
  await page.getByRole('button', { name: 'Create count' }).click();
  await expect(status(page)).toHaveText('Create count: the outcome is unknown. Check its outcome before retrying.');
  // No second setup command can start while this one is unknown.
  await expect(page.getByRole('button', { name: 'Create count' })).toBeDisabled();
  await page.unroute('**/api/counts');

  await page.reload();
  await expect(page.getByRole('region', { name: 'Unconfirmed command' })).toContainText('Create count has not been confirmed.');
  await page.getByRole('button', { name: 'Check outcome' }).click();
  await expect(status(page)).toHaveText('Create count: done.');
  await expect(page.getByRole('region', { name: 'Unconfirmed command' })).toHaveCount(0);
  expect(await effects(sent.countId)).toEqual({ counts: 1, rows: 1, assignments: 0, receipts: 1 });

  // An identical retry returns the original outcome; a changed payload under the ID is refused.
  const coordinator = await api(playwright, 'coordinator');
  const again = await post(coordinator, '/api/counts', sent);
  expect(again).toEqual({ status: 200, body: expect.objectContaining({ disposition: 'created', operationId: sent.operationId, countId: sent.countId }) });
  expect((await post(coordinator, '/api/counts', { ...sent, name: name + ' changed' })).body.disposition).toBe('payload-mismatch');
  expect(await effects(sent.countId)).toEqual({ counts: 1, rows: 1, assignments: 0, receipts: 1 });
  await context.close();
});

test('H4-01 AC-08/AC-09: setup commands are authorized at commit, deduplicated and never run late', async ({ playwright }) => {
  const coordinator = await api(playwright, 'coordinator');
  const counter = await api(playwright, 'h4counter');
  const south = await api(playwright, 'southCoordinator');

  // Only a Coordinator receives a grant; a borrowed grant is bound to its actor.
  const body = await createBody(coordinator, 'Authorized ' + randomUUID().slice(0, 8));
  expect((await grant(counter, randomUUID())).status).toBe(403);
  expect((await post(counter, '/api/counts', body)).status).toBe(403);
  // Catalog entries of another tenant are not available.
  expect((await post(coordinator, '/api/counts', await createBody(coordinator, 'Foreign', ['south-mats']))).status).toBe(422);

  // A role revoked after the grant was issued is enforced at commit.
  await db.query(`UPDATE count_coordinator SET enabled=false WHERE tenant_id='north' AND actor='h4-coordinator'`);
  try {
    expect((await post(coordinator, '/api/counts', body)).status).toBe(403);
  } finally {
    await db.query(`UPDATE count_coordinator SET enabled=true WHERE tenant_id='north' AND actor='h4-coordinator'`);
  }
  expect(await effects(body.countId)).toEqual({ counts: 0, rows: 0, assignments: 0, receipts: 0 });

  // Concurrent identical commands give one effect and the same outcome.
  const [first, second] = await Promise.all([post(coordinator, '/api/counts', body), post(coordinator, '/api/counts', body)]);
  expect(first).toEqual(second);
  expect(first.body.disposition).toBe('created');
  expect(await effects(body.countId)).toEqual({ counts: 1, rows: 2, assignments: 0, receipts: 1 });

  // Another tenant's Coordinator cannot assign in this tenant's count.
  const line = body.countId + '/north-cones';
  const foreign = await assignBody(south, body.countId, [{ itemId: line, userId: 'h4-counter' }]);
  expect((await post(south, `/api/counts/${body.countId}/assignments`, foreign)).status).toBe(404);
  // Lines outside the count are refused without effect.
  const outside = await assignBody(coordinator, body.countId, [{ itemId: 'fixture-item', userId: 'h4-counter' }]);
  expect((await post(coordinator, `/api/counts/${body.countId}/assignments`, outside)).status).toBe(422);
  expect(await effects(body.countId)).toEqual({ counts: 1, rows: 2, assignments: 0, receipts: 1 });

  // A command first presented after its 30-day window never runs.
  const { rows: [{ secret }] } = await db.query('SELECT secret FROM command_authority WHERE singleton');
  const issued = Date.now() - 31 * 86_400_000;
  const signature = createHmac('sha256', secret).update(JSON.stringify(['north', 'h4-coordinator', 'count', body.countId, issued])).digest('hex');
  const late = { assignments: [{ itemId: line, userId: 'h4-counter' }], grant: { issued, signature }, operationId: signature + '.' + randomUUID() };
  expect(await post(coordinator, `/api/counts/${body.countId}/assignments`, late)).toEqual({ status: 410, body: { disposition: 'expired', operationId: late.operationId } });
  expect(await effects(body.countId)).toEqual({ counts: 1, rows: 2, assignments: 0, receipts: 1 });

  // Once the count is submitted, assignment is refused with a durable receipt that replays. The count is
  // submitted through the real commands (assign, record both lines, Submit) so its audit stays complete.
  const bibs = body.countId + '/north-bibs';
  const both = [line, bibs].map(itemId => ({ itemId, userId: 'h4-counter' }));
  expect((await post(coordinator, `/api/counts/${body.countId}/assignments`, await assignBody(coordinator, body.countId, both))).status).toBe(200);
  for (const [itemId, loose] of [[line, '30'], [bibs, '10']]) {
    const { revision } = (await json(await counter.get('/api/item?itemId=' + encodeURIComponent(itemId)))).body;
    const { grant: recordGrant } = (await json(await counter.get('/api/record-grant?itemId=' + encodeURIComponent(itemId)))).body;
    expect((await post(counter, '/api/recordings', { itemId, baseRevision: revision, grant: recordGrant,
      operationId: recordGrant.signature + '.' + randomUUID(), mode: 'units', cartons: '', loose })).body.disposition).toBe('recorded');
  }
  const submit = (await grant(counter, body.countId)).body.grant;
  expect((await post(counter, `/api/counts/${body.countId}/submit`,
    { revision: 1, grant: submit, operationId: submit.signature + '.' + randomUUID() })).body.disposition).toBe('submitted');
  const closed = await assignBody(coordinator, body.countId, [{ itemId: line, userId: 'h4-counter' }]);
  const refused = await post(coordinator, `/api/counts/${body.countId}/assignments`, closed);
  expect(refused).toEqual({ status: 409, body: expect.objectContaining({ disposition: 'closed', operationId: closed.operationId }) });
  expect(await post(coordinator, `/api/counts/${body.countId}/assignments`, closed)).toEqual(refused);
  expect((await json(await coordinator.get('/api/count-commands/' + closed.operationId))).body).toEqual(refused.body);
  // Create, Assign, Submit and the refused Assign: four receipts; the refused Assign added no assignment.
  expect(await effects(body.countId)).toEqual({ counts: 1, rows: 2, assignments: 2, receipts: 4 });
  // Another actor cannot read the receipt; an unknown ID is reported as unknown.
  expect(await json(await counter.get('/api/count-commands/' + closed.operationId))).toEqual({ status: 404, body: { disposition: 'unknown' } });
  expect(await json(await coordinator.get('/api/count-commands/' + signature + '.' + randomUUID()))).toEqual({ status: 404, body: { disposition: 'unknown' } });
});

// Slice 3: count sheet, reasons, discrepancies and submission readiness.
async function seededCount(playwright, assign) {
  const coordinator = await api(playwright, 'coordinator');
  const body = await createBody(coordinator, 'Sheet ' + randomUUID().slice(0, 8), Object.keys(assign));
  expect((await post(coordinator, '/api/counts', body)).status).toBe(200);
  const pairs = Object.entries(assign).map(([id, userId]) => ({ itemId: body.countId + '/' + id, userId }));
  expect((await post(coordinator, `/api/counts/${body.countId}/assignments`, await assignBody(coordinator, body.countId, pairs))).status).toBe(200);
  return body.countId;
}
const readiness = page => page.getByRole('region', { name: 'Submission readiness' });
const recording = page => page.getByRole('status', { name: 'Recording status' });
async function recordFromSheet(page, item, { cartons, loose, reason, preview }) {
  await page.getByRole('link', { name: 'Count ' + item }).click();
  await expect(page.getByRole('heading', { name: item })).toBeVisible();
  if (cartons !== undefined) await page.getByLabel('Cartons', { exact: true }).fill(cartons);
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  if (preview !== undefined) await expect(page.getByLabel('Preview')).toHaveText(preview);
  if (reason !== undefined) await page.getByLabel('Variance reason').fill(reason);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(recording(page)).toHaveText('Record Count queued on this device.');
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(recording(page)).toHaveText('Server confirmed Record Count.');
  await page.getByRole('link', { name: 'Back to count sheet' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Sheet ');
}

test('H4-01 AC-02/AC-03: the count sheet shows variances, needs reasons and blocks submission until every line is ready', async ({ browser, playwright }) => {
  const countId = await seededCount(playwright, { 'north-cones': 'h4-counter', 'north-bibs': 'h4-counter' });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + countId);
  await expect(readiness(page)).toContainText('Not ready to submit.');
  await expect(readiness(page)).toContainText('Training cones: not counted');
  await expect(readiness(page)).toContainText('Training bibs: not counted');

  // AC-02: two cartons of 12 and three loose against 30, recorded without a reason.
  await recordFromSheet(page, 'Training cones', { cartons: '2', loose: '3', preview: '27' });
  const cones = page.getByRole('row', { name: /Training cones/ });
  await expect(cones).toContainText('Training conesShelf A3027−3Variance needs a reason');
  await expect(readiness(page)).toContainText('Training cones: variance needs a reason');

  // The Discrepancies view lists only lines whose official quantity differs from the baseline.
  await page.getByLabel('Show').selectOption('discrepancies');
  await expect(page.getByRole('table')).toContainText('1 of 2 lines');
  await expect(page.getByRole('row', { name: /Training bibs/ })).toHaveCount(0);
  await page.getByLabel('Show').selectOption('all');

  // Decision 5: the reason must be on the official observation, so the line is recorded again with one.
  await recordFromSheet(page, 'Training cones', { cartons: '2', loose: '3', reason: 'Three cones damaged' });
  await expect(cones).toContainText('−3Three cones damagedVariance explained');
  await recordFromSheet(page, 'Training bibs', { cartons: '', loose: '10' });
  await expect(page.getByRole('row', { name: /Training bibs/ })).toContainText('1010' + '0Matches');
  await expect(readiness(page)).toHaveText('Ready to submit.');
  await page.getByLabel('Sort by').selectOption('variance');
  await expect(page.getByRole('row').nth(1)).toContainText('Training cones');

  const { rows } = await db.query(`SELECT e.observation->>'reason' AS reason, r.quantity FROM shared_row r
    JOIN record_event e ON e.id=r.official_event WHERE r.count_id=$1 ORDER BY r.item_id`, [countId]);
  expect(rows).toEqual([{ reason: null, quantity: 10 }, { reason: 'Three cones damaged', quantity: 27 }]);
  await context.close();
});

test('H4-01 AC-09: item selection never widens access, and readiness covers lines assigned to others', async ({ playwright }) => {
  const countId = await seededCount(playwright, { 'north-cones': 'h4-counter', 'north-bibs': 'h4-counter-2' });
  const counter = await api(playwright, 'h4counter');
  const other = await api(playwright, 'h4other');
  const cones = countId + '/north-cones';
  expect((await json(await counter.get('/api/item?itemId=' + encodeURIComponent(cones)))).body.id).toBe(cones);
  expect((await json(await other.get('/api/item?itemId=' + encodeURIComponent(cones)))).status).toBe(404);
  expect((await json(await other.get('/api/record-grant?itemId=' + encodeURIComponent(cones)))).status).toBe(403);
  expect((await json(await counter.get('/api/item?itemId='))).status).toBe(400);
  const detail = (await json(await counter.get('/api/counts/' + countId))).body;
  expect(detail.lines.map(line => line.itemId)).toEqual([cones]);
  expect(detail.blockers).toEqual([
    { itemId: cones, kind: 'missing', item: 'Training cones' },
    { itemId: countId + '/north-bibs', kind: 'missing', item: 'Training bibs' }]);
  // A reason longer than 512 characters is refused before any effect.
  const { grant } = (await json(await counter.get('/api/record-grant?itemId=' + encodeURIComponent(cones)))).body;
  const long = await json(await counter.post('/api/recordings', { data: { itemId: cones, baseRevision: 1, grant,
    operationId: grant.signature + '.' + randomUUID(), mode: 'units', cartons: '', loose: '27', reason: 'x'.repeat(513) } }));
  expect(long.status).toBe(400);
  expect((await db.query('SELECT count(*)::int AS n FROM record_event WHERE item_id=$1', [cones])).rows).toEqual([{ n: 0 }]);
});

// Slice 4: navigation restore (AC-04, I8) and the v4 draft that keeps a partial reason.
async function storedHeads(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const request = open.result.transaction('heads').objectStore('heads').getAll();
      request.onsuccess = () => { open.result.close(); resolve(request.result); };
      request.onerror = () => reject(request.error);
    };
  }));
}
async function official(countId) {
  const { rows } = await db.query(`SELECT
    (SELECT count(*)::int FROM record_event e JOIN shared_row r ON r.tenant_id=e.tenant_id AND r.item_id=e.item_id WHERE r.count_id=$1) AS events,
    (SELECT json_agg(json_build_array(item_id,quantity,version_offset) ORDER BY item_id) FROM shared_row WHERE count_id=$1) AS rows,
    (SELECT count(*)::int FROM count_command WHERE count_id=$1) AS receipts,
    (SELECT cursor FROM shared_count WHERE count_id=$1) AS cursor`, [countId]);
  return rows[0];
}

test('H4-01 AC-04: Back, reload, closure and a narrow layout restore filter, sort, anchor and a partial reason', async ({ browser, playwright }) => {
  const countId = await seededCount(playwright, { 'north-cones': 'h4-counter', 'north-bibs': 'h4-counter', 'north-balls': 'h4-counter' });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + countId);
  await page.getByLabel('Show').selectOption('uncounted');
  await page.getByLabel('Sort by').selectOption('item');
  await page.getByRole('link', { name: 'Count Match balls' }).click();

  // A partial reason is part of the saved and synced draft (schema version 4).
  await page.getByLabel('Loose units', { exact: true }).fill('2');
  await page.getByLabel('Variance reason').fill('Two balls fl');
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const head = (await storedHeads(page)).find(value => value?.itemId === countId + '/north-balls');
  expect(head).toMatchObject({ schemaVersion: 4, loose: '2', reason: 'Two balls fl' });
  const { rows: [published] } = await db.query(`SELECT state FROM private_checkpoint WHERE item_id=$1`, [countId + '/north-balls']);
  expect(published.state).toMatchObject({ schemaVersion: 4, reason: 'Two balls fl' });
  const before = await official(countId);

  await page.reload();
  await expect(page.getByLabel('Variance reason')).toHaveValue('Two balls fl');
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('2');

  // Back returns to the same view with the anchored line focused.
  await page.getByRole('link', { name: 'Back to count sheet' }).click();
  await expect(page.getByLabel('Show')).toHaveValue('uncounted');
  await expect(page.getByLabel('Sort by')).toHaveValue('item');
  await expect(page.getByRole('link', { name: 'Count Match balls' })).toBeFocused();
  await expect(page.getByRole('row').nth(1)).toContainText('Match balls');

  // A narrow layout and a closed and reopened page restore the same position.
  await page.setViewportSize({ width: 375, height: 700 });
  await page.reload();
  await expect(page.getByRole('link', { name: 'Count Match balls' })).toBeFocused();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto('/#/counts/' + countId);
  await expect(reopened.getByLabel('Show')).toHaveValue('uncounted');
  await expect(reopened.getByRole('link', { name: 'Count Match balls' })).toBeFocused();
  // I8: restoring navigation and drafts changed no official data.
  expect(await official(countId)).toEqual(before);
  await context.close();
});

test('H4-01 AC-04/I8: an anchor outside the view is explained, and a newer saved view is preserved', async ({ browser, playwright }) => {
  const countId = await seededCount(playwright, { 'north-cones': 'h4-counter', 'north-bibs': 'h4-counter' });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: fixtureHeaders('h4counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + countId);
  await expect(page.getByLabel('Show')).toHaveValue('all');
  const key = 'spectov-h4-sheet:' + JSON.stringify([JSON.stringify(['north', 'h4-counter']), countId]);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, JSON.stringify(
    { schemaVersion: 1, countId, filter: 'discrepancies', sort: 'shelf', anchor: countId + '/north-cones' })]);
  await page.reload();
  await expect(page.getByLabel('Show')).toHaveValue('discrepancies');
  await expect(page.getByRole('status', { name: 'Sheet position' })).toHaveText('The line you were on is not shown in this view.');

  const newer = JSON.stringify({ schemaVersion: 99, countId, view: 'future' });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [key, newer]);
  await page.reload();
  await expect(page.getByLabel('Show')).toHaveValue('all');
  await page.getByLabel('Sort by').selectOption('variance');
  expect(await page.evaluate(key => localStorage.getItem(key), key)).toBe(newer);
  await context.close();
});
