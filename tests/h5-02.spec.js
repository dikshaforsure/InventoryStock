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
