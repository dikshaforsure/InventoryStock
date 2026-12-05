import { expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-02 browser suite (Microsoft Edge). FR-08, FR-10, NFR-01 · AC-08, AC-10, AC-11.
// Approved Q1: no clock seam in product code. A device that fetched its grant long ago is modelled by the
// fixture answering /api/record-grant with a grant signed for that earlier sign-in time; the server then
// judges the command by that time, exactly as for a real old grant. The browser's own clock is moved with
// Playwright's clock only to show that a page left open across the absence locks.
const origin = 'http://127.0.0.1:4173';
const day = 86_400_000;
const locked = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';
let db;
let secret;
test.beforeAll(async () => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h5-coordinator') ON CONFLICT DO NOTHING`);
  secret = (await db.query('SELECT secret FROM command_authority WHERE singleton')).rows[0].secret;
});
test.afterAll(async () => { await db.end(); });

async function signInHeaders(playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return response.json();
}
// One line of a new count, assigned to h5-counter through the Coordinator commands.
async function line(playwright) {
  const coordinator = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5coordinator') });
  const countId = randomUUID();
  const itemId = countId + '/north-bibs';
  const run = async (url, details) => {
    const { grant } = await (await coordinator.get(`/api/counts/${countId}/grant`)).json();
    expect((await coordinator.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  };
  await run('/api/counts', { countId, name: 'H5-02 return ' + countId.slice(0, 8), items: ['north-bibs'] });
  await run(`/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' }] });
  return itemId;
}
const itemGrantAt = (itemId, issued) => ({ issued,
  signature: createHmac('sha256', secret).update(JSON.stringify(['north', 'h5-counter', itemId, issued])).digest('hex') });
// Every queued recording on the device, with its stored bytes.
const queued = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('spectov-checkpoints');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    const store = database.transaction('heads', 'readonly').objectStore('heads');
    const all = store.getAll();
    all.onsuccess = () => { database.close(); resolve(all.result.filter(value => value?.command?.itemId).map(value => JSON.parse(JSON.stringify(value)))); };
    all.onerror = () => reject(all.error);
  };
}));
const effects = async itemId => ({
  events: Number((await db.query('SELECT count(*) FROM record_event WHERE item_id=$1', [itemId])).rows[0].count),
  receipts: Number((await db.query('SELECT count(*) FROM command_outcome WHERE item_id=$1', [itemId])).rows[0].count),
});
const status = page => page.getByRole('status', { name: 'Recording status' });
async function queueUnits(page, loose) {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
}

test('H5-02 31-day return: an expired queued recording is kept, never resent, and a fresh explicit recording counts once', async ({ browser, playwright }) => {
  const itemId = await line(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  await context.clock.install();
  const page = await context.newPage();
  // This device's grant dates from a sign-in 31 days before the return.
  const issued = Date.now() - 31 * day;
  await page.route('**/api/record-grant*', route => route.fulfill({ json: { itemId, grant: itemGrantAt(itemId, issued) } }));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(page.getByLabel('Loose units', { exact: true })).toBeVisible();
  await context.setOffline(true);
  await queueUnits(page, '7');
  const [original] = await queued(page);
  expect(original).toMatchObject({ disposition: 'queued', command: { itemId, loose: '7', grant: { issued } } });

  // The page stays open across the absence: the live lease cannot cover it, so protected work locks.
  // The page's own lease timers lock it, and the editor is removed; nothing is written or sent.
  await page.clock.fastForward(31 * day);
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveCount(0);
  expect(await queued(page)).toEqual([original]);

  // The user returns, signs in again, and sends the queued recording explicitly.
  await page.unroute('**/api/record-grant*');
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await context.setOffline(false);
  await page.reload();
  const entry = page.getByRole('listitem').filter({ hasText: /^7 · / });
  await expect(entry).toBeVisible();
  expect(await effects(itemId)).toEqual({ events: 0, receipts: 0 });
  const sends = [];
  page.on('request', request => { if (request.url().endsWith('/api/recordings')) sends.push(request.postDataJSON()); });
  await entry.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Recording outcome: expired-unconfirmed');
  await expect(entry).toContainText('expired-unconfirmed');
  await expect(entry.getByRole('button', { name: 'Send recording' })).toBeDisabled();
  // One delivery, under the original ID and bytes; the server ran nothing and wrote no receipt.
  expect(sends).toEqual([original.command]);
  expect(await effects(itemId)).toEqual({ events: 0, receipts: 0 });
  const [kept] = await queued(page);
  expect(kept).toEqual({ ...original, disposition: 'expired-unconfirmed' });

  // Reconciliation: the receipt lookup by the original ID finds nothing, and the known expiry is kept.
  await entry.getByRole('button', { name: 'Check outcome' }).click();
  await expect(status(page)).toHaveText('No receipt was found. The recording is known to be expired and unconfirmed.');
  expect(await queued(page)).toEqual([kept]);

  // A fresh, explicit recording against the current revision is a new command and counts once.
  // A storage-full failure first: nothing is queued and the status says so.
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      IDBObjectStore.prototype.add = add;
      throw new DOMException('Fixture storage full', 'QuotaExceededError');
    };
  });
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Could not confirm the operation. Check its outcome before retrying.');
  expect(await queued(page)).toEqual([kept]);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  const fresh = (await queued(page)).find(value => value.command.operationId !== original.command.operationId);
  expect(fresh.command).toMatchObject({ loose: '6' });
  expect(fresh.command.grant.issued).toBeGreaterThan(issued);
  await page.getByRole('listitem').filter({ hasText: /^6/ }).getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  expect(await effects(itemId)).toEqual({ events: 1, receipts: 1 });
  expect(sends.map(sent => sent.operationId)).toEqual([original.command.operationId, fresh.command.operationId]);
  // The expired entry is still there, still labelled, and was never sent again.
  expect((await queued(page)).find(value => value.command.operationId === original.command.operationId)).toEqual(kept);
  await context.close();
});

test('H5-02 31-day return: a recording whose reply was lost before the absence is reconciled by its original ID', async ({ browser, playwright }) => {
  const itemId = await line(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  // A grant from 29 days ago is still inside its window when it is sent.
  const issued = Date.now() - 29 * day;
  await page.route('**/api/record-grant*', route => route.fulfill({ json: { itemId, grant: itemGrantAt(itemId, issued) } }));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await queueUnits(page, '8');
  const [original] = await queued(page);
  // The server commits the recording, but its reply never reaches the device.
  await page.route('**/api/recordings', async route => { await route.fetch(); await route.abort(); }, { times: 1 });
  const entry = page.getByRole('listitem').filter({ hasText: /^8/ });
  await entry.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Could not confirm the operation. Check its outcome before retrying.');
  expect(await effects(itemId)).toEqual({ events: 1, receipts: 1 });
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();

  // After the absence and a fresh sign-in, the receipt is found by the original ID, within its 60 days.
  await page.unroute('**/api/record-grant*');
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.reload();
  await entry.getByRole('button', { name: 'Check outcome' }).click();
  await expect(entry).toContainText('recorded');
  expect((await queued(page)).map(value => [value.command.operationId, value.disposition])).toEqual([[original.command.operationId, 'recorded']]);
  expect(await effects(itemId)).toEqual({ events: 1, receipts: 1 });
  await context.close();
});

// ---- Slice 3: a 7-day return and the authorized rebase (approved Q2, Q4, Q7) -----------------------------
// The absence is modelled as in slice 2: the open page's clock is moved forward, the device's grant is signed
// for the earlier sign-in, and the user signs in afresh, which ends the earlier fixture session for good.
// The changes made while the user is away go through the real commands, except that a line is retired with
// the existing stocktake_item.stocktake_open flag and an assignment with assignment_active (approved Q4).
// Nothing is deleted.
// Every local record on the device, keyed as text.
const stored = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('spectov-checkpoints');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    const store = database.transaction('heads', 'readonly').objectStore('heads');
    const keys = store.getAllKeys();
    const values = store.getAll();
    values.onsuccess = () => {
      database.close();
      resolve(keys.result.map((key, i) => ({ key: JSON.stringify(key), value: JSON.parse(JSON.stringify(values.result[i])) })));
    };
    values.onerror = () => reject(values.error);
  };
}));
const sharedSlot = async page => (await stored(page)).find(entry => entry.key.includes('"shared"'))?.value;
// A count whose lines are assigned to the given users, through the Coordinator commands.
async function lines(playwright, items, users) {
  const coordinator = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5coordinator') });
  const countId = randomUUID();
  await countCommand(coordinator, '/api/counts', countId, { countId, name: 'H5-02 rebase ' + countId.slice(0, 8), items });
  const itemIds = items.map(item => countId + '/' + item);
  await countCommand(coordinator, `/api/counts/${countId}/assignments`,
    countId, { assignments: itemIds.flatMap(itemId => users.map(userId => ({ itemId, userId }))) });
  return { countId, itemIds, coordinator };
}
async function countCommand(c, url, countId, details) {
  const { grant } = await (await c.get(`/api/counts/${countId}/grant`)).json();
  const response = await c.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } });
  expect(response.status(), url).toBe(200);
  return response.json();
}
const countRevision = async countId => (await db.query('SELECT revision FROM shared_count WHERE count_id=$1', [countId])).rows[0].revision;
const transition = async (c, countId, kind, extra = {}) =>
  countCommand(c, `/api/counts/${countId}/${kind}`, countId, { revision: await countRevision(countId), ...extra });
// A recording made by another user through the API, as that user's own device would.
async function recordAs(c, itemId, loose, reason = null) {
  const item = await (await c.get('/api/item?itemId=' + encodeURIComponent(itemId))).json();
  const { grant } = await (await c.get('/api/record-grant?itemId=' + encodeURIComponent(itemId))).json();
  const response = await c.post('/api/recordings', { data: { itemId, baseRevision: item.revision, mode: 'units', cartons: '', loose, reason,
    grant, operationId: grant.signature + '.' + randomUUID() } });
  expect(response.status()).toBe(200);
  return response.json();
}
const rowRevision = async itemId => (await db.query(`SELECT i.revision+r.version_offset AS revision FROM stocktake_item i
  JOIN shared_row r ON r.item_id=i.id WHERE i.id=$1`, [itemId])).rows[0].revision;
const eventsBy = async (itemId, actor) => Number((await db.query(
  'SELECT count(*) FROM record_event WHERE item_id=$1 AND actor=$2', [itemId, actor])).rows[0].count);
// Requests that would upload work: recordings, resolutions, checkpoint publication and its receipt.
function watchUploads(page) {
  const uploads = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && (path === '/api/recordings' || path === '/api/checkpoints' || path === '/api/item-ack' ||
      path.startsWith('/api/conflicts/'))) uploads.push(request.method() + ' ' + path);
  });
  return uploads;
}
async function saveUnits(page, loose, reason) {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  if (reason !== undefined) await page.getByLabel('Variance reason').fill(reason);
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}
const refreshShared = page => page.getByRole('button', { name: 'Refresh shared count' }).click();
// Leave a page open across the absence: the lease cannot cover it, so it locks and writes nothing.
async function away(page, days) {
  const before = await stored(page);
  await page.clock.fastForward(days * day);
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
  return before;
}
const changesRequests = page => {
  const urls = [];
  page.on('request', request => { if (/\/api\/counts\/[^/]+\/changes/.test(request.url())) urls.push(new URL(request.url()).search); });
  return urls;
};

test('H5-02 7-day return to an Open count: a changed row is compared, a retired line opens read-only, and B matches the server', async ({ browser, playwright }) => {
  const { countId, itemIds: [bibs, cones], coordinator } = await lines(playwright, ['north-bibs', 'north-cones'], ['h5-counter', 'h5-other']);
  const bHeaders = await signInHeaders(playwright, 'h5other');
  const bApi = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: bHeaders });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  await context.clock.install();
  const page = await context.newPage();
  const uploads = watchUploads(page);

  // A: on cones, a saved draft with a partial variance reason.
  await page.goto('/?item=' + encodeURIComponent(cones));
  await saveUnits(page, '25', 'Five lent to');
  // A: on bibs, a draft synced to the server, then queued offline as Record Count under a grant from a sign-in
  // 7 days before the return.
  const issued = Date.now() - 7 * day;
  await page.route('**/api/record-grant*', route => route.fulfill({ json: { itemId: bibs, grant: itemGrantAt(bibs, issued) } }));
  await page.goto('/?item=' + encodeURIComponent(bibs));
  const base = await rowRevision(bibs);
  await saveUnits(page, '9');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  await refreshShared(page);
  await expect(page.getByText(`Shared official quantity blank · revision ${base}`)).toBeVisible();
  const cachedBefore = await sharedSlot(page);
  await context.setOffline(true);
  await queueUnits(page, '9');
  // Then a newer draft, saved on the device and not sent.
  await saveUnits(page, '8', 'Two torn');
  const synced = uploads.length;
  const kept = await away(page, 7);

  // While A is away: B records bibs, so its row changes, and the Coordinator retires cones on the open count.
  await recordAs(bApi, bibs, '10');
  await db.query('UPDATE stocktake_item SET stocktake_open=false WHERE id=$1', [cones]);
  const changed = await rowRevision(bibs);
  expect(changed).toBe(base + 1);

  // A signs in again. Nothing was uploaded while locked, and the work is kept.
  await page.unroute('**/api/record-grant*');
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await context.setOffline(false);
  const changes = changesRequests(page);
  await page.reload();
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`official quantity is now 10 at revision ${changed}`);
  await expect(review).toContainText(`Your draft from revision ${base}: 8 units · reason: Two torn`);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Record Count', exact: true })).toBeDisabled();
  expect(uploads.length).toBe(synced);
  for (const entry of kept) expect(await stored(page)).toContainEqual(entry);

  // Q2: the view cached under the earlier sign-in is replaced from a snapshot, never continued from its cursor.
  await refreshShared(page);
  await expect(page.getByText(`Shared official quantity 10 · revision ${changed}`)).toBeVisible();
  expect(changes).toEqual(['']);
  const cachedAfter = await sharedSlot(page);
  expect(cachedAfter.session).toBeGreaterThan(cachedBefore.session);
  expect(cachedAfter.visibility).not.toBe(cachedBefore.visibility);
  expect(cachedAfter.rows.map(row => row.itemId)).toEqual([bibs]);

  // Permitted work resumes only by an explicit choice: the queued recording is sent and kept as a competing
  // observation against its original base; it executes once.
  const entry = page.getByRole('listitem').filter({ hasText: /^9 · / });
  await entry.getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server kept this as a competing observation. The official quantity is contested.');
  expect(await eventsBy(bibs, 'h5-counter')).toBe(1);
  // The newer draft needs the D-02 comparison and an explicit choice before it can be recorded.
  const current = await rowRevision(bibs);
  await expect(review).toContainText(`at revision ${current}`);
  await review.getByRole('button', { name: `Continue this draft at revision ${current}` }).click();
  await expect(page.getByRole('status', { name: 'Draft review' })).toHaveText(`Draft moved to revision ${current}. Review it before recording.`);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('8');
  expect(uploads.filter(upload => upload.endsWith('/api/recordings'))).toEqual(['POST /api/recordings']);

  // Q4: the retired line reopens its draft read-only, with the reason kept, and offers nothing to send.
  await page.goto('/?item=' + encodeURIComponent(cones));
  await expect(page.getByRole('status', { name: 'Draft disposition' })).toHaveText('This line is no longer open for counting, so your draft opens read-only.');
  await expect(page.getByLabel('Draft values')).toContainText('25 units');
  await expect(page.getByLabel('Draft values')).toContainText('Five lent to');
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveCount(0);
  expect(await eventsBy(cones, 'h5-counter')).toBe(0);

  // B, at quiescence: unsaved input survives a rebase of the shared view, B's own draft branch is kept beside
  // A's, A's drafts never appear on B, and B's cached view equals the server's snapshot for B's own principal.
  const other = await browser.newContext({ baseURL: origin, extraHTTPHeaders: bHeaders });
  const pageB = await other.newPage();
  await pageB.goto('/?item=' + encodeURIComponent(bibs));
  await expect(pageB.getByRole('region', { name: 'Changed since viewed' })).toHaveCount(0);
  await saveUnits(pageB, '12');
  await pageB.getByLabel('Loose units', { exact: true }).fill('3');
  await refreshShared(pageB);
  await expect(pageB.getByText(/^Shared official quantity/)).toBeVisible();
  await expect(pageB.getByLabel('Loose units', { exact: true })).toHaveValue('3');
  await pageB.getByRole('button', { name: 'Find drafts' }).click();
  const aSources = (await stored(page)).map(found => found.value?.source).filter(Boolean);
  await expect(pageB.getByRole('list', { name: 'Drafts' })).toBeVisible();
  for (const source of aSources) await expect(pageB.getByRole('list', { name: 'Drafts' })).not.toContainText(source.slice(0, 8));
  const truth = await (await bApi.get(`/api/counts/${countId}/changes`)).json();
  expect(truth.snapshot).toBe(true);
  const cachedB = await sharedSlot(pageB);
  expect({ cursor: cachedB.cursor, visibility: cachedB.visibility, rows: cachedB.rows })
    .toEqual({ cursor: truth.cursor, visibility: truth.visibility, rows: truth.rows });
  expect((await stored(pageB)).some(found => found.value?.loose === '12' && found.value?.itemId === bibs)).toBe(true);
  expect((await stored(page)).some(found => found.value?.loose === '8' && found.value?.itemId === bibs && found.value?.source)).toBe(true);
  expect(Number((await db.query(`SELECT count(*) FROM private_checkpoint WHERE user_id='h5-counter' AND item_id=$1`, [bibs])).rows[0].count)).toBe(1);
  // Settle the competing observations through a delegated resolver, so the suite leaves no conflict open.
  await countCommand(coordinator, `/api/counts/${countId}/delegations`, countId, { role: 'resolver', userId: 'h5-reviewer', enabled: true });
  const resolver = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5reviewer') });
  const { conflict: contested } = (await sharedSlot(pageB)).rows.find(row => row.itemId === bibs);
  const detail = await (await resolver.get(`/api/conflicts/${contested.id}`)).json();
  const chosen = detail.observations.find(found => found.actor === 'h5-counter');
  const resolved = await resolver.post(`/api/conflicts/${contested.id}/resolve`, { data: { version: detail.version, selected: chosen.id,
    grant: detail.grant, operationId: detail.grant.signature + '.' + randomUUID() } });
  expect((await resolved.json()).disposition).toBe('resolved');
  expect((await db.query('SELECT count(*) FROM count_conflict WHERE item_id=$1 AND resolved_at IS NULL', [bibs])).rows[0].count).toBe('0');
  await context.close();
  await other.close();
});

test('H5-02 7-day return to a Returned count: the correction step is revalidated and the cached view restarts from a snapshot', async ({ browser, playwright }) => {
  const { countId, itemIds: [bibs], coordinator } = await lines(playwright, ['north-bibs'], ['h5-counter', 'h5-other']);
  const bApi = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5other') });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  await context.clock.install();
  const page = await context.newPage();
  const uploads = watchUploads(page);
  await page.goto('/?item=' + encodeURIComponent(bibs));
  const base = await rowRevision(bibs);
  await saveUnits(page, '8', 'Two torn');
  await refreshShared(page);
  await expect(page.getByText(`Shared official quantity blank · revision ${base}`)).toBeVisible();
  const cachedBefore = await sharedSlot(page);
  const kept = await away(page, 7);

  // While A is away: B records and submits, and a delegated Reviewer returns the count.
  await recordAs(bApi, bibs, '10');
  await transition(bApi, countId, 'submit');
  await countCommand(coordinator, `/api/counts/${countId}/delegations`, countId, { role: 'reviewer', userId: 'h5-reviewer', enabled: true });
  const reviewer = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5reviewer') });
  await transition(reviewer, countId, 'return', { reason: 'Recount bibs' });
  const changed = await rowRevision(bibs);

  // A signs in again, after the Submit fence, so the correction step is open to this session.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  const changes = changesRequests(page);
  await page.reload();
  await expect(page.getByLabel('Return reason')).toHaveText(`Returned: Recount bibs · count revision ${await countRevision(countId)}`);
  await expect(page.getByText('Sign in again to record.', { exact: false })).toHaveCount(0);
  const review = page.getByRole('region', { name: 'Changed since viewed' });
  await expect(review).toContainText(`official quantity is now 10 at revision ${changed}`);
  await expect(review).toContainText(`Your draft from revision ${base}: 8 units · reason: Two torn`);
  for (const entry of kept) expect(await stored(page)).toContainEqual(entry);
  expect(uploads).toEqual([]);

  // Q2: the visible lines are unchanged, so the server would continue the old cursor; the client still starts
  // again from a snapshot under the new sign-in. An interrupted pull keeps the cached view, and once the view
  // was written under this sign-in, later pulls continue from its cursor.
  await page.route('**/api/counts/*/changes*', route => route.abort(), { times: 1 });
  await refreshShared(page);
  await expect(status(page)).toHaveText('Could not confirm the operation. Check its outcome before retrying.');
  expect(await sharedSlot(page)).toEqual(cachedBefore);
  await refreshShared(page);
  await expect(page.getByText(`Shared official quantity 10 · revision ${changed}`)).toBeVisible();
  const cachedAfter = await sharedSlot(page);
  expect(cachedAfter.visibility).toBe(cachedBefore.visibility);
  expect(cachedAfter.session).toBeGreaterThan(cachedBefore.session);
  await refreshShared(page);
  await expect.poll(() => changes.length).toBe(3);
  expect(changes).toEqual(['', '', `?after=${cachedAfter.cursor}&visibility=${cachedAfter.visibility}`]);

  // The correction is recorded only after the explicit comparison, once, under the fresh sign-in.
  await review.getByRole('button', { name: `Continue this draft at revision ${changed}` }).click();
  await expect(page.getByRole('status', { name: 'Draft review' })).toHaveText(`Draft moved to revision ${changed}. Review it before recording.`);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  await page.getByRole('listitem').filter({ hasText: /^8 · reason: Two torn/ }).getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  await expect(page.getByLabel('Official quantity', { exact: true })).toHaveText('8');
  expect(await eventsBy(bibs, 'h5-counter')).toBe(1);
  await context.close();
});

test('H5-02 7-day return to Submitted and Approved counts: drafts reopen read-only, are kept, and nothing is sent', async ({ browser, playwright }) => {
  const submitted = await lines(playwright, ['north-bibs'], ['h5-counter', 'h5-other']);
  const approved = await lines(playwright, ['north-bibs'], ['h5-counter', 'h5-other']);
  const bApi = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5other') });
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  await context.clock.install();
  const page = await context.newPage();
  const uploads = watchUploads(page);
  await page.goto('/?item=' + encodeURIComponent(submitted.itemIds[0]));
  await saveUnits(page, '7', 'Three lost');
  await page.goto('/?item=' + encodeURIComponent(approved.itemIds[0]));
  await saveUnits(page, '6', 'Four lost');
  const kept = await away(page, 7);

  // While A is away: B records and submits both counts, and a delegated Reviewer approves the second.
  for (const { countId, itemIds: [itemId] } of [submitted, approved]) {
    await recordAs(bApi, itemId, '10');
    await transition(bApi, countId, 'submit');
  }
  await countCommand(approved.coordinator, `/api/counts/${approved.countId}/delegations`, approved.countId,
    { role: 'reviewer', userId: 'h5-reviewer', enabled: true });
  const reviewer = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5reviewer') });
  await transition(reviewer, approved.countId, 'approve');

  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/?item=' + encodeURIComponent(submitted.itemIds[0]));
  await expect(page.getByLabel('Count state')).toContainText('Status: Submitted');
  await expect(page.getByRole('status', { name: 'Draft disposition' }))
    .toHaveText('The count is submitted, so your draft opens read-only and stays outside the submission.');
  // The draft was saved before B's recording changed the row; it is shown with the revision it was drafted against.
  await expect(page.getByLabel('Draft values')).toContainText('7 units');
  await expect(page.getByLabel('Draft values')).toContainText('Three lost');
  await expect(page.getByLabel('Draft values')).toContainText(`Drafted against row revision${(await rowRevision(submitted.itemIds[0])) - 1}`);
  await page.goto('/?item=' + encodeURIComponent(approved.itemIds[0]));
  await expect(page.getByLabel('Count state')).toContainText('Status: Approved');
  await expect(page.getByRole('status', { name: 'Draft disposition' }))
    .toHaveText('The count is approved and cannot be edited or reopened. Your draft is kept separately and cannot change it.');
  await expect(page.getByLabel('Draft values')).toContainText('Four lost');
  await expect(page.getByRole('link', { name: 'Open final report' })).toBeVisible();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveCount(0);
  for (const entry of kept) expect(await stored(page)).toContainEqual(entry);
  expect(uploads).toEqual([]);
  for (const { itemIds: [itemId] } of [submitted, approved]) expect(await eventsBy(itemId, 'h5-counter')).toBe(0);
  await context.close();
});

test('H5-02 7-day return after the assignment was withdrawn: the work stays locked and kept, and returns with access (Q7)', async ({ browser, playwright }) => {
  const { itemIds: [bibs] } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  await context.clock.install();
  const page = await context.newPage();
  const uploads = watchUploads(page);
  await page.goto('/?item=' + encodeURIComponent(bibs));
  await saveUnits(page, '5', 'Five gone');
  await queueUnits(page, '5');
  await saveUnits(page, '4');
  const kept = await away(page, 7);

  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-counter'`, [bibs]);
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.reload();
  // Lost access reads differently from a retired line, discloses nothing, and offers nothing to send.
  await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
  // Slice 5 (approved Q7): the one control offered is the deliberate discard, with identity proof only; nothing can be sent.
  await expect(page.getByRole('button')).toHaveText(["Discard this line's work on this device"]);
  expect(await stored(page)).toEqual(kept);
  expect(uploads).toEqual([]);
  expect(await eventsBy(bibs, 'h5-counter')).toBe(0);

  // The same account given access again: a fresh validation restores the kept work, which is still not sent.
  await db.query(`UPDATE count_assignment SET assignment_active=true WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-counter'`, [bibs]);
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('4');
  await expect(page.getByRole('listitem').filter({ hasText: /^5 · reason: Five gone · queued/ })).toBeVisible();
  expect(uploads).toEqual([]);
  await context.close();
});
