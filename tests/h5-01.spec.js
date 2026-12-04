import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fixtureControlHeaders } from './fixture-auth.mjs';

// H5-01 browser suite (Microsoft Edge). FR-05, FR-09 · AC-05, AC-09.
const origin = 'http://127.0.0.1:4173';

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
