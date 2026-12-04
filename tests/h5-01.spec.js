import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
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
