// Every role end to end in the browser against the production server over HTTPS with real OIDC sign-in
// (synthetic provider): Coordinator setup, two counters, a conflict resolver, a Reviewer and the report CSV.
// Run: DATABASE_URL=<migrated disposable database> npx playwright test -c production/playwright.config.mjs
import { chromium, expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

async function person(subject) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: staging.origin, acceptDownloads: true });
  const page = await context.newPage();
  staging.setSubject(subject);
  await page.goto('/login');
  await page.waitForURL(url => url.origin === staging.origin && !url.pathname.startsWith('/login'));
  return { context, page };
}
const setupStatus = page => page.getByRole('status', { name: 'Setup status' });
const recordingStatus = page => page.getByRole('status', { name: 'Recording status' });

// Recordings send by themselves when online (owner decision, December 5, 2026): Record Count is the only act.
async function recordCount(page, loose, reason) {
  await page.getByLabel('Calculator mode').selectOption('units');
  await page.getByLabel('Loose units', { exact: true }).fill(loose);
  if (reason) await page.getByLabel('Variance reason').fill(reason);
  await page.getByRole('button', { name: 'Record Count', exact: true }).click();
}
async function record(page, loose, reason) {
  await recordCount(page, loose, reason);
  await expect(recordingStatus(page)).toHaveText('Server confirmed Record Count.', { timeout: 30_000 });
}

test('every role end to end: setup, counting, a resolved conflict, submit, approve and the report CSV', async () => {
  test.setTimeout(180_000);
  const run = randomBytes(3).toString('hex');
  const [coordinator, counterA, counterB, resolver, reviewer] = ['coord', 'count-a', 'count-b', 'resolve', 'review']
    .map(role => `${role}-${run}`);
  for (const args of [['tenant', 'pilot'],
    ...[coordinator, counterA, counterB, resolver, reviewer].map(user => ['user', 'pilot', user, staging.issuer, `sub-${user}`]),
    ['role', 'pilot', coordinator, 'coordinator']]) {
    expect((await staging.admin(...args)).code, args.join(' ')).toBe(0);
  }
  const countName = `Audit ${run}`;
  const people = [];
  try {
    // Coordinator: lands on the Dashboard, adds catalog items, sets up the count, gives tasks and delegates.
    const coord = await person(`sub-${coordinator}`);
    people.push(coord);
    const c = coord.page;
    await expect(c.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await c.getByRole('link', { name: 'Catalog' }).click();
    await c.getByLabel(/One item per line/).fill(`gloves-${run}, Gloves ${run}, Aisle 1, 10, 10\ntape-${run}, Tape ${run}, Aisle 2, 6, 12`);
    await c.getByRole('button', { name: 'Save items' }).click();
    await expect(c.getByRole('status')).toHaveText('Saved 2 items.');
    // Text typed into an admin form and not submitted survives leaving the page.
    await c.getByRole('link', { name: 'People' }).click();
    await c.getByLabel('User ID').fill('lap');
    await c.getByRole('link', { name: 'Catalog' }).click();
    await c.getByRole('link', { name: 'People' }).click();
    await expect(c.getByLabel('User ID')).toHaveValue('lap');
    await expect(c.getByRole('note')).toHaveText('Restored text you had not saved yet.');
    await c.getByRole('link', { name: 'Dashboard' }).click();
    await expect(c.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    await c.getByRole('link', { name: 'Set up a count' }).click();
    await c.getByLabel('Count name').fill(countName);
    await c.getByLabel(`Gloves ${run} (pack 10, on hand 10)`).check();
    await c.getByLabel(`Tape ${run} (pack 6, on hand 12)`).check();
    await c.getByRole('button', { name: 'Create count' }).click();
    await expect(setupStatus(c)).toHaveText('Create count: done.');
    // People lists everyone under their role; "Give a task" opens the count with that person already chosen.
    await c.getByRole('link', { name: 'People' }).click();
    const rowA = c.getByRole('row', { name: new RegExp(counterA) });
    await expect(rowA).toContainText('No open task');
    await rowA.getByRole('combobox').selectOption({ label: countName });
    await rowA.getByRole('button', { name: 'Give a task' }).click();
    await expect(c.getByRole('heading', { name: countName })).toBeVisible();
    await expect(c.getByLabel('Counter')).toHaveValue(counterA);
    await c.getByRole('button', { name: 'Select all lines' }).click();
    await c.getByRole('button', { name: 'Assign' }).click();
    await expect(setupStatus(c)).toHaveText('Assign counters: done.');
    await c.getByRole('checkbox', { name: `Assign Gloves ${run}` }).check();
    await c.getByLabel('Counter').fill(counterB);
    await c.getByRole('button', { name: 'Assign' }).click();
    await expect(setupStatus(c)).toHaveText('Assign counters: done.');
    for (const [role, user] of [['reviewer', reviewer], ['resolver', resolver]]) {
      await c.getByLabel('Role').selectOption(role);
      await c.getByLabel('Person').fill(user);
      await c.getByRole('button', { name: 'Delegate', exact: true }).click();
      await expect(setupStatus(c)).toContainText('done.');
    }
    await c.getByRole('link', { name: 'People' }).click();
    for (const [group, user, task] of [['Counters', counterA, 'counting'], ['Reviewers', reviewer, 'reviewing'],
      ['Conflict resolvers', resolver, 'resolving conflicts in']]) {
      await expect(c.locator('section', { has: c.getByRole('heading', { name: new RegExp('^' + group) }) })
        .getByRole('row', { name: new RegExp(user) })).toContainText(`${task} ${countName}`);
    }
    await c.getByRole('link', { name: 'Dashboard' }).click();
    await expect(c.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    // Counter B records Gloves while offline, so it waits on the device; counter A records first, so B's
    // recording is based on an older revision and becomes a competing observation when B reconnects.
    const b = await person(`sub-${counterB}`);
    people.push(b);
    await expect(b.page.getByRole('heading', { name: 'My Counts' })).toBeVisible();
    await b.page.getByRole('link', { name: countName, exact: true }).click();
    await b.page.getByRole('link', { name: `Count Gloves ${run}` }).click();
    // A line opens online first (its lease and recording authority come from the server), then may go offline.
    await expect(b.page.getByLabel('Loose units', { exact: true })).toBeVisible();
    const gloveItem = new URL(b.page.url()).searchParams.get('item');
    await b.page.waitForLoadState('networkidle');
    await b.context.setOffline(true);
    await recordCount(b.page, '9', 'One pack open');
    await expect(recordingStatus(b.page)).toHaveText('Record Count queued on this device.');

    const a = await person(`sub-${counterA}`);
    people.push(a);
    await a.page.getByRole('link', { name: countName, exact: true }).click();
    await a.page.getByRole('link', { name: `Count Gloves ${run}` }).click();
    await record(a.page, '10');
    await expect(recordingStatus(a.page)).toHaveText('Server confirmed Record Count.');
    await a.page.goto('/#/counts');
    await a.page.getByRole('link', { name: countName, exact: true }).click();
    await a.page.getByRole('link', { name: `Count Tape ${run}` }).click();
    await record(a.page, '12');
    await expect(recordingStatus(a.page)).toHaveText('Server confirmed Record Count.');

    // Reconnecting after a longer offline period needs a fresh sign-in first (accepted reauthentication rule);
    // the queued recording then sends by itself and is kept as a competing observation.
    await b.context.setOffline(false);
    await b.page.goto('/?item=' + encodeURIComponent(gloveItem));
    if (await b.page.getByRole('link', { name: 'Sign in' }).isVisible()) {
      staging.setSubject(`sub-${counterB}`);
      await b.page.goto('/login');
      await b.page.waitForURL(url => !url.pathname.startsWith('/login'));
      await b.page.goto('/?item=' + encodeURIComponent(gloveItem));
    }
    await expect(recordingStatus(b.page)).toHaveText('Server kept this as a competing observation. The official quantity is contested.',
      { timeout: 30_000 });

    // Resolver: sign-in lands on Conflict review; they choose counter A's observation.
    const r = await person(`sub-${resolver}`);
    people.push(r);
    await expect(r.page.getByRole('heading', { name: 'Conflict review' })).toBeVisible();
    await r.page.getByRole('button', { name: `Inspect conflict for Gloves ${run}` }).click();
    await r.page.getByRole('button', { name: /^Choose observation 10 / }).click();
    await expect(r.page.getByRole('status', { name: 'Review status' })).toHaveText('Server confirmed the resolution.');

    // Counter A submits the count.
    await a.page.goto('/#/counts');
    await a.page.getByRole('link', { name: countName, exact: true }).click();
    await expect(a.page.getByRole('region', { name: 'Submission readiness' })).toHaveText('Ready to submit.');
    await a.page.getByRole('region', { name: 'Review' }).getByRole('button', { name: 'Submit count' }).click();
    await expect(setupStatus(a.page)).toHaveText('Submit count: done.');

    // Reviewer approves and downloads the final report.
    const v = await person(`sub-${reviewer}`);
    people.push(v);
    await expect(v.page.getByRole('heading', { name: 'My Counts' })).toBeVisible();
    await v.page.getByRole('link', { name: countName, exact: true }).click();
    await v.page.getByRole('region', { name: 'Review' }).getByRole('button', { name: 'Approve count' }).click();
    await expect(setupStatus(v.page)).toHaveText('Approve count: done.');
    await v.page.getByRole('link', { name: 'Open final report' }).click();
    await expect(v.page.getByRole('heading', { name: `Final report: ${countName}` })).toBeVisible();
    const [download] = await Promise.all([v.page.waitForEvent('download'),
      v.page.getByRole('button', { name: 'Download CSV' }).click()]);
    expect(download.suggestedFilename()).toBe(`Audit-${run}-final-report.csv`);
    const csv = readFileSync(await download.path(), 'utf8');
    expect(csv).toContain(`Final report,${countName}`);
    expect(csv).toContain(`Gloves ${run},Aisle 1,10,10,0,,${counterA}`);
    expect(csv).toContain(`Tape ${run},Aisle 2,12,12,0,,${counterA}`);
    expect(csv).toMatch(new RegExp(`approve,${reviewer},Submitted,Approved`));

    // The Coordinator sees the approved count and its report.
    await c.goto('/#/counts');
    await c.getByRole('table').getByRole('link', { name: countName, exact: true }).click();
    await expect(c.getByText('Status: Approved')).toBeVisible();
    await c.getByRole('link', { name: 'Open final report' }).click();
    await expect(c.getByRole('button', { name: 'Download CSV' })).toBeVisible();
    await c.getByRole('link', { name: 'Reports' }).click();
    await c.getByRole('link', { name: `Final report: ${countName}` }).click();
    await expect(c.getByRole('heading', { name: `Final report: ${countName}` })).toBeVisible();
    // A signed-in Coordinator who opens the bare site address lands on the Dashboard, not an error.
    await c.goto('/');
    await expect(c.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  } finally {
    for (const { context } of people) await context.close();
  }
});
