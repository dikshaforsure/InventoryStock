import { test, expect } from '@playwright/test';
import pg from 'pg';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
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
    generation: 1, mode: 'cartons', parent: null,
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
    const withoutReceipt = await page.request.put('/api/checkpoints', { data: {
      checkpoint: {
        schemaVersion: 1, itemId: 'fixture-item', itemVersion: 1, source: randomUUID(),
        generation: 1, mode: 'cartons', cartons: '2', loose: '3', parent: null, focus: null,
      },
      receipt: randomUUID(),
    } });
    expect(withoutReceipt.status()).toBe(409);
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

  await expectPrivateHeads(playwright, [head]);
});

async function expectPrivateHeads(playwright, heads) {
  for (const actor of ['otherUser', 'otherTenant']) {
    const other = await playwright.request.newContext({
      baseURL: 'http://127.0.0.1:4173',
      extraHTTPHeaders: { ...fixtureHeaders(actor), 'x-user-id': 'counter', 'x-tenant-id': 'north' },
    });
    try {
      expect((await other.get('/api/item')).status()).toBe(200);
      expect(await (await other.get('/api/checkpoints?userId=counter&tenantId=north')).json()).toEqual([]);
      for (const head of heads) {
        const path = `/api/checkpoints/${head.source}/${head.generation}?userId=counter&tenantId=north`;
        expect((await other.get(path)).status()).toBe(404);
      }
    } finally {
      await other.dispose();
    }
  }
}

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

function cartonsInput(page) {
  return page.getByLabel('Cartons', { exact: true });
}

function looseInput(page) {
  return page.getByLabel('Loose units', { exact: true });
}

async function saveLocal(page) {
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}

async function syncLocal(page) {
  const published = page.waitForResponse(response =>
    response.url().endsWith('/api/checkpoints') && response.request().method() === 'PUT' && response.ok());
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  return (await published).json();
}

async function openSynced(page, ref) {
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await page.getByRole('button', { name: `Open synced draft ${ref.source.slice(0, 8)} · save ${ref.generation}` }).click();
}

async function readSynced(page, ref) {
  const response = await page.request.get(`/api/checkpoints/${ref.source}/${ref.generation}`);
  expect(response.status()).toBe(200);
  return response.json();
}

test('H1-D · AC-04/06/13 · restore an exact parent and advance two independent sources', async ({ page: a, browser }) => {
  const bProfile = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', extraHTTPHeaders: fixtureHeaders() });
  try {
    const b = await bProfile.newPage();
    await a.goto('/');
    await cartonsInput(a).fill('02');
    await a.getByLabel('Calculator mode', { exact: true }).selectOption('units');
    await looseInput(a).fill('003');
    await looseInput(a).evaluate(input => input.setSelectionRange(1, 2));
    await saveLocal(a);
    const parent = await syncLocal(a);

    await b.goto('/');
    await openSynced(b, parent);
    await expect(b.getByRole('heading', { name: 'Training cones' })).toBeVisible();
    await expect(b.getByLabel('Calculator mode', { exact: true })).toHaveValue('units');
    await expect(looseInput(b)).toHaveValue('003');
    await expect(looseInput(b)).toBeFocused();
    expect(await looseInput(b).evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([1, 2]);
    await saveLocal(b);
    const child = await syncLocal(b);
    expect(child.source).not.toBe(parent.source);
    expect(child.generation).toBe(1);
    expect(await readSynced(b, child)).toMatchObject({
      parent, mode: 'units', cartons: '02', loose: '003', focus: { field: 'loose', start: 1, end: 2 },
    });

    await looseInput(a).fill('5');
    await saveLocal(a);
    const aHead = await syncLocal(a);
    await looseInput(b).fill('6');
    await saveLocal(b);
    const bHead = await syncLocal(b);
    expect(aHead).toEqual({ source: parent.source, generation: 2 });
    expect(bHead).toEqual({ source: child.source, generation: 2 });
    const heads = await (await b.request.get('/api/checkpoints')).json();
    expect(heads).toEqual(expect.arrayContaining([
      { ...aHead, itemId: 'fixture-item' }, { ...bHead, itemId: 'fixture-item' },
    ]));
    expect(await readSynced(b, aHead)).toMatchObject({ loose: '5', parent: null });
    expect(await readSynced(b, bHead)).toMatchObject({ loose: '6', parent });
    const original = await readSynced(b, parent);
    expect(original).toMatchObject({ loose: '003', parent: null });
    const itemAck = await a.request.post('/api/item-ack', {
      data: { itemId: original.itemId, itemVersion: original.itemVersion },
    });
    expect(itemAck.status()).toBe(200);
    const { receipt } = await itemAck.json();
    const replay = await a.request.put('/api/checkpoints', { data: { checkpoint: original, receipt } });
    expect(replay.status()).toBe(409);
    expect(await readSynced(a, aHead)).toMatchObject({ loose: '5' });
  } finally {
    await bProfile.close();
  }
});

test('H1-E and H1-01 · AC-02/04/06/09/13 · offline handoff leaves official quantity and Record events untouched', async ({
  page: a, browser, playwright,
}) => {
  const bProfile = await browser.newContext({
    baseURL: 'http://127.0.0.1:4173', extraHTTPHeaders: fixtureHeaders(),
  });
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const b = await bProfile.newPage();
    await a.goto('/');
    await expect(a.getByRole('heading', { name: 'Training cones' })).toBeVisible();
    await expect(a.getByLabel('Preview')).toBeEmpty();
    await cartonsInput(a).fill('0');
    await expect(a.getByLabel('Preview')).toHaveText('0');
    await expect(a.getByLabel('Official quantity')).toBeEmpty();

    await cartonsInput(a).fill('2');
    await looseInput(a).fill('3');
    await expect(a.getByLabel('Preview')).toHaveText('27');
    await saveLocal(a);
    const parent = await syncLocal(a);
    expect(parent.generation).toBe(1);

    const catalogChange = await pool.query("UPDATE catalog_item SET pack_size = 20 WHERE id = 'training-cones'");
    expect(catalogChange.rowCount).toBe(1);
    await a.context().setOffline(true);
    await looseInput(a).fill('04');
    await expect(a.getByLabel('Preview')).toHaveText('28');
    await saveLocal(a);
    await a.getByRole('button', { name: 'Sync saved draft' }).click();
    await expect(a.getByRole('status', { name: 'Device sync' })).toHaveText(
      'Could not sync this draft. It is saved on this device.',
    );

    await b.goto('/');
    await expect(b.getByText('Expected quantity 30 · 12 units per carton')).toBeVisible();
    await expect(b.getByLabel('Preview')).toBeEmpty();
    await openSynced(b, parent);
    await expect(b.getByRole('heading', { name: 'Training cones' })).toBeVisible();
    await expect(cartonsInput(b)).toHaveValue('2');
    await expect(looseInput(b)).toHaveValue('3');
    await expect(looseInput(b)).toBeFocused();
    await expect(b.getByLabel('Preview')).toHaveText('27');
    await looseInput(b).fill('4');
    await expect(b.getByLabel('Preview')).toHaveText('28');
    await saveLocal(b);
    const child = await syncLocal(b);
    expect(child.source).not.toBe(parent.source);
    expect(child.generation).toBe(1);
    expect(await readSynced(b, child)).toMatchObject({ parent, cartons: '2', loose: '4' });
    await expect(looseInput(a)).toHaveValue('04');

    const whileDisconnected = await (await b.request.get('/api/checkpoints')).json();
    expect(whileDisconnected.filter(head => head.source === parent.source)).toEqual([
      { ...parent, itemId: 'fixture-item' },
    ]);
    expect(await readSynced(b, parent)).toMatchObject({ cartons: '2', loose: '3' });
    const unpublished = await b.request.get(`/api/checkpoints/${parent.source}/2`);
    expect(unpublished.status()).toBe(404);

    await a.context().setOffline(false);
    const aHead = await syncLocal(a);
    expect(aHead).toEqual({ source: parent.source, generation: 2 });
    const finalHeads = await (await b.request.get('/api/checkpoints')).json();
    expect(finalHeads.filter(head => [parent.source, child.source].includes(head.source))).toEqual(
      expect.arrayContaining([{ ...aHead, itemId: 'fixture-item' }, { ...child, itemId: 'fixture-item' }]),
    );
    expect(await readSynced(b, aHead)).toMatchObject({ cartons: '2', loose: '04', parent: null });
    expect(await readSynced(b, child)).toMatchObject({ cartons: '2', loose: '4', parent });
    await expectPrivateHeads(playwright, [aHead, child]);
    await expect(a.getByLabel('Official quantity')).toBeEmpty();
    await expect(b.getByLabel('Official quantity')).toBeEmpty();

    const { rows } = await pool.query(`
      SELECT item.official_quantity, item.frozen_pack_size, catalog.pack_size AS catalog_pack_size,
             (SELECT count(*)::integer FROM record_event) AS record_events
      FROM stocktake_item AS item JOIN catalog_item AS catalog ON catalog.id = item.catalog_item_id
      WHERE item.id = 'fixture-item'
    `);
    expect(rows).toEqual([{
      official_quantity: null, frozen_pack_size: 12, catalog_pack_size: 20, record_events: 0,
    }]);
  } finally {
    await bProfile.close();
    await pool.end();
  }
});
