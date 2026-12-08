import { chromium, expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { startStaging } from './harness.mjs';

test('a shared browser keeps account context across registration, stale forms and offline reload', async () => {
  test.setTimeout(60000);
  const previous = process.env.COORDINATOR_REGISTRATION;
  process.env.COORDINATOR_REGISTRATION = 'true';
  const staging = await startStaging();
  let browser;
  try {
    browser = await chromium.launch({channel: process.env.H1_BROWSER_CHANNEL || 'msedge', args:['--ignore-certificate-errors']});
    const context = await browser.newContext({baseURL: staging.origin, ignoreHTTPSErrors:true});
    const page = await context.newPage();
    const user = randomUUID();
    async function register(suffix, sample) {
      staging.setSubject(user + suffix, user + suffix + '@example.test');
      if (suffix === 'a') {
        await page.goto('/welcome');
        await page.getByRole('link', {name:'Create my inventory'}).click();
      } else await page.goto('/register');
      await expect(page.getByLabel('Empty inventory')).toBeChecked();
      if (sample) await page.getByLabel(/Sample catalog/).check();
      await page.getByRole('button', {name:'Continue with Google'}).click();
      await expect(page.getByRole('heading', {name:'Overview',exact:true})).toBeVisible();
      return (await (await page.request.get('/api/me')).json()).tenantId;
    }
    const a = await register('a',true);
    const stale = await context.newPage();
    await stale.goto('/admin/catalog');
    await expect(stale.getByText('Storage bins', {exact:true})).toBeVisible();
    const oldContext = await stale.locator('[name=pageContext]').first().inputValue();
    const b = await register('b',false);
    expect(b).not.toEqual(a);
    const rejected = await page.request.post('/admin/catalog', {headers:{origin:staging.origin},
      form:{pageContext:oldContext, lines:'foreign, A draft, Bay 1, 1, 1'}});
    expect(rejected.status()).toBe(403);
    expect((await (await page.request.get('/api/setup')).json()).catalog).toEqual([]);
    await expect(stale.getByText('Storage bins', {exact:true})).toHaveCount(0);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.getByRole('heading', {name:'Overview',exact:true})).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', {name:'Overview',exact:true})).toBeVisible();
    await expect(page.getByRole('note', {name:'Offline'})).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(Object.entries(localStorage)
      .find(([key]) => key.startsWith('spectov-offline-v2:') && key.endsWith(':/api/me'))[1]).body.tenantId)).toBe(b);
  } finally {
    await browser?.close();
    await staging.stop();
    if (previous === undefined) delete process.env.COORDINATOR_REGISTRATION;
    else process.env.COORDINATOR_REGISTRATION = previous;
  }
});
