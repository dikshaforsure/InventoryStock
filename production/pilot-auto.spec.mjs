// Owner decision, December 5, 2026 (second): every signed-in device works offline under the 24-hour lease with no
// enrollment; drafts save as they are typed and sync by themselves; queued recordings send by themselves after
// reconnecting; another device opens the latest synced draft by itself. Two persistent browser profiles (a
// Windows laptop and an Android tablet) run the judge's journey against the production server over HTTPS with
// real OIDC sign-in (synthetic provider).
// Run: DATABASE_URL=<migrated disposable database> npx playwright test -c production/playwright.config.mjs
import { chromium, expect, test } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { startStaging } from './harness.mjs';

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

async function device(name, options = {}, profile = mkdtempSync(join(tmpdir(), `spectov-${name}-`))) {
  const context = await chromium.launchPersistentContext(profile, {
    channel: process.env.H1_BROWSER_CHANNEL || 'msedge', ignoreHTTPSErrors: true, args: ['--ignore-certificate-errors'],
    baseURL: staging.origin, ...options,
  });
  return { context, profile, page: context.pages()[0] ?? await context.newPage() };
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
const saved = page => expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device', { timeout: 10_000 });
const synced = page => expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices', { timeout: 15_000 });
const recording = page => page.getByRole('status', { name: 'Recording status' });
const effects = async () => (await db.query(`SELECT (SELECT count(*)::int FROM record_event) AS events,
  (SELECT count(*)::int FROM private_checkpoint) AS checkpoints`)).rows[0];
test('a judge\'s journey: offline counting, reload, automatic sync and send, the other device, and a kept conflict', async () => {
  test.setTimeout(240_000);
  const run = randomBytes(3).toString('hex');
  const [coordinator, counter, resolver] = ['coord', 'counter', 'resolver'].map(role => `${role}-${run}`);
  const catalog = join(staging.dir, `catalog-${run}.json`);
  writeFileSync(catalog, JSON.stringify([{ id: `bins-${run}`, name: 'Bins', shelf: 'Store A', packSize: 6, onHand: 24 }]));
  for (const args of [['tenant', 'pilot'], ['catalog', 'pilot', catalog],
    ...[coordinator, counter, resolver].map(user => ['user', 'pilot', user, staging.issuer, `sub-${user}`]),
    ['role', 'pilot', coordinator, 'coordinator']]) {
    expect((await staging.admin(...args)).code, args.join(' ')).toBe(0);
  }
  const coord = (await staging.signIn(`sub-${coordinator}`)).session;
  const countId = randomUUID();
  const command = async (path, body) => {
    const { grant } = (await staging.api(coord, `/api/counts/${countId}/grant`)).json();
    const res = await staging.api(coord, path, { method: 'POST', body: { ...body, grant, operationId: `${grant.signature}.${randomUUID()}` } });
    expect(res.status, res.body).toBe(200);
  };
  await command('/api/counts', { countId, name: `Pilot ${run}`, items: [`bins-${run}`] });
  const itemId = (await staging.api(coord, `/api/counts/${countId}`)).json().lines[0].itemId;
  await command(`/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: counter }] });
  expect((await staging.admin('role', 'pilot', resolver, 'resolver', countId, coordinator)).code).toBe(0);

  let laptop = await device('laptop-a');
  const tablet = await device('tablet-b', { viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' });
  let a = laptop.page;
  const b = tablet.page;
  try {
    // 1. Sign in and start counting. No device enrollment; the draft saves and syncs without any button.
    await signIn(a, `sub-${counter}`);
    await expect(a.getByRole('heading', { name: 'My Counts' })).toBeVisible();
    await a.getByRole('link', { name: 'Continue counting' }).click();
    await a.getByRole('link', { name: 'Count Bins' }).click();
    await expect(loose(a)).toBeVisible();
    await expect(a.getByRole('heading', { level: 1 })).toHaveText(`Pilot ${run}`);
    await expect(a.getByRole('button', { name: 'Save draft on this device' })).toHaveCount(0);
    await expect(a.getByRole('button', { name: 'Sync saved draft' })).toHaveCount(0);
    await a.getByLabel('Calculator mode').selectOption('units');
    await loose(a).fill('10');
    await saved(a);
    await synced(a);
    const start = await effects();

    // 2-3. Connectivity is lost: counting continues, saves on the device, and a recording waits in the queue.
    await laptop.context.setOffline(true);
    await loose(a).fill('11');
    await saved(a);
    await a.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(recording(a)).toHaveText('Record Count queued on this device.');
    expect((await effects()).events).toBe(start.events);

    // 5. Reconnecting sends the queued recording by itself.
    await laptop.context.setOffline(false);
    await expect(recording(a)).toHaveText('Server confirmed Record Count.', { timeout: 30_000 });
    expect((await effects()).events).toBe(start.events + 1);
    await expect(a.getByLabel('Official quantity', { exact: true })).toHaveText('11');

    // 4. Offline again, more unfinished work, then the browser is closed before it could sync. Reopened online,
    // the work is back and syncs by itself. (An offline reload needs the offline shell, which this local HTTPS
    // harness cannot install with its self-signed certificate; the H-phase suite covers offline reopening.)
    await laptop.context.setOffline(true);
    await loose(a).fill('12');
    await saved(a);
    await expect(a.getByRole('status', { name: 'Device sync' })).not.toHaveText('Synced and available on other devices');
    await laptop.context.close();
    laptop = await device('laptop-a', {}, laptop.profile);
    a = laptop.page;
    await openItem(a, itemId);
    await expect(loose(a)).toHaveValue('12');
    await synced(a);

    // 6. The tablet signs in and opens the same line with the latest synced draft, saying where it came from.
    await signIn(b, `sub-${counter}`);
    await expect(loose(b)).toHaveValue('12', { timeout: 20_000 });
    await expect(b.getByRole('status', { name: 'Draft recovery' })).toContainText('Opened your latest draft from Windows');

    // 7. Competing changes: the laptop queues 13 offline while the tablet records 15 online. When the laptop
    // reconnects its recording is sent by itself and kept as a competing observation, never lost.
    await laptop.context.setOffline(true);
    await loose(a).fill('13');
    await saved(a);
    await a.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(recording(a)).toHaveText('Record Count queued on this device.');
    await b.getByLabel('Calculator mode').selectOption('units');
    await loose(b).fill('15');
    await saved(b);
    await b.getByRole('button', { name: 'Record Count', exact: true }).click();
    await expect(recording(b)).toHaveText('Server confirmed Record Count.', { timeout: 30_000 });
    // The tablet became the active editor of this line meanwhile, so the laptop is asked to sign in again
    // before anything is sent (the accepted one-active-editor and reauthentication rules). After signing in,
    // the queued recording is sent by itself.
    await laptop.context.setOffline(false);
    await expect(a.getByRole('alert')).toContainText('Saved work is retained', { timeout: 30_000 });
    await signIn(a, `sub-${counter}`);
    await openItem(a, itemId);
    await expect(recording(a)).toHaveText('Server kept this as a competing observation. The official quantity is contested.',
      { timeout: 30_000 });
    const { rows: kept } = await db.query(`SELECT e.observation->>'quantity' AS quantity
      FROM count_conflict f JOIN conflict_observation m ON m.conflict_id=f.id JOIN record_event e ON e.id=m.event_id
      WHERE f.item_id=$1 AND f.resolved_at IS NULL ORDER BY e.id`, [itemId]);
    expect(kept.map(row => row.quantity).sort()).toEqual(['13', '15']);
  } finally {
    await laptop.context.close();
    await tablet.context.close();
  }
});
