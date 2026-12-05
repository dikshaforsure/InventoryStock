import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-02 slice 5 (Microsoft Edge): offline sign-out (approved Q6), review notes R-1 and R-4, and the deliberate
// discard of work on a line the account can no longer open (approved Q7, with N-8).
// Offline is Playwright's network emulation after the offline shell is installed, so pages still open.
// A tab that wakes later is frozen and resumed through the browser's own page lifecycle (CDP).
const origin = 'http://127.0.0.1:4173';
const scope = JSON.stringify(['north', 'h5-counter']);
const heldText = 'Locked on this device. The server has not been told yet.';
const unconfirmedText = 'The server has not confirmed the sign-out yet.';
const otherAccountText = 'A sign-out made by another account on this device is sent when that account signs in here again.';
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
async function lines(playwright, items) {
  const coordinator = await playwright.request.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5coordinator') });
  const countId = randomUUID();
  const run = async (url, details) => {
    const { grant } = await (await coordinator.get(`/api/counts/${countId}/grant`)).json();
    expect((await coordinator.post(url, { data: { ...details, grant, operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
  };
  await run('/api/counts', { countId, name: 'H5-02 S5 ' + countId.slice(0, 8), items });
  const itemIds = items.map(item => countId + '/' + item);
  await run(`/api/counts/${countId}/assignments`, { assignments: itemIds.map(itemId => ({ itemId, userId: 'h5-counter' })) });
  return { countId, itemIds };
}
const heading = page => page.getByRole('heading', { name: /H5-02 S5/ });
const workerReady = page => page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
const signOutEntries = page => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('spectov-h5-sign-out:'))
  .map(key => JSON.parse(localStorage.getItem(key))));
const sessionOf = async page => (await (await page.request.get('/api/session/grant')).json()).grant;
const sessionEnd = async key => (await db.query('SELECT end_reason FROM auth_session WHERE session_key=$1', [key])).rows[0]?.end_reason;
const signOuts = async () => Number((await db.query(`SELECT count(*) FROM session_command
  WHERE tenant_id='north' AND actor='h5-counter' AND kind='sign-out'`)).rows[0].count);
function watchSignOuts(page) {
  const sent = [];
  page.on('request', request => { if (new URL(request.url()).pathname === '/api/session/sign-out') sent.push(request.postDataJSON().operationId); });
  return sent;
}

test('H5-02 Q6: an offline sign-out locks every tab at once, a tab that wakes later locks, and the server is told once on reconnect', async ({ browser, playwright }) => {
  const { countId } = await lines(playwright, ['north-bibs']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(page)).toBeVisible();
  await workerReady(page);
  const other = await context.newPage();
  await other.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(other)).toBeVisible();
  const sleeper = await context.newPage();
  await sleeper.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(sleeper)).toBeVisible();
  const { session, issued } = await sessionOf(page);
  const before = await signOuts();
  const sent = watchSignOuts(page);

  // The third tab is frozen by the browser, as a background tab is.
  const lifecycle = await context.newCDPSession(sleeper);
  await lifecycle.send('Page.setWebLifecycleState', { state: 'frozen' });
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: heldText })).toBeVisible();
  // Every awake tab of the account locks at once, although nothing reached the server.
  await expect(other).toHaveURL(/\?signed-out$/);
  await expect(heading(other)).toHaveCount(0);
  await expect(other.getByRole('status').filter({ hasText: heldText })).toBeVisible();
  // Held on the device without a grant, naming only its own sign-in.
  expect(await signOutEntries(page)).toEqual([{ scope, held: issued }]);
  expect(await sessionEnd(session)).toBeNull();
  expect(sent).toEqual([]);

  // The frozen tab wakes later and locks too, still offline.
  await lifecycle.send('Page.setWebLifecycleState', { state: 'active' });
  await expect(sleeper).toHaveURL(/\?signed-out$/);
  await expect(heading(sleeper)).toHaveCount(0);
  // A page of the account opened while it is held, still offline, shows nothing of it.
  const reopened = await context.newPage();
  await reopened.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(reopened.getByText('My Counts needs a connection.')).toBeVisible();
  await expect(heading(reopened)).toHaveCount(0);
  expect(await sessionEnd(session)).toBeNull();
  expect(await signOuts()).toBe(before);

  // Connected again, with the same sign-in still presented: the server is told, once, and ends that session.
  await context.setOffline(false);
  await expect.poll(() => sessionEnd(session)).toBe('sign-out');
  await expect.poll(() => signOutEntries(page)).toEqual([]);
  await expect(page.getByRole('status').filter({ hasText: heldText })).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: unconfirmedText })).toHaveCount(0);
  await expect.poll(() => signOuts()).toBe(before + 1);
  // Unlocking needs a fresh sign-in: the ended session reaches nothing.
  expect((await page.request.get('/api/counts')).status()).toBe(401);
  await context.close();
});

test('H5-02 Q6: a held sign-out is never sent under a later sign-in, which unlocks instead', async ({ browser, playwright }) => {
  const { countId } = await lines(playwright, ['north-bibs']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(page)).toBeVisible();
  await workerReady(page);
  const first = await sessionOf(page);
  const before = await signOuts();
  const sent = watchSignOuts(page);
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('status').filter({ hasText: heldText })).toBeVisible();

  // The account signs in again before the device reconnects.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  const asked = page.waitForResponse(response => new URL(response.url()).pathname === '/api/session/grant');
  await context.setOffline(false);
  // The signed-out page asks who is signed in now; a later sign-in is not the held one, so nothing is sent.
  expect((await asked).status()).toBe(200);
  await expect(page.getByRole('status').filter({ hasText: heldText })).toBeVisible();
  expect(sent).toEqual([]);
  expect(await signOutEntries(page)).toEqual([{ scope, held: first.issued }]);

  // Opening the app under the later sign-in unlocks it; the held sign-out is dropped, never sent.
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(page)).toBeVisible();
  await expect(page).not.toHaveURL(/signed-out/);
  expect(await signOutEntries(page)).toEqual([]);
  const later = await sessionOf(page);
  expect(later.session).not.toBe(first.session);
  expect(await sessionEnd(later.session)).toBeNull();
  expect(sent).toEqual([]);
  expect(await signOuts()).toBe(before);
  // The later session stays usable, and its own sign-out ends it as usual.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'You are signed out' })).toBeVisible();
  await expect.poll(() => sessionEnd(later.session)).toBe('sign-out');
  expect(await signOuts()).toBe(before + 1);
  await context.close();
});

test('H5-02 R-1: an earlier session\'s pending sign-out never ends the tabs of a later session, even when it cannot be checked', async ({ browser, playwright }) => {
  const { countId } = await lines(playwright, ['north-bibs']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(page)).toBeVisible();
  const first = await sessionOf(page);
  // The account signs in again, and a tab of the later session is open.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
  const live = await context.newPage();
  await live.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(heading(live)).toBeVisible();
  const later = await sessionOf(live);
  // The earlier session's sign-out is still pending on the device, as left by a tab that closed before it
  // was confirmed. A new tab opens while neither the session check nor the sign-out reaches the server.
  await live.evaluate(([key, value]) => localStorage.setItem(key, value),
    ['spectov-h5-sign-out:' + scope, JSON.stringify({ scope, grant: first, operationId: first.signature + '.' + randomUUID() })]);
  const opened = await context.newPage();
  await opened.route('**/api/session/grant', route => route.abort());
  await opened.route('**/api/session/sign-out', route => route.abort());
  await opened.goto('/#/counts/' + encodeURIComponent(countId));
  await expect(opened).toHaveURL(/\?signed-out$/);
  await expect(opened.getByRole('status').filter({ hasText: unconfirmedText })).toBeVisible();
  // The later session's tab is not ended, and the later session is not ended.
  await live.waitForTimeout(1500);
  await expect(live).not.toHaveURL(/signed-out/);
  await expect(heading(live)).toBeVisible();
  expect(await sessionEnd(later.session)).toBeNull();
  expect((await live.request.get('/api/counts')).status()).toBe(200);

  // Connected again, the pending sign-out ends only the earlier session.
  await opened.unroute('**/api/session/grant');
  await opened.unroute('**/api/session/sign-out');
  await opened.reload();
  await expect.poll(() => sessionEnd(first.session)).toBe('sign-out');
  await expect.poll(() => signOutEntries(opened)).toEqual([]);
  expect(await sessionEnd(later.session)).toBeNull();
  await expect(live).not.toHaveURL(/signed-out/);
  await context.close();
});

test('H5-02 R-4: the signed-out page says that another account\'s pending sign-out waits for that account', async ({ browser, playwright }) => {
  await lines(playwright, ['north-bibs']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/#/counts');
  const first = await sessionOf(page);
  await context.route('**/api/session/sign-out', route => route.abort());
  await page.getByRole('button', { name: 'Sign out' }).click();
  const unconfirmed = page.getByRole('status').filter({ hasText: unconfirmedText });
  await expect(unconfirmed).toBeVisible();
  await context.unroute('**/api/session/sign-out');
  // Another account signs in on the same browser; its session refuses the sign-out, which stays pending.
  await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5other'));
  const refused = page.waitForResponse(response => response.url().endsWith('/api/session/sign-out'));
  await page.reload();
  expect((await refused).status()).toBe(401);
  await expect(unconfirmed).toContainText(otherAccountText);
  expect(await signOutEntries(page)).toHaveLength(1);
  expect(await sessionEnd(first.session)).toBeNull();
  await context.close();
});

// ---- Q7 and N-8: deliberate discard of a line the account can no longer open -----------------------------
const stored = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('spectov-checkpoints');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const database = request.result;
    const transaction = database.transaction(['heads', 'claims'], 'readonly');
    const reads = ['heads', 'claims'].map(name => transaction.objectStore(name).getAllKeys());
    transaction.oncomplete = () => { database.close(); resolve(reads.flatMap(read => read.result.map(key => JSON.stringify(key)))); };
    transaction.onerror = () => reject(transaction.error);
  };
}));
const serverState = async itemId => (await db.query(`SELECT
  (SELECT count(*) FROM private_checkpoint WHERE item_id=$1) AS checkpoints,
  (SELECT count(*) FROM record_event WHERE item_id=$1) AS events,
  (SELECT count(*) FROM command_outcome WHERE item_id=$1) AS receipts`, [itemId])).rows[0];
function watchUploads(page) {
  const uploads = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== 'GET' && path !== '/api/recovery-validation') uploads.push(request.method() + ' ' + path);
  });
  return uploads;
}
async function saveUnits(page, loose) {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}
const summary = 'This device holds 1 draft and 1 command the server has not confirmed, of which 1 has an unknown outcome: it was sent and may already have been carried out.';
const discardButton = "Discard this line's work on this device";

test('H5-02 Q7, N-8: work on a line the account can no longer open is discarded only with identity proof, and the server keeps its records', async ({ browser, playwright }) => {
  const { itemIds: [bibs, cones] } = await lines(playwright, ['north-bibs', 'north-cones']);
  const context = await browser.newContext({ baseURL: origin, extraHTTPHeaders: await signInHeaders(playwright, 'h5counter') });
  const page = await context.newPage();
  await page.goto('/?item=' + encodeURIComponent(cones));
  await saveUnits(page, '3');
  await page.goto('/?item=' + encodeURIComponent(bibs));
  await saveUnits(page, '5');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Recording status' })).toHaveText('Record Count queued on this device.');
  // The server commits the recording but its reply is lost: its outcome is unknown on the device.
  await page.route('**/api/recordings', async route => { await route.fetch(); await route.abort(); }, { times: 1 });
  await page.getByRole('listitem').filter({ hasText: /^5/ }).getByRole('button', { name: 'Send recording' }).click();
  await expect(page.getByRole('status', { name: 'Recording status' })).toHaveText('Could not confirm the operation. Check its outcome before retrying.');

  // N-8: the owner's own discard confirmation names the unknown-outcome command, without its contents.
  await page.getByRole('button', { name: 'Discard work saved on this device' }).click();
  const own = page.getByRole('alertdialog', { name: 'Discard work saved on this device?' });
  await expect(own.getByLabel('Discard summary')).toHaveText(summary);
  await own.getByRole('button', { name: 'Keep my work' }).click();

  const server = await serverState(bibs);
  expect(server).toEqual({ checkpoints: '1', events: '1', receipts: '1' });
  const kept = await stored(page);
  const ofBibs = kept.filter(key => key.includes(bibs));
  const ofCones = kept.filter(key => key.includes(cones));
  expect(ofBibs.length).toBeGreaterThan(0);
  expect(ofCones.length).toBeGreaterThan(0);

  await db.query(`UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-counter'`, [bibs]);
  try {
    const uploads = watchUploads(page);
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
    const panel = page.getByRole('region', { name: 'Work saved on this device' });
    await expect(panel).toContainText(summary);
    await expect(panel).not.toContainText('5');
    // The one control is the deliberate discard; nothing can be sent.
    await expect(page.getByRole('button')).toHaveText([discardButton]);

    // Identity proof: once this session has ended, the discard is refused and the work stays.
    await page.getByRole('button', { name: discardButton }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Discard work saved on this device?' });
    await expect(dialog).toContainText(summary);
    await expect(dialog).toContainText('cannot be undone');
    const { grant } = await (await page.request.get('/api/session/grant')).json();
    expect((await page.request.post('/api/session/sign-out', { data: { grant, operationId: grant.signature + '.' + randomUUID() } })).status()).toBe(200);
    await dialog.getByRole('button', { name: 'Discard permanently' }).click();
    await expect(page.getByRole('status', { name: 'Discard status' })).toHaveText('Could not discard. Your work is still saved on this device.');
    expect(await stored(page)).toEqual(kept);

    // A fresh sign-in of the same account, without access to the line: "Keep my work" keeps it, then it is discarded.
    await context.setExtraHTTPHeaders(await signInHeaders(playwright, 'h5counter'));
    await page.reload();
    await page.getByRole('button', { name: discardButton }).click();
    await dialog.getByRole('button', { name: 'Keep my work' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await stored(page)).toEqual(kept);
    await page.getByRole('button', { name: discardButton }).click();
    await dialog.getByRole('button', { name: 'Discard permanently' }).click();
    await expect(page.getByRole('status', { name: 'Discard status' })).toHaveText('Discarded. None of your work for this line is left on this device.');
    await expect(panel).toHaveCount(0);
    const left = await stored(page);
    expect(left.filter(key => key.includes(bibs))).toEqual([]);
    expect(left.filter(key => key.includes(cones))).toEqual(ofCones);
    // The server's records are untouched, and nothing was sent.
    expect(await serverState(bibs)).toEqual(server);
    expect(uploads).toEqual([]);
    // Reopened, nothing is offered for the line any more.
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
    await expect(page.getByRole('button')).toHaveCount(0);
  } finally {
    await db.query(`UPDATE count_assignment SET assignment_active=true WHERE tenant_id='north' AND item_id=$1 AND user_id='h5-counter'`, [bibs]);
  }
  // Access back: the line opens with no local work, and the other line's draft is still there.
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('');
  await page.goto('/?item=' + encodeURIComponent(cones));
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('3');
  await context.close();
});
