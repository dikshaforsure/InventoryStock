import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-02 slice 4, client side (Microsoft Edge). AC-10, NFR-03 · approved Q8.
// Device data is written by the product itself, then read and re-seeded byte for byte through a probe page on the
// same origin that never runs product code, so every comparison is of the stored bytes.
const origin = 'http://127.0.0.1:4173';
const database = 'spectov-checkpoints';
const scope = JSON.stringify(['north', 'h5-counter']);
let db;
test.beforeAll(async () => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h5-coordinator') ON CONFLICT DO NOTHING`);
});
test.afterAll(async () => { await db.end(); });

async function signInHeaders(playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return response.json();
}
async function line(playwright) {
  const coordinator = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5coordinator') });
  const countId = randomUUID();
  const itemId = countId + '/north-bibs';
  const run = async (url, details) => {
    const { grant } = await (await coordinator.get(`/api/counts/${countId}/grant`)).json();
    expect((await coordinator.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  };
  await run('/api/counts', { countId, name: 'H5-02 migration ' + countId.slice(0, 8), items: ['north-bibs'] });
  await run(`/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: 'h5-counter' }] });
  return itemId;
}
const status = page => page.getByRole('status', { name: 'Recording status' });
async function saveUnits(page, loose, reason) {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  if (reason !== undefined) await page.getByLabel('Variance reason').fill(reason);
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}
function watchUploads(page) {
  const uploads = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && ['/api/recordings', '/api/checkpoints', '/api/item-ack', '/api/session/sign-out'].includes(path)) uploads.push(path);
  });
  return uploads;
}
// A page of the origin that runs no product code.
async function probe(context) {
  const page = await context.newPage();
  await page.route('**/storage-probe', route => route.fulfill({ contentType: 'text/html', body: '<title>Probe</title>' }));
  await page.goto(origin + '/storage-probe');
  return page;
}
// Everything stored: the database version and stores, every record of every store (keys kept as keys), and localStorage.
const dump = page => page.evaluate(name => new Promise((resolve, reject) => {
  const request = indexedDB.open(name);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const opened = request.result;
    const stores = [...opened.objectStoreNames].sort();
    const records = {};
    if (!stores.length) { opened.close(); resolve({ version: opened.version, stores, records, local: { ...localStorage } }); return; }
    const transaction = opened.transaction(stores, 'readonly');
    for (const store of stores) {
      const keys = transaction.objectStore(store).getAllKeys();
      const values = transaction.objectStore(store).getAll();
      transaction.addEventListener('complete', () => {
        records[store] = keys.result.map((key, i) => [key, JSON.stringify(values.result[i])]);
      });
    }
    transaction.oncomplete = () => { opened.close(); resolve({ version: opened.version, stores, records, local: { ...localStorage } }); };
  };
}), database);
// Write a database as an earlier or later client would have: the given version and stores, the records, and localStorage.
// With hold, the connection stays open and ignores version changes, as an older tab that has not closed would.
const seed = (page, { version, stores, records, local }, hold = false) => page.evaluate(({ name, version, stores, records, local, hold }) =>
  new Promise((resolve, reject) => {
    for (const [key, value] of Object.entries(local)) localStorage.setItem(key, value);
    const request = indexedDB.open(name, version);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => { for (const store of stores) request.result.createObjectStore(store); };
    request.onsuccess = () => {
      const opened = request.result;
      const transaction = opened.transaction(stores, 'readwrite');
      for (const store of stores) for (const [key, value] of records[store] ?? []) transaction.objectStore(store).add(JSON.parse(value), key);
      transaction.oncomplete = () => {
        if (hold) window.heldDatabase = opened; else opened.close();
        resolve();
      };
      transaction.onabort = () => reject(transaction.error);
    };
  }), { name: database, version, stores, records, local, hold });

test('H5-02 slice 4: an interrupted IndexedDB upgrade with a full outbox keeps every record byte for byte, then completes', async ({ browser, playwright }) => {
  const itemId = await line(playwright);
  // The product writes a full outbox: a draft with a variance reason, a queued Record Count, a newer draft, a cached view.
  const writer = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await writer.newPage();
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await saveUnits(page, '5', 'Five gone');
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  await saveUnits(page, '4');
  await page.getByRole('button', { name: 'Refresh shared count' }).click();
  await expect(page.getByText(/^Shared official quantity blank/)).toBeVisible();
  const written = await dump(page);
  await writer.close();
  expect(written.version).toBe(2);
  const key = JSON.stringify([scope, itemId]);
  // Resolution intent, H4 count command and a pending sign-out of another account are added beside it, in the product's shapes.
  const heads = [...written.records.heads,
    [[key, ['resolution', '00000000-0000-4000-8000-0000000000a1', 1]], JSON.stringify({ conflictId: '00000000-0000-4000-8000-0000000000a1',
      command: { operationId: 'a'.repeat(64) + '.00000000-0000-4000-8000-0000000000a2', grant: { issued: 1, signature: 'b'.repeat(64) },
        version: 1, selected: '7' }, disposition: 'unknown' })]];
  const local = {
    ['spectov-h4-pending:' + scope]: JSON.stringify({ label: 'Submit', url: '/api/counts/x/submit', countId: 'x',
      body: { operationId: 'c'.repeat(64) + '.00000000-0000-4000-8000-0000000000a3', revision: 1 } }),
    ['spectov-h5-sign-out:' + JSON.stringify(['north', 'h5-other'])]: JSON.stringify({ scope: JSON.stringify(['north', 'h5-other']),
      grant: { issued: 1, session: 'd'.repeat(64), signature: 'e'.repeat(64) }, operationId: 'e'.repeat(64) + '.00000000-0000-4000-8000-0000000000a4' }),
  };
  expect(heads.map(([k]) => JSON.stringify(k)).filter(k => k.includes('"shared"') || k.includes('resolution')).length).toBe(2);

  // A device from before the claims store: version 1 with the same records, and an older tab still holding it open.
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const older = await probe(context);
  const v1 = { version: 1, stores: ['heads'], records: { heads }, local };
  await seed(older, v1, true);
  const app = await context.newPage();
  const uploads = watchUploads(app);
  await app.goto('/?item=' + encodeURIComponent(itemId));
  await expect(app.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
  // The older tab closes; the waiting upgrade then runs and is abandoned by the product, so nothing is half-upgraded.
  await older.evaluate(() => window.heldDatabase.close());
  const reader = await probe(context);
  await expect.poll(async () => (await dump(reader)).version).toBe(1);
  const after = await dump(reader);
  expect([after.version, after.stores]).toEqual([1, ['heads']]);
  expect(new Set(after.records.heads.map(([k, v]) => JSON.stringify([k, v])))).toEqual(new Set(heads.map(([k, v]) => JSON.stringify([k, v]))));
  expect(after.local).toEqual(local);

  // With no older tab, the upgrade completes: every record is kept byte for byte, and the last readable draft opens.
  await app.reload();
  await expect(app.getByLabel('Loose units', { exact: true })).toHaveValue('4');
  await expect(app.getByRole('listitem').filter({ hasText: /^5 · reason: Five gone · queued/ })).toBeVisible();
  await expect(app.getByRole('list', { name: 'Resolutions' })).toContainText('Resolution for version 1 · unknown');
  const upgraded = await dump(reader);
  expect(upgraded.version).toBe(2);
  expect(upgraded.stores).toEqual(['claims', 'heads']);
  const kept = new Set(upgraded.records.heads.map(([k, v]) => JSON.stringify([k, v])));
  for (const [k, v] of heads) expect(kept.has(JSON.stringify([k, v])), JSON.stringify(k)).toBe(true);
  expect(upgraded.local).toEqual(local);
  expect(uploads).toEqual([]);
  await context.close();
});

test('H5-02 slice 4: a database or draft written by a newer client is kept, nothing is saved, and the user is asked to update', async ({ browser, playwright }) => {
  const itemId = await line(playwright);
  const key = JSON.stringify([scope, itemId]);
  const update = 'Update InventoryStocks to a compatible version to open this draft. It is still saved on this device.';
  const future = JSON.stringify({ schemaVersion: 9, itemId, itemVersion: 1, source: '00000000-0000-4000-8000-0000000000b1', generation: 1,
    parent: null, mode: 'units', cartons: '', loose: '6', focus: null, futurePayload: { unknown: true } });

  // A newer database version, with a store this client does not know.
  const newer = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const reader = await probe(newer);
  const v3 = { version: 3, stores: ['claims', 'future', 'heads'], records: { heads: [[key, future]], future: [['x', '"later"']] }, local: {} };
  await seed(reader, v3);
  const before = await dump(reader);
  const page = await newer.newPage();
  const uploads = watchUploads(page);
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(page.getByRole('alert')).toHaveText(update);
  await expect(page.getByRole('button', { name: 'Save draft on this device' })).toHaveCount(0);
  expect(await dump(reader)).toEqual(before);
  expect(uploads).toEqual([]);
  await newer.close();

  // A draft of an unknown schema version in this client's database.
  const later = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const probeLater = await probe(later);
  await seed(probeLater, { version: 2, stores: ['claims', 'heads'], records: { heads: [[key, future]] }, local: {} });
  const stored = await dump(probeLater);
  const editor = await later.newPage();
  const sent = watchUploads(editor);
  await editor.goto('/?item=' + encodeURIComponent(itemId));
  await expect(editor.getByRole('alert')).toHaveText(update);
  await expect(editor.getByRole('button', { name: 'Save draft on this device' })).toHaveCount(0);
  expect(await dump(probeLater)).toEqual(stored);
  expect(sent).toEqual([]);
  await later.close();
});

test('H5-02 Q8: after browser data is cleared, the device says so without naming anything lost, and lists what the server holds', async ({ browser, playwright }) => {
  const itemId = await line(playwright);
  const second = await line(playwright);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/?item=' + encodeURIComponent(itemId));
  // A first visit has nothing saved either, so the notice appears; it never names anything specific.
  const notice = page.getByRole('status', { name: 'Device storage' });
  await expect(notice).toHaveText('This device has no saved work for this account. If browser data was cleared, drafts never synced and recordings never sent from this device are gone. Find drafts lists the drafts synced to the server.');
  // A recording that reached the server; on a second line, a synced draft and then a newer draft on this device only.
  await saveUnits(page, '9');
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(status(page)).toHaveText('Record Count queued on this device.');
  await page.getByRole('listitem').filter({ hasText: /^9 · queued/ }).getByRole('button', { name: 'Send recording' }).click();
  await expect(status(page)).toHaveText('Server confirmed Record Count.');
  await page.goto('/?item=' + encodeURIComponent(second));
  // A device with work saved for this account does not show the notice.
  await expect(page.getByLabel('Loose units', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Device storage' })).toHaveCount(0);
  await saveUnits(page, '12');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const [{ source }] = (await db.query(`SELECT source FROM private_checkpoint WHERE user_id='h5-counter' AND item_id=$1`, [second])).rows;
  await saveUnits(page, '77');
  await context.close();

  // Browser data cleared: a new profile, signed in again.
  const cleared = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const fresh = await cleared.newPage();
  const uploads = watchUploads(fresh);
  // The recording that reached the server is in the count.
  await fresh.goto('/?item=' + encodeURIComponent(itemId));
  await expect(fresh.getByRole('status', { name: 'Device storage' })).toBeVisible();
  await expect(fresh.getByLabel('Official quantity', { exact: true })).toHaveText('9');
  await expect(fresh.getByRole('listitem').filter({ hasText: / · (queued|unknown|recorded)/ })).toHaveCount(0);
  // The synced draft is offered; the draft that was only on the device is neither shown nor named.
  await fresh.goto('/?item=' + encodeURIComponent(second));
  await expect(fresh.getByRole('status', { name: 'Device storage' })).toBeVisible();
  await expect(fresh.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await fresh.getByRole('button', { name: 'Find drafts' }).click();
  const drafts = fresh.getByRole('list', { name: 'Drafts' });
  await expect(drafts.getByRole('button', { name: new RegExp(`^Open synced draft ${source.slice(0, 8)} · save [0-9]+$`) })).toBeVisible();
  await expect(drafts.getByRole('button', { name: /^Open local draft/ })).toHaveCount(0);
  // The device-only draft would show as "77 units" or as an input value; the random count ID may contain "77" itself.
  await expect(fresh.locator('body')).not.toContainText('77 units');
  for (const field of ['Loose units', 'Cartons']) await expect(fresh.getByLabel(field, { exact: true })).not.toHaveValue('77');
  await drafts.getByRole('button', { name: /^Open synced draft/ }).click();
  await expect(fresh.getByLabel('Loose units', { exact: true })).toHaveValue('12');
  expect(uploads).toEqual([]);
  await cleared.close();
});
