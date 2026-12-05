import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-01 browser suite (Microsoft Edge). FR-05, FR-09 · AC-05, AC-09.
const origin = 'http://127.0.0.1:4173';
let db;
// The H5 Coordinators are fixture roles the H5 specs create, so the seeded role set H4 asserts stays unchanged.
test.beforeAll(async () => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h5-coordinator') ON CONFLICT DO NOTHING`);
});
test.afterAll(async () => { await db.end(); });

// A fresh fixture sign-in for an H5 actor, as browser headers.
async function signedIn(browser, playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return browser.newContext({ baseURL: origin, extraHTTPHeaders: await response.json() });
}
async function command(context, url, countId, details) {
  const { grant } = await (await context.request.get(`/api/counts/${countId}/grant`)).json();
  const response = await context.request.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } });
  expect(response.status()).toBe(200);
}

test('H5-01 decision 2: a Coordinator delegates and withdraws a Reviewer on the count, and sees its history', async ({ browser, playwright }) => {
  const coordinator = await signedIn(browser, playwright, 'h5coordinator');
  const countId = randomUUID();
  await command(coordinator, '/api/counts', countId, { countId, name: 'H5 delegation ' + countId.slice(0, 8), items: ['north-bibs'] });
  const page = await coordinator.newPage();
  await page.goto('/#/setup/' + countId);
  const current = page.getByRole('table', { name: 'Current delegations' });
  const history = page.getByRole('table', { name: 'Delegation history' });
  const status = page.getByRole('status', { name: 'Setup status' });
  await expect(page.getByRole('heading', { name: 'Delegations' })).toBeVisible();
  await expect(current).toContainText('Nobody is delegated.');

  await page.getByLabel('Role').selectOption('reviewer');
  await page.getByLabel('Person').fill('h5-reviewer');
  await page.getByRole('button', { name: 'Delegate', exact: true }).click();
  await expect(status).toHaveText('Delegate reviewer h5-reviewer: done.');
  await expect(current.getByRole('row', { name: /Reviewer h5-reviewer Delegated/ })).toBeVisible();
  await expect(history.getByRole('row')).toHaveCount(2);
  await expect(history.getByRole('row').nth(1)).toContainText(/ReviewerH5-reviewerDelegatedh5-coordinatorcommand/i);

  await page.getByRole('button', { name: 'Withdraw reviewer h5-reviewer' }).click();
  await expect(status).toHaveText('Withdraw reviewer h5-reviewer: done.');
  await expect(current.getByRole('row', { name: /Reviewer h5-reviewer Withdrawn/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Withdraw reviewer h5-reviewer' })).toHaveCount(0);
  await expect(history.getByRole('row')).toHaveCount(3);
  await expect(page.getByRole('region', { name: 'Unconfirmed command' })).toHaveCount(0);

  // Someone who is not a Coordinator sees no delegation controls on the same address.
  const reviewer = await signedIn(browser, playwright, 'h5reviewer');
  const other = await reviewer.newPage();
  await other.goto('/#/setup/' + countId);
  await expect(other.getByRole('alert')).toHaveText('This count is unavailable to you.');
  await expect(other.getByRole('heading', { name: 'Delegations' })).toHaveCount(0);
  await coordinator.close();
  await reviewer.close();
});

// ---- Slice 5: sign-out, account switch, revocation and deliberate discard (D-05, I-H5-2, I-H5-3) --------
const locked = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';
async function signInHeaders(playwright, actor) {
  const control = await playwright.request.newContext({ baseURL: origin });
  const response = await control.post('/__fixture/sign-in', { headers: fixtureControlHeaders(), data: { actor } });
  expect(response.status()).toBe(200);
  return response.json();
}
// A count whose lines are assigned to the given users, made through the Coordinator commands.
async function lines(playwright, items, users) {
  const coordinator = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5coordinator') });
  const countId = randomUUID();
  const run = async (url, details) => {
    const { grant } = await (await coordinator.get(`/api/counts/${countId}/grant`)).json();
    expect((await coordinator.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  };
  await run('/api/counts', { countId, name: 'H5 S5 ' + countId.slice(0, 8), items });
  const itemIds = items.map(item => countId + '/' + item);
  await run(`/api/counts/${countId}/assignments`, { assignments: itemIds.flatMap(itemId => users.map(userId => ({ itemId, userId }))) });
  return { countId, itemIds, coordinator };
}
async function saveDraft(page, itemId, loose) {
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}
// Keys of every local record (drafts, queued commands and cached state) and, if asked, of the claims too, as text.
const localKeys = (page, stores = ['heads', 'claims']) => page.evaluate(stores => new Promise((resolve, reject) => {
  const request = indexedDB.open('spectov-checkpoints');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    const names = stores.filter(name => database.objectStoreNames.contains(name));
    if (!names.length) { database.close(); resolve([]); return; }
    const transaction = database.transaction(names, 'readonly');
    const keys = names.map(name => transaction.objectStore(name).getAllKeys());
    transaction.oncomplete = () => { database.close(); resolve(keys.flatMap(found => found.result.map(key => JSON.stringify(key)))); };
  };
}), stores);
const endedSessions = async (userId, reason) => Number((await db.query(`SELECT count(*) FROM auth_session
  WHERE tenant_id='north' AND user_id=$1 AND end_reason=$2`, [userId, reason])).rows[0].count);

test('H5-01 D-05 a, I-H5-2: sign-out ends every tab of the account, leaves nothing on Back, and keeps work for the same account', async ({ browser, playwright }) => {
  const { itemIds: [itemId], countId } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  // The count sheet first, so Back after sign-out reaches a page of the ended session.
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(page.getByRole('heading', { name: /H5 S5/ })).toBeVisible();
  await saveDraft(page, itemId, '7');
  const sheet = await context.newPage();
  await sheet.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(sheet.getByRole('heading', { name: /H5 S5/ })).toBeVisible();
  const before = await endedSessions('h5-counter', 'sign-out');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  expect(new URL(page.url()).search).toBe('?signed-out');
  // The other tab of the same account ends too.
  await expect(sheet).toHaveURL(/\?signed-out$/);
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before + 1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('spectov-h5-sign-out:')))).toEqual([]);
  // Back reaches no data of the session: the editor entry was replaced, and the count sheet before it is refused.
  await page.goBack();
  await expect(page).toHaveURL(/#\/counts\//);
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(page.getByRole('heading', { name: /H5 S5/ })).toHaveCount(0);
  await expect(page.getByText('Training bibs')).toHaveCount(0);
  // The saved draft stays on the device, locked, and returns when the same account signs in again.
  expect((await localKeys(page)).some(key => key.includes(itemId))).toBe(true);
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('7');
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await context.close();
});

test('H5-01 I-H5-3, decision 5: after an account switch a page of the previous account reaches nothing, and the new account sees none of its work', async ({ browser, playwright }) => {
  const { itemIds: [itemId] } = await lines(playwright, ['north-bibs'], ['h5-counter', 'h5-other']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const stale = await context.newPage();
  await saveDraft(stale, itemId, '6');
  // The same browser now presents another account, as a new sign-in would.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5other'));
  await stale.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(stale.getByRole('alert')).toHaveText(locked);
  await expect(stale.getByText('Training bibs')).toHaveCount(0);
  // Nothing of the old account's draft reached the new account on the server.
  const synced = await (await context.request.get('/api/checkpoints')).json();
  expect(synced.filter(head => head.itemId === itemId)).toEqual([]);
  // A page of the new account shows none of the old account's work, though it is kept on the device.
  const fresh = await context.newPage();
  await fresh.goto('/?item=' + encodeURIComponent(itemId));
  await expect(fresh.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await fresh.getByRole('button', { name: 'Find drafts' }).click();
  await expect(fresh.getByRole('list', { name: 'Drafts' })).toHaveText('No drafts available.');
  const keys = await localKeys(fresh);
  expect(keys.filter(key => key.includes(itemId) && key.includes('h5-counter')).length).toBeGreaterThan(0);
  // Every key of the line is filed under one account scope; nothing is filed without one.
  expect(keys.filter(key => key.includes(itemId)).every(key => key.includes('h5-counter') || key.includes('h5-other'))).toBe(true);
  await context.close();
});

test('H5-01 A10, I-H5-2: a session revoked while open locks at its next server contact and keeps saved work', async ({ browser, playwright }) => {
  const { itemIds: [itemId], coordinator } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, itemId, '5');
  const { grant } = await (await coordinator.get('/api/session/grant')).json();
  expect((await coordinator.post('/api/sessions/revoke', { data: { userId: 'h5-counter', grant,
    operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveCount(0);
  expect((await localKeys(page)).some(key => key.includes(itemId))).toBe(true);
  // A later sign-in is a new session under current authorization; the work returns.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('5');
  await context.close();
});

test('H5-01 D-05 b: the owner deliberately discards one line\'s local work after confirming it is the only copy', async ({ browser, playwright }) => {
  const { itemIds: [bibs, cones] } = await lines(playwright, ['north-bibs', 'north-cones'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, cones, '3');
  await saveDraft(page, bibs, '4');
  // Another tab of the same line is read-only and cannot discard.
  const reader = await context.newPage();
  await reader.goto('/?item=' + encodeURIComponent(bibs));
  await expect(reader.getByText('This draft is read-only in this tab.')).toBeVisible();
  await expect(reader.getByRole('button', { name: 'Discard work saved on this device' })).toHaveCount(0);
  await reader.close();

  await page.getByRole('button', { name: 'Discard work saved on this device' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Discard work saved on this device?' });
  await expect(dialog).toContainText('only copy');
  await expect(dialog).toContainText('cannot be undone');
  await dialog.getByRole('button', { name: 'Keep my work' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('4');
  expect((await localKeys(page)).some(key => key.includes(bibs))).toBe(true);

  await page.getByRole('button', { name: 'Discard work saved on this device' }).click();
  await dialog.getByRole('button', { name: 'Discard permanently' }).click();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('');
  // No stored work of the line remains; the reopened editor holds only a fresh claim on the empty line.
  const keys = await localKeys(page, ['heads']);
  expect(keys.filter(key => key.includes(bibs))).toEqual([]);
  // Only that line: the other line's draft is untouched.
  expect(keys.some(key => key.includes(cones))).toBe(true);
  await page.goto('/?item=' + encodeURIComponent(cones));
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('3');
  await context.close();
});

// ---- Slice 6: the H5 browser suite (B1 to B10) and the retried sign-out ---------------------------------
// B2 is the A10 test above, B5 the account-switch test, B7 the sign-out test. B4 covers a withdrawn
// assignment; a withdrawn delegation is H3-02 "a Reviewer whose delegation is revoked". The old service
// worker version (B8) is H2-A "a failed or mismatched update".
const loose = page => page.getByLabel('Loose units', { exact: true });
const recordingStatus = page => page.getByRole('status', { name: 'Recording status' });
const events = async (tenantId, itemId) => Number((await db.query(`SELECT count(*) FROM record_event
  WHERE tenant_id=$1 AND actor='h5-counter' AND item_id=$2`, [tenantId, itemId])).rows[0].count);
const checkpointKept = async ({ source, generation }) => (await db.query(
  'SELECT 1 FROM private_checkpoint WHERE source=$1 AND generation=$2', [source, generation])).rowCount === 1;
async function syncDraft(page, context, itemId) {
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const [head] = (await (await context.request.get('/api/checkpoints')).json()).filter(head => head.itemId === itemId);
  expect(head).toBeTruthy();
  return head;
}
const workerReady = page => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
const signOutKeys = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('spectov-h5-sign-out:')));

test('H5-01 B1: a lease that expires while editing locks the editor, and an offline reopen restores nothing until a fresh sign-in', async ({ browser, playwright }) => {
  const { itemIds: [itemId] } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  const itemRoute = url => url.pathname === '/api/item';
  // The server grants a short lease; nothing on the device can extend it.
  await page.route(itemRoute, async route => {
    const response = await route.fetch();
    if (!response.ok()) { await route.fulfill({ response }); return; }
    const item = await response.json();
    item.lease.expires = item.lease.serverNow + 8000;
    await route.fulfill({ response, json: item });
  });
  await saveDraft(page, itemId, '8');
  await workerReady(page);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText(locked, { timeout: 15000 });
  await expect(loose(page)).toHaveCount(0);
  await page.unroute(itemRoute);
  // Reopened offline, the shell loads and the work stays locked on the device.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(loose(page)).toHaveCount(0);
  expect((await localKeys(page)).some(key => key.includes(itemId))).toBe(true);
  await context.setOffline(false);
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(loose(page)).toHaveValue('8');
  await context.close();
});

test('H5-01 B3, B9: a session revoked while offline stays unaware until reconnect, then locks, uploads nothing and keeps pending work', async ({ browser, playwright }) => {
  const { itemIds: [itemId], coordinator } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, itemId, '9');
  const head = await syncDraft(page, context, itemId);
  await workerReady(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(recordingStatus(page)).toHaveText('Record Count queued on this device.');
  const { grant } = await (await coordinator.get('/api/session/grant')).json();
  expect((await coordinator.post('/api/sessions/revoke', { data: { userId: 'h5-counter', grant,
    operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  // Offline, the device cannot know yet.
  await expect(loose(page)).toHaveValue('9');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await context.setOffline(false);
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(page.getByRole('alert')).toHaveText(locked);
  await expect(loose(page)).toHaveCount(0);
  expect(await events('north', itemId)).toBe(0);
  // B9: the revoked session cannot restore the synced checkpoint; the server keeps it.
  expect((await context.request.get(`/api/checkpoints/${head.source}/${head.generation}`)).status()).toBe(401);
  expect(await checkpointKept(head)).toBe(true);
  // Reopening with the revoked session opens nothing (the refused load, as in H2-E without reauthentication).
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
  await expect(loose(page)).toHaveCount(0);
  expect((await localKeys(page)).some(key => key.includes(itemId))).toBe(true);
  // A fresh sign-in restores the draft and the queued recording, which is not sent on its own.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(loose(page)).toHaveValue('9');
  await expect(page.getByText(/^9 · /)).toHaveCount(1);
  expect(await events('north', itemId)).toBe(0);
  await context.close();
});

test('H5-01 B4, B9: a withdrawn assignment makes the line unavailable, keeps the draft locked and delivers no pending recording', async ({ browser, playwright }) => {
  const { itemIds: [itemId] } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, itemId, '11');
  const head = await syncDraft(page, context, itemId);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(recordingStatus(page)).toHaveText('Record Count queued on this device.');
  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND user_id='h5-counter' AND item_id=$1`, [itemId]);
  try {
    await page.getByRole('button', { name: 'Send recording' }).click();
    await expect(page.getByRole('alert')).toHaveText(locked);
    await expect(loose(page)).toHaveCount(0);
    expect(await events('north', itemId)).toBe(0);
    // B9: the current session cannot restore the line's checkpoint any more; the server keeps it.
    const list = await (await context.request.get('/api/checkpoints')).json();
    expect(list.filter(found => found.itemId === itemId)).toEqual([]);
    expect([403, 404]).toContain((await context.request.get(`/api/checkpoints/${head.source}/${head.generation}`)).status());
    expect(await checkpointKept(head)).toBe(true);
    // Reopened, the line is unavailable and shows none of the draft, which stays on the device.
    await page.goto('/?item=' + encodeURIComponent(itemId));
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(loose(page)).toHaveCount(0);
    expect((await localKeys(page)).some(key => key.includes(itemId))).toBe(true);
    expect(await events('north', itemId)).toBe(0);
  } finally {
    await db.query(`UPDATE count_assignment SET assignment_active=true WHERE tenant_id='north' AND user_id='h5-counter' AND item_id=$1`, [itemId]);
  }
  await context.close();
});

test('H5-01 B6, B8: after a tenant switch an old tab of the previous tenant cannot record or publish, and the new tenant sees none of its work', async ({ browser, playwright }) => {
  const { itemIds: [itemId] } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const stale = await context.newPage();
  await saveDraft(stale, itemId, '12');
  await stale.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(recordingStatus(stale)).toHaveText('Record Count queued on this device.');
  // The same user ID now signs in to the south tenant in this browser.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5south'));
  await stale.getByRole('button', { name: 'Send recording' }).click();
  await expect(stale.getByRole('alert')).toHaveText(locked);
  await expect(loose(stale)).toHaveCount(0);
  expect(await events('north', itemId)).toBe(0);
  expect(await events('south', itemId)).toBe(0);
  const south = await (await context.request.get('/api/checkpoints')).json();
  expect(south.filter(head => head.itemId === itemId)).toEqual([]);
  // A south page cannot open the north line and shows none of its draft.
  const fresh = await context.newPage();
  await fresh.goto('/?item=' + encodeURIComponent(itemId));
  await expect(fresh.getByRole('alert')).toBeVisible();
  await expect(loose(fresh)).toHaveCount(0);
  await expect(fresh.getByText('Training bibs')).toHaveCount(0);
  // The north work stays on the device under the north scope only.
  const keys = (await localKeys(fresh)).filter(key => key.includes(itemId));
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.some(key => key.includes('south'))).toBe(false);
  await context.close();
});

test('H5-01 B10: after the whole workflow and sign-out, Cache Storage holds only the static shell', async ({ browser, playwright }) => {
  const worker = await readFile(new URL('../dist/client/shell-worker.js', import.meta.url), 'utf8');
  const shell = new Set(JSON.parse(worker.split('\n')[1].slice('const manifest = '.length, -1)).map(([path]) => path));
  const { itemIds: [itemId], countId } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, itemId, '13');
  await workerReady(page);
  await syncDraft(page, context, itemId);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await page.getByRole('button', { name: 'Send recording' }).click();
  await expect(recordingStatus(page)).toHaveText('Server confirmed Record Count.');
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(page.getByRole('heading', { name: /H5 S5/ })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  const stored = await page.evaluate(async () => Promise.all((await caches.keys()).map(async name => ({
    name, paths: (await (await caches.open(name)).keys()).map(request => {
      const url = new URL(request.url);
      return url.origin === location.origin ? url.pathname + url.search : request.url;
    }),
  }))));
  expect(stored.map(cache => cache.name)).toEqual([expect.stringMatching(/^spectov-shell-[a-f0-9]{64}$/)]);
  expect(stored[0].paths.filter(path => !shell.has(path))).toEqual([]);
  await context.close();
});

test('H5-01 D-05 a: an unconfirmed sign-out is sent again with the same command ID until the server confirms it, once', async ({ browser, playwright }) => {
  await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts');
  const before = await endedSessions('h5-counter', 'sign-out');
  const attempts = [];
  // The first attempt never reaches the server; the second reaches it but its reply is lost.
  await page.route('**/api/session/sign-out', async route => {
    attempts.push(route.request().postDataJSON().operationId);
    if (attempts.length === 1) { await route.abort(); return; }
    if (attempts.length === 2) { await route.fetch(); await route.abort(); return; }
    await route.continue();
  });
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  const unconfirmed = page.getByRole('status').filter({ hasText: 'The server has not confirmed the sign-out yet.' });
  await expect(unconfirmed).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(await signOutKeys(page)).toHaveLength(1);
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before + 1);
  // Opened again while connected, the page sends it once more and the reply settles it.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  await expect.poll(() => signOutKeys(page)).toEqual([]);
  await expect(unconfirmed).toHaveCount(0);
  expect(attempts).toHaveLength(3);
  expect(new Set(attempts).size).toBe(1);
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before + 1);
  await context.close();
});

// ---- Review of 5b2f4e4: B-1, S-1 and S-2 (sign-out that the server has not confirmed) -----------------
const pendingSession = page => page.evaluate(() => {
  const key = Object.keys(localStorage).find(name => name.startsWith('spectov-h5-sign-out:'));
  return key && JSON.parse(localStorage.getItem(key)).grant.session;
});
const sessionEnd = async key => (await db.query('SELECT end_reason FROM auth_session WHERE session_key=$1', [key])).rows[0]?.end_reason;
const unconfirmedText = 'The server has not confirmed the sign-out yet.';

test('H5-01 review B-1: a sign-out that cannot reach the server still locks and ends every tab of the account at once', async ({ browser, playwright }) => {
  const { itemIds: [itemId], countId } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await saveDraft(page, itemId, '6');
  const sheet = await context.newPage();
  await sheet.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(sheet.getByRole('heading', { name: /H5 S5/ })).toBeVisible();
  const before = await endedSessions('h5-counter', 'sign-out');
  // No attempt reaches the server, from any tab.
  let attempts = 0;
  await context.route('**/api/session/sign-out', route => { attempts++; return route.abort(); });

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  // The other tab of the account ends too, although the server never confirmed anything.
  await expect(sheet).toHaveURL(/\?signed-out$/);
  await expect(sheet.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: /H5 S5/ })).toHaveCount(0);
  await expect(sheet.getByRole('status').filter({ hasText: unconfirmedText })).toBeVisible();
  expect(attempts).toBeGreaterThanOrEqual(1);
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before);
  expect(await signOutKeys(page)).toHaveLength(1);
  // A page of the account opened while the sign-out is pending shows nothing of it.
  const reopened = await context.newPage();
  await reopened.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(reopened).toHaveURL(/\?signed-out$/);
  await expect(reopened.getByRole('heading', { name: /H5 S5/ })).toHaveCount(0);
  // Connected again, the sign-out settles once, and the draft stays on the device.
  await context.unroute('**/api/session/sign-out');
  await sheet.reload();
  await expect.poll(() => signOutKeys(sheet)).toEqual([]);
  await expect(sheet.getByRole('status').filter({ hasText: unconfirmedText })).toHaveCount(0);
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before + 1);
  expect((await localKeys(sheet)).some(key => key.includes(itemId))).toBe(true);
  await context.close();
});

test('H5-01 review S-1: after signing in again, a pending sign-out ends the earlier session and the new one continues', async ({ browser, playwright }) => {
  const { countId } = await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts');
  await context.route('**/api/session/sign-out', route => route.abort());
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('status').filter({ hasText: unconfirmedText })).toBeVisible();
  const first = await pendingSession(page);
  expect(first).toMatch(/^[0-9a-f]{64}$/);
  expect(await sessionEnd(first)).toBeNull();
  const before = await endedSessions('h5-counter', 'sign-out');

  // The same account signs in again, now connected.
  await context.unroute('**/api/session/sign-out');
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(page.getByRole('heading', { name: /H5 S5/ })).toBeVisible();
  await expect.poll(() => signOutKeys(page)).toEqual([]);
  // The earlier session ended; the new one did not.
  expect(await sessionEnd(first)).toBe('sign-out');
  expect(await endedSessions('h5-counter', 'sign-out')).toBe(before + 1);
  await expect(page).not.toHaveURL(/signed-out/);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect((await page.request.get('/api/counts')).status()).toBe(200);
  await context.close();
});

test('H5-01 review S-2: another account\'s refusal never settles a pending sign-out', async ({ browser, playwright }) => {
  await lines(playwright, ['north-bibs'], ['h5-counter']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts');
  await context.route('**/api/session/sign-out', route => route.abort());
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('status').filter({ hasText: unconfirmedText })).toBeVisible();
  const first = await pendingSession(page);
  await context.unroute('**/api/session/sign-out');

  // Another account signs in on the same browser. The signed-out page sends the pending sign-out, which
  // that account's session refuses; it stays pending and the first session is still not ended.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5other'));
  const refused = page.waitForResponse(response => response.url().endsWith('/api/session/sign-out'));
  await page.reload();
  expect((await refused).status()).toBe(401);
  await expect(page.getByRole('status').filter({ hasText: unconfirmedText })).toBeVisible();
  expect(await signOutKeys(page)).toHaveLength(1);
  expect(await sessionEnd(first)).toBeNull();
  await context.close();
});
