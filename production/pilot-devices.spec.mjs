// Owner decision 2026-12-05: Laptop A is an enrolled, qualified offline device; Tablet B is online-only.
// Two separate persistent browser profiles run Laptop A -> Tablet B -> Laptop A against the production
// server over HTTPS with real OIDC sign-in (synthetic provider).
// Run: DATABASE_URL=<migrated disposable database> npx playwright test -c production/playwright.config.mjs
import { chromium, expect, test } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { startStaging } from './harness.mjs';

const locked = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';
const notice = 'This device works online only. Protected work locks when the connection is lost; work saved on this device is kept.';
let staging;
let db;
test.beforeAll(async () => {
  staging = await startStaging();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  await staging?.stop();
  await db?.end();
});

async function device(name, options = {}) {
  const profile = mkdtempSync(join(tmpdir(), `spectov-${name}-`));
  const context = await chromium.launchPersistentContext(profile, {
    channel: process.env.H1_BROWSER_CHANNEL || 'msedge', ignoreHTTPSErrors: true, args: ['--ignore-certificate-errors'],
    baseURL: staging.origin, ...options,
  });
  return { context, page: context.pages()[0] ?? await context.newPage() };
}
async function signIn(page, subject) {
  staging.setSubject(subject);
  await page.goto('/login');
  await page.waitForURL(url => url.origin === staging.origin && url.pathname === '/');
}
const loose = page => page.getByLabel('Loose units', { exact: true });
async function openItem(page, itemId) {
  await page.goto('/?item=' + encodeURIComponent(itemId));
  await expect(loose(page)).toBeVisible();
}
async function saveLocally(page, value) {
  await loose(page).fill(value);
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}
async function sync(page) {
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
}
const effects = async () => (await db.query(`SELECT (SELECT count(*)::int FROM record_event) AS events,
  (SELECT count(*)::int FROM private_checkpoint) AS checkpoints`)).rows[0];
const localHeads = page => page.evaluate(() => new Promise((resolve, reject) => {
  const open = indexedDB.open('spectov-checkpoints');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const read = open.result.transaction('heads').objectStore('heads').getAll();
    read.onsuccess = () => { resolve(read.result.map(head => head.loose ?? head.state?.loose ?? head)); open.result.close(); };
    read.onerror = () => reject(read.error);
  };
}));

test('Laptop A (qualified) -> Tablet B (online-only) -> Laptop A with explicit sync and preserved conflicts', async () => {
  const run = randomBytes(3).toString('hex');
  const [coordinator, counter, resolver] = ['coord', 'counter', 'resolver'].map(role => `${role}-${run}`);
  const catalog = join(staging.dir, `catalog-${run}.json`);
  writeFileSync(catalog, JSON.stringify([{ id: `bins-${run}`, name: 'Bins', shelf: 'Store A', packSize: 6, onHand: 24 }]));
  for (const args of [['tenant', 'pilot'], ['catalog', 'pilot', catalog],
    ...[coordinator, counter, resolver].map(user => ['user', 'pilot', user, staging.issuer, `sub-${user}`]),
    ['role', 'pilot', coordinator, 'coordinator']]) {
    expect((await staging.admin(...args)).code, args.join(' ')).toBe(0);
  }
  // The Coordinator creates the count and assigns the counter through the API.
  const coord = (await staging.signIn(`sub-${coordinator}`)).session;
  const countId = randomUUID();
  const itemId = `${countId}/bins-${run}`;
  const command = async (path, body) => {
    const { grant } = (await staging.api(coord, `/api/counts/${countId}/grant`)).json();
    const res = await staging.api(coord, path, { method: 'POST', body: { ...body, grant, operationId: `${grant.signature}.${randomUUID()}` } });
    expect(res.status, res.body).toBe(200);
  };
  await command('/api/counts', { countId, name: `Pilot ${run}`, items: [`bins-${run}`] });
  await command(`/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: counter }] });
  expect((await staging.admin('role', 'pilot', resolver, 'resolver', countId, coordinator)).code).toBe(0);

  const laptop = await device('laptop-a');
  // Tablet B as an Android tablet in Chrome: touch, mobile viewport and user agent.
  const tablet = await device('tablet-b', { viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
  try {
    // 1. Laptop A signs in and is enrolled as the qualified offline device.
    await signIn(laptop.page, `sub-${counter}`);
    // Sign-in lands on My Counts, which lists the count this counter is assigned to.
    await expect(laptop.page.getByRole('heading', { name: 'My Counts' })).toBeVisible();
    await expect(laptop.page.getByRole('link', { name: `Pilot ${run}` })).toBeVisible();
    const issued = await staging.admin('device', 'pilot', `laptop-${run}`);
    const code = issued.out.match(/code=([A-Za-z0-9_-]{24})/)[1];
    await laptop.page.goto(`/device/enroll?code=${code}`);
    await laptop.page.getByRole('button', { name: 'Qualify this device' }).click();
    await expect(laptop.page.getByText(`qualified for offline work as laptop-${run}`)).toBeVisible();
    await openItem(laptop.page, itemId);
    await expect(laptop.page.getByLabel('Device mode')).toHaveCount(0);
    await laptop.page.getByLabel('Calculator mode').selectOption('units');
    await saveLocally(laptop.page, '10');
    await sync(laptop.page);
    const acknowledged = await effects();

    // 2. Laptop A loses connectivity and keeps working under its lease: a later draft and a queued recording.
    await laptop.context.setOffline(true);
    await saveLocally(laptop.page, '11');
    await laptop.page.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(laptop.page.getByRole('status', { name: 'Recording status' })).toHaveText('Record Count queued on this device.');
    expect(await effects()).toEqual(acknowledged);

    // 3. Tablet B signs in, is online-only, and restores the latest server-acknowledged checkpoint (10).
    await signIn(tablet.page, `sub-${counter}`);
    await openItem(tablet.page, itemId);
    await expect(tablet.page.getByLabel('Device mode')).toHaveText(notice);
    await tablet.page.getByRole('button', { name: 'Find drafts' }).click();
    await tablet.page.getByRole('list', { name: 'Drafts' }).getByRole('button', { name: /^Open synced draft/ }).first().click();
    await expect(loose(tablet.page)).toHaveValue('10');

    // 4. Tablet B continues online, explicitly syncs, and records; the server acknowledges both.
    if (await tablet.page.getByRole('button', { name: 'Take ownership' }).isVisible()) {
      await tablet.page.getByRole('button', { name: 'Take ownership' }).click();
    }
    await tablet.page.getByLabel('Calculator mode').selectOption('units');
    await saveLocally(tablet.page, '15');
    await sync(tablet.page);
    await tablet.page.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(tablet.page.getByRole('status', { name: 'Recording status' })).toHaveText('Record Count queued on this device.');
    await tablet.page.getByRole('button', { name: 'Send recording' }).click();
    await expect(tablet.page.getByRole('status', { name: 'Recording status' })).toHaveText('Server confirmed Record Count.');
    const afterTablet = await effects();
    expect(afterTablet.events).toBe(acknowledged.events + 1);

    // 5. Tablet B loses connectivity: protected work locks at once, and its saved work stays on the device.
    await tablet.page.getByLabel('Calculator mode').selectOption('units');
    await saveLocally(tablet.page, '16');
    await tablet.context.setOffline(true);
    await expect(tablet.page.getByRole('alert')).toContainText(locked);
    await expect(tablet.page.getByRole('alert')).toContainText(notice);
    await expect(tablet.page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    await expect(loose(tablet.page)).toHaveCount(0);
    expect(JSON.stringify(await localHeads(tablet.page))).toContain('16');
    await tablet.context.setOffline(false);
    // Reconnecting does not unlock the page or send anything by itself.
    await tablet.page.waitForTimeout(1500);
    await expect(tablet.page.getByRole('alert')).toContainText(locked);
    expect(await effects()).toEqual(afterTablet);

    // 6. Laptop A reconnects and signs in again. Nothing pending is sent until the user asks.
    await laptop.context.setOffline(false);
    await signIn(laptop.page, `sub-${counter}`);
    await openItem(laptop.page, itemId);
    await expect(laptop.page.getByLabel('Device mode')).toHaveCount(0);
    // Tablet B's acknowledged change has arrived; Laptop A's offline recording is kept, still queued.
    await expect(laptop.page.getByLabel('Official quantity', { exact: true })).toHaveText('15');
    await expect(laptop.page.getByText('11 · queued')).toBeVisible();
    await laptop.page.waitForTimeout(1500);
    expect(await effects()).toEqual(afterTablet);

    // 7. Laptop A sends its queued recording explicitly. Both observations are kept in one conflict,
    // which the delegated resolver settles through the existing workflow.
    await laptop.page.getByRole('button', { name: 'Send recording' }).click();
    await expect(laptop.page.getByRole('status', { name: 'Recording status' }))
      .toHaveText('Server kept this as a competing observation. The official quantity is contested.');
    await expect(laptop.page.getByRole('status', { name: 'Conflict status' })).toContainText('Official quantity contested');
    const { rows: kept } = await db.query(`SELECT f.id, f.version, e.id::text AS event, e.observation->>'quantity' AS quantity
      FROM count_conflict f JOIN conflict_observation m ON m.conflict_id=f.id JOIN record_event e ON e.id=m.event_id
      WHERE f.item_id=$1 AND f.resolved_at IS NULL ORDER BY e.id`, [itemId]);
    expect(kept.map(row => row.quantity).sort()).toEqual(['11', '15']);
    const resolverSession = (await staging.signIn(`sub-${resolver}`)).session;
    const detail = (await staging.api(resolverSession, `/api/conflicts/${kept[0].id}`)).json();
    const chosen = kept.find(row => row.quantity === '15');
    const decision = await staging.api(resolverSession, `/api/conflicts/${kept[0].id}/resolve`, { method: 'POST', body: {
      operationId: `${detail.grant.signature}.${randomUUID()}`, grant: detail.grant, version: kept[0].version, selected: chosen.event } });
    expect(decision.status, decision.body).toBe(200);
    expect(decision.json()).toMatchObject({ disposition: 'resolved', quantity: 15 });
  } finally {
    await laptop.context.close();
    await tablet.context.close();
  }
});
