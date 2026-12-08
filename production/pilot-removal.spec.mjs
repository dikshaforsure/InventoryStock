import { chromium, expect, test } from '@playwright/test';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { startStaging } from './harness.mjs';

let staging;
let browser;
let db;
test.beforeAll(async () => {
  staging = await startStaging();
  browser = await chromium.launch({ channel: process.env.H1_BROWSER_CHANNEL || 'msedge', args: ['--ignore-certificate-errors'] });
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
});
test.afterAll(async () => {
  await browser?.close();
  await staging?.stop();
  await db?.end();
});

async function person(subject, email) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: staging.origin });
  const page = await context.newPage();
  staging.setSubject(subject, email);
  await page.goto('/login');
  await page.waitForURL(url => url.origin === staging.origin && !url.pathname.startsWith('/login'));
  const response = await page.request.get('/api/me');
  expect(response.status()).toBe(200);
  return { context, page };
}

test('a Coordinator removes joined and disabled members without deleting retained work or history', async () => {
  test.setTimeout(180_000);
  const run = randomBytes(3).toString('hex');
  const coordinator = `remove-coord-${run}`;
  const joined = `remove-joined-${run}`;
  const joinedAgain = `remove-joined-new-${run}`;
  const disabled = `remove-disabled-${run}`;
  const joinedEmail = `joined-${run}@example.test`;
  const disabledEmail = `disabled-${run}@example.test`;
  const contexts = [];

  try {
    expect((await staging.admin('tenant', 'pilot')).code).toBe(0);
    expect((await staging.admin('user', 'pilot', coordinator, staging.issuer, `sub-${coordinator}`)).code).toBe(0);
    expect((await staging.admin('role', 'pilot', coordinator, 'coordinator')).code).toBe(0);
    const c = await person(`sub-${coordinator}`);
    contexts.push(c);
    await c.page.goto('/admin/invites');
    await expect(c.page.getByRole('heading', { name: 'People and roles' })).toBeVisible();
    const ownRow = c.page.getByRole('row', { name: new RegExp(coordinator) });
    await expect(ownRow.getByRole('button', { name: 'Remove permanently' })).toHaveCount(0);

    expect((await staging.admin('invite', 'pilot', joinedEmail, joined)).code).toBe(0);
    const a = await person(`sub-${joined}`, joinedEmail);
    const a2 = await person(`sub-${joined}`, joinedEmail);
    contexts.push(a, a2);
    await db.query(`INSERT INTO production_workspace (tenant_id,user_id,key,label,route,state,device,version)
      VALUES ($1,$2,'account-removal-test','Retained draft','/','{"draft":"keep-me"}'::jsonb,'test-device',1)`, ['pilot', joined]);
    await db.query(`INSERT INTO production_editor (tenant_id,user_id,key,holder,device)
    await c.page.reload();
      VALUES ($1,$2,'account-removal-test',$3,'test-device')`, ['pilot', joined, randomUUID()]);

    const joinedRow = c.page.getByRole('row', { name: new RegExp(joined) });
    await expect(joinedRow).toContainText('Joined');
    await expect(joinedRow.getByRole('button', { name: 'Remove permanently' })).toBeVisible();
    c.page.on('dialog', dialog => dialog.accept());
    await joinedRow.getByRole('button', { name: 'Remove permanently' }).click();
    await expect(c.page.getByRole('status')).toContainText(`${joined} was permanently removed`);

    const state = (await db.query(`SELECT
      (SELECT count(*)::int FROM production_account WHERE tenant_id='pilot' AND user_id=$1) AS accounts,
      (SELECT count(*)::int FROM production_account_retirement WHERE tenant_id='pilot' AND user_id=$1) AS retired,
      (SELECT count(*)::int FROM production_invite WHERE tenant_id='pilot' AND user_id=$1
        AND email LIKE 'removed+%@deleted.invalid') AS anonymized,
      (SELECT count(*)::int FROM auth_session WHERE tenant_id='pilot' AND user_id=$1 AND ended_at IS NOT NULL) AS ended,
      (SELECT count(*)::int FROM session_revocation WHERE tenant_id='pilot' AND user_id=$1) AS watermarks,
      (SELECT count(*)::int FROM production_workspace WHERE tenant_id='pilot' AND user_id=$1) AS workspaces,
      (SELECT count(*)::int FROM production_editor WHERE tenant_id='pilot' AND user_id=$1) AS editors`, [joined])).rows[0];
    expect(state).toEqual({
      accounts: 0, retired: 1, anonymized: 1, ended: 2, watermarks: 1, workspaces: 1, editors: 1,
    });
    expect((await a.page.request.get('/api/me')).status()).toBe(401);
    expect((await a2.page.request.get('/api/me')).status()).toBe(401);

    await c.page.getByLabel('Google account email').fill(`reuse-${run}@example.test`);
    await c.page.getByLabel('User ID').fill(joined);
    await c.page.getByRole('button', { name: 'Invite' }).click();
    await expect(c.page.getByRole('status')).toHaveText('That user ID is already in use');

    await c.page.getByLabel('Google account email').fill(joinedEmail);
    await c.page.getByLabel('User ID').fill(joinedAgain);
    await c.page.getByRole('button', { name: 'Invite' }).click();
    await expect(c.page.getByRole('status')).toContainText(`Invited ${joinedEmail}`);
    const reissued = await db.query(`SELECT 1 FROM production_invite
      WHERE tenant_id='pilot' AND email=$1 AND user_id=$2 AND claimed_at IS NULL`, [joinedEmail, joinedAgain]);
    expect(reissued.rowCount).toBe(1);

    expect((await staging.admin('invite', 'pilot', disabledEmail, disabled)).code).toBe(0);
    const b = await person(`sub-${disabled}`, disabledEmail);
    contexts.push(b);
    await c.page.reload();
    let disabledRow = c.page.getByRole('row', { name: new RegExp(disabled) });
    await expect(disabledRow.getByRole('button', { name: 'Disable' })).toBeVisible();
    await disabledRow.getByRole('button', { name: 'Disable' }).click();
    await expect(c.page.getByRole('status')).toContainText(`${disabled} is disabled`);
    disabledRow = c.page.getByRole('row', { name: new RegExp(disabled) });
    await expect(disabledRow).toContainText('Disabled');
    await expect(disabledRow.getByRole('button', { name: 'Remove permanently' })).toBeVisible();
    await disabledRow.getByRole('button', { name: 'Remove permanently' }).click();
    await expect(c.page.getByRole('status')).toContainText(`${disabled} was permanently removed`);
    expect((await db.query(`SELECT 1 FROM production_account_retirement
      WHERE tenant_id='pilot' AND user_id=$1`, [disabled])).rowCount).toBe(1);
    expect((await db.query(`SELECT 1 FROM production_account
      WHERE tenant_id='pilot' AND user_id=$1`, [disabled])).rowCount).toBe(0);
  } finally {
    for (const item of contexts) await item.context.close();
  }
});
