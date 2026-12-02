import { test, expect } from '@playwright/test';
import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fixtureHeaders } from './fixture-auth.mjs';

test('H1-A · AC-02 · carton preview leaves official quantity blank', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Expected quantity 30 · 12 units per carton')).toBeVisible();
  await page.getByLabel('Cartons', { exact: true }).fill('2');
  await page.getByLabel('Loose units').fill('3');
  await expect(page.getByLabel('Preview')).toHaveText('27');
  await expect(page.getByLabel('Official quantity')).toBeEmpty();
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows } = await pool.query("SELECT official_quantity FROM stocktake_item WHERE id = 'fixture-item'");
    expect(rows).toEqual([{ official_quantity: null }]);
  } finally {
    await pool.end();
  }
});

test('H1-B · AC-04/06/13 · local confirmation follows one complete generation', async ({ page }) => {
  await page.addInitScript(() => {
    window.localSaveFault = 'pass';
    window.localSaveReached = false;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name !== 'heads' || this.transaction.db.name !== 'spectov-checkpoints') return request;
      request.addEventListener('success', () => {
        window.localSaveReached = true;
        if (window.localSaveFault === 'abort') {
          this.transaction.abort();
          return;
        }
        const keepOpen = () => {
          if (window.localSaveFault === 'hold') this.get(args[1]).onsuccess = keepOpen;
        };
        keepOpen();
      });
      return request;
    };
  });

  const cartons = page.getByLabel('Cartons', { exact: true });
  const loose = page.getByLabel('Loose units');
  const save = page.getByRole('button', { name: 'Save draft on this device' });
  const status = page.getByRole('status', { name: 'Device save' });

  await page.goto('/');
  await cartons.fill('02');
  await loose.fill('003');
  await loose.evaluate(input => input.setSelectionRange(1, 3));
  await page.evaluate(() => { window.localSaveFault = 'hold'; });
  await save.click();
  await page.waitForFunction(() => window.localSaveReached);
  await expect(status).toBeEmpty();
  await expect(save).toBeDisabled();
  await page.evaluate(() => { window.localSaveFault = 'pass'; });
  await expect(status).toHaveText('Saved on this device');

  await page.reload();
  await expect(cartons).toHaveValue('02');
  await expect(loose).toHaveValue('003');
  await expect(loose).toBeFocused();
  expect(await loose.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([1, 3]);
  await expect(page.getByLabel('Preview')).toHaveText('27');

  await cartons.fill('11');
  await loose.fill('7');
  await page.evaluate(() => { window.localSaveFault = 'abort'; });
  await save.click();
  await expect(status).toContainText('Could not save');
  await expect(loose).toHaveValue('7');
  await page.reload();
  await expect(cartons).toHaveValue('02');
  await expect(loose).toHaveValue('003');
  await expect(loose).toBeFocused();

  const head = await page.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('spectov-checkpoints', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('heads');
      const read = tx.objectStore('heads').getAll();
      tx.oncomplete = () => { db.close(); resolve(read.result); };
    };
  }));
  expect(head).toEqual([{
    schemaVersion: 1, itemId: 'fixture-item', itemVersion: 1, source: expect.any(String),
    generation: 1, mode: 'cartons',
    cartons: '02', loose: '003', focus: { field: 'loose', start: 1, end: 3 },
  }]);
});

test('H1-C · AC-06/09 · publication waits for its receipt and reads stay private', async ({ page, playwright }) => {
  let release;
  const acknowledgmentHold = new Promise(resolve => { release = resolve; });
  let observed;
  const acknowledgmentSent = new Promise(resolve => { observed = resolve; });
  let publications = 0;
  page.on('request', request => {
    if (request.url().endsWith('/api/checkpoints') && request.method() === 'PUT') publications += 1;
  });
  await page.route('**/api/item-ack', async route => {
    const response = await route.fetch();
    observed();
    await acknowledgmentHold;
    await route.fulfill({ response });
  }, { times: 1 });

  await page.goto('/');
  await page.getByLabel('Cartons', { exact: true }).fill('2');
  await page.getByLabel('Loose units', { exact: true }).fill('3');
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await acknowledgmentSent;
  try {
    expect(publications).toBe(0);
    await expect(page.getByRole('status', { name: 'Device sync' })).toBeEmpty();
    expect(await (await page.request.get('/api/checkpoints')).json()).toEqual([]);
  } finally {
    release();
  }
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  expect(publications).toBe(1);
  const [head] = await (await page.request.get('/api/checkpoints')).json();
  expect(head).toEqual({ itemId: 'fixture-item', source: expect.any(String), generation: 1 });
  const path = `/api/checkpoints/${head.source}/${head.generation}`;
  const saved = await (await page.request.get(path)).json();
  expect(saved).toMatchObject({ source: head.source, generation: 1, cartons: '2', loose: '3' });

  for (const actor of ['otherUser', 'otherTenant']) {
    const other = await playwright.request.newContext({
      baseURL: 'http://127.0.0.1:4173',
      extraHTTPHeaders: { ...fixtureHeaders(actor), 'x-user-id': 'counter', 'x-tenant-id': 'north' },
    });
    try {
      expect((await other.get('/api/item')).status()).toBe(200);
      expect(await (await other.get('/api/checkpoints?userId=counter&tenantId=north')).json()).toEqual([]);
      expect((await other.get(path + '?userId=counter&tenantId=north')).status()).toBe(404);
    } finally {
      await other.dispose();
    }
  }
});

test('H1-C · AC-09 · the production artifact cannot use fixture authentication', async ({ playwright }) => {
  const production = await playwright.request.newContext({
    baseURL: 'http://127.0.0.1:4174', extraHTTPHeaders: fixtureHeaders(),
  });
  try {
    expect((await production.get('/api/checkpoints')).status()).toBe(401);
    expect((await production.get('/api/item')).status()).toBe(401);
  } finally {
    await production.dispose();
  }
  const files = await readdir('dist', { recursive: true, withFileTypes: true });
  for (const file of files.filter(entry => entry.isFile())) {
    const content = await readFile(join(file.parentPath, file.name), 'utf8');
    expect(content).not.toContain('x-spectov-test-session');
    expect(content).not.toContain('authenticateFixture');
  }
});
