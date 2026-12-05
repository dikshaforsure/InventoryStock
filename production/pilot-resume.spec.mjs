// Automatic cross-device resume (owner decision, December 5, 2026): unfinished work on one device opens on
// the user's other device by itself, at the same screen with the unsaved inputs, and a change made on two
// devices while apart asks which version to keep.
import { chromium, expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startStaging } from './harness.mjs';

let staging;
let browser;
test.beforeAll(async () => {
  staging = await startStaging();
  browser = await chromium.launch({ channel: process.env.H1_BROWSER_CHANNEL || 'msedge', args: ['--ignore-certificate-errors'] });
});
test.afterAll(async () => {
  await browser?.close();
  await staging?.stop();
});

async function device(subject) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: staging.origin });
  const page = await context.newPage();
  staging.setSubject(subject);
  await page.goto('/login');
  await page.waitForURL(url => url.origin === staging.origin && !url.pathname.startsWith('/login'));
  return { context, page };
}
const synced = page => expect(page.getByRole('status', { name: 'Sync status' })).toContainText('synced to your account');

test('unfinished setup follows the Coordinator to another device by itself; a split edit asks which to keep', async () => {
  test.setTimeout(120_000);
  const run = randomBytes(3).toString('hex');
  const coordinator = `coord-${run}`;
  const catalog = join(staging.dir, `resume-${run}.json`);
  writeFileSync(catalog, JSON.stringify([{ id: `crates-${run}`, name: `Crates ${run}`, shelf: 'Bay 1', packSize: 4, onHand: 8 }]));
  for (const args of [['tenant', 'pilot'], ['catalog', 'pilot', catalog],
    ['user', 'pilot', coordinator, staging.issuer, `sub-${coordinator}`], ['role', 'pilot', coordinator, 'coordinator']]) {
    expect((await staging.admin(...args)).code, args.join(' ')).toBe(0);
  }
  const laptop = await device(`sub-${coordinator}`);
  const tablet = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: staging.origin });
  try {
    // Laptop A: start setting up a count; it is captured and synced without any button.
    const a = laptop.page;
    await a.getByRole('link', { name: 'Set up a count' }).click();
    await a.getByLabel('Count name').fill(`Weekly ${run}`);
    await a.getByLabel(`Crates ${run} (pack 4, on hand 8)`).check();
    await synced(a);

    // Tablet B: signing in lands straight on the same step with the unsaved inputs and says where they came from.
    staging.setSubject(`sub-${coordinator}`);
    const b = await tablet.newPage();
    await b.goto('/login');
    await expect(b.getByRole('heading', { name: 'Set up a count' })).toBeVisible();
    await expect(b.getByRole('note', { name: 'Resumed from another device' }))
      .toContainText(`You were setting up count "Weekly ${run}" with 1 item chosen on Windows`);
    await expect(b.getByLabel('Count name')).toHaveValue(`Weekly ${run}`);
    await expect(b.getByLabel(`Crates ${run} (pack 4, on hand 8)`)).toBeChecked();

    // Both devices change the same work while apart: the next device to sync is asked which version to keep.
    await b.getByLabel('Count name').fill(`Weekly ${run} (tablet)`);
    await synced(b);
    await a.getByLabel('Count name').fill(`Weekly ${run} (laptop)`);
    const conflict = a.getByRole('alert', { name: 'Workspace conflict' });
    await expect(conflict).toContainText('This work was changed on two devices.');
    await conflict.getByRole('button', { name: /^Use .*'s version$/ }).click();
    await expect(a.getByLabel('Count name')).toHaveValue(`Weekly ${run} (tablet)`);

    // Finishing the workflow clears it everywhere.
    await a.getByRole('button', { name: 'Create count' }).click();
    await expect(a.getByRole('status', { name: 'Setup status' })).toHaveText('Create count: done.');
    const left = await staging.api((await staging.signIn(`sub-${coordinator}`)).session, '/api/workspace');
    expect(left.json().entries.filter(entry => entry.key === 'setup')).toEqual([]);
  } finally {
    await laptop.context.close();
    await tablet.close();
  }
});
