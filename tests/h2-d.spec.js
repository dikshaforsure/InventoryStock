import { test, expect } from '@playwright/test';

import { fixtureHeaders } from './fixture-auth.mjs';

const retained = /Saved work is retained/;
const loose = page => page.getByLabel('Loose units', { exact: true });
const save = page => page.getByRole('button', { name: 'Save draft on this device' });

async function stored(page) {
  return page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['heads', 'claims']);
      const heads = tx.objectStore('heads').getAll();
      const claims = tx.objectStore('claims').getAll();
      tx.oncomplete = () => { db.close(); resolve({ heads: heads.result, claims: claims.result }); };
    };
  }));
}

test('H2-D two offline confirmations survive continuity loss and locked warm restart', async ({ page, context }) => {
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
  const grant = (await (await page.request.get('/api/item')).json()).lease;
  expect(grant.expires - grant.issued).toBe(86400000);
  const repeat = (await (await page.request.get('/api/item')).json()).lease;
  expect(repeat.issued).toBe(grant.issued);
  expect(repeat.expires).toBe(grant.expires);
  expect(repeat.serverNow).toBeGreaterThanOrEqual(grant.serverNow);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await context.setOffline(true);
  for (const [index, input] of ['03', '04'].entries()) {
    await loose(page).fill(input);
    await save(page).click();
    await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
    expect((await stored(page)).heads[0]).toMatchObject({ generation: index + 1, loose: input });
  }
  const before = await stored(page);
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  await expect(page.getByRole('alert')).toHaveText(retained);
  await expect(loose(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
  const url = page.url();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(reopened.getByRole('alert')).toHaveText(retained);
  expect(await stored(reopened)).toEqual(before);
});

test('H2-D unqualified or overdue response never opens local storage', async ({ page }) => {
  for (const qualified of [false, true]) {
    await page.route('**/api/item', async route => {
      const response = await route.fetch();
      const item = await response.json();
      item.lease.qualified = qualified;
      if (qualified) item.lease.expires = item.lease.serverNow + 500;
      await route.fulfill({ json: item });
    });
    await page.goto('/');
    await expect(page.getByRole('alert')).toHaveText(retained);
    expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
    await page.unroute('**/api/item');
  }
});

test('H2-D clock rollback locks this execution independently of a second tab', async ({ page, context }) => {
  const second = await context.newPage();
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
  await second.goto(page.url());
  await expect(loose(second)).toBeVisible();
  const before = await stored(page);
  await page.evaluate(() => {
    const earlier = Date.now() - 60000;
    Date.now = () => earlier;
    document.querySelector('button[type=button]')?.click();
  });
  await expect(page.getByRole('alert')).toHaveText(retained);
  await expect(loose(second)).toBeVisible();
  expect(await stored(page)).toEqual(before);
});

test('H2-D expiry aborts an outstanding save and suppresses private display', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/item', async route => {
    const item = await (await route.fetch()).json();
    item.lease.expires = item.lease.serverNow + 15000;
    await route.fulfill({ json: item });
  });
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
  const before = await stored(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const write = put.call(this, value, key);
      if (this.name === 'heads') write.onsuccess = () => {
        window.writeHeld = true;
        const hold = () => { this.count().onsuccess = hold; };
        hold();
      };
      return write;
    };
  });
  await loose(page).fill('05');
  await save(page).click();
  await page.waitForFunction(() => window.writeHeld);
  await expect(page.getByRole('alert')).toHaveText(retained, { timeout: 18000 });
  await expect(loose(page)).toHaveCount(0);
  expect(await stored(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('H2-D interrupted startup cannot consume a late grant', async ({ page }) => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  let received;
  const pending = new Promise(resolve => { received = resolve; });
  await page.route('**/api/item', async route => {
    const response = await route.fetch();
    received();
    await wait;
    await route.fulfill({ response });
  });
  await page.goto('/');
  await pending;
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  const finished = page.waitForEvent('requestfinished', req => req.url().endsWith('/api/item'));
  release();
  await finished;
  await expect(page.getByRole('alert')).toHaveText(retained);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

test('H2-D a blocked upgrade released after lock preserves the original database', async ({ page, context, baseURL }) => {
  const inspector = await context.newPage();
  await inspector.route('**/db-holder', route => route.fulfill({ contentType: 'text/html', body: 'Storage probe' }));
  await inspector.goto(new URL('/db-holder', baseURL).href);
  await inspector.evaluate(() => new Promise(resolve => {
    const open = indexedDB.open('spectov-checkpoints', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('heads').put('original', 'test');
    open.onsuccess = () => { window.heldDatabase = open.result; resolve(); };
  }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Could not load');
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  const value = await inspector.evaluate(() => new Promise(resolve => {
    window.heldDatabase.close();
    const open = indexedDB.open('spectov-checkpoints');
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction('heads').objectStore('heads').get('test');
      read.onsuccess = () => { resolve([db.version, [...db.objectStoreNames], read.result]); db.close(); };
    };
  }));
  expect(value).toEqual([1, ['heads'], 'original']);
});

test('H2-D a late picker reply cannot reveal private choices when expiry timers are delayed', async ({ page }) => {
  await page.addInitScript(() => {
    const schedule = window.setInterval;
    window.setInterval = (callback, delay, ...args) => delay === 500
      ? 0 : schedule(callback, delay, ...args);
  });
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  let received;
  const pending = new Promise(resolve => { received = resolve; });
  await page.route('**/api/checkpoints', async route => {
    received();
    await wait;
    await route.fulfill({ json: [{ itemId: 'fixture-item', source: 'private-choice', generation: 1 }] });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await pending;
  await page.evaluate(() => {
    const earlier = Date.now() - 60000;
    Date.now = () => earlier;
  });
  release();
  await expect(page.getByRole('alert')).toHaveText(retained);
  await expect(page.getByRole('list', { name: 'Drafts' })).toHaveCount(0);
});

test('H2-D two edited fields survive graceful browser shutdown and offline process restart', async ({
  playwright, baseURL,
}, info) => {
  const profile = info.outputPath('edge-profile');
  const launch = offline => playwright.chromium.launchPersistentContext(profile, {
    channel: process.env.H1_BROWSER_CHANNEL, offline, baseURL, extraHTTPHeaders: fixtureHeaders(),
  });
  let context = await launch(false);
  try {
    const editor = await context.newPage();
    await editor.goto('/');
    await expect(save(editor)).toBeEnabled();
    await editor.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await context.setOffline(true);
    for (const [field, value] of [['Cartons', '02'], ['Loose units', '04']]) {
      await editor.getByLabel(field, { exact: true }).fill(value);
      await save(editor).click();
      await expect(editor.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
    }
    const confirmed = await stored(editor);
    expect(confirmed.heads[0]).toMatchObject({ cartons: '02', loose: '04', generation: 2 });
    await context.close();
    context = await launch(true);
    const reopened = await context.newPage();
    await reopened.goto('/');
    await expect(reopened.getByRole('alert')).toHaveText(retained);
    await expect(loose(reopened)).toHaveCount(0);
    expect(await stored(reopened)).toEqual(confirmed);
  } finally {
    await context.close();
  }
});
