import { expect, test } from '@playwright/test';
import { fixtureHeaders } from './fixture-auth.mjs';

const key = JSON.stringify([JSON.stringify(['north', 'counter']), 'fixture-item']);
const head = {
  schemaVersion: 1, itemId: 'fixture-item', itemVersion: 1,
  source: '11111111-1111-4111-8111-111111111111', generation: 1, parent: null,
  mode: 'cartons', cartons: '2', loose: '3', focus: null,
};
const archived = { ...head, source: '22222222-2222-4222-8222-222222222222', loose: '9' };
const save = page => page.getByRole('button', { name: 'Save draft on this device' });
const loose = page => page.getByLabel('Loose units', { exact: true });
const status = page => page.getByRole('status', { name: 'Device save' });
const takeover = page => page.getByRole('button', { name: 'Take ownership' });

async function probe(context, baseURL, { archive = false } = {}) {
  const page = await context.newPage();
  await page.route('**/claim-probe', route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Checkpoint probe</title>' }));
  await page.goto(new URL('/claim-probe', baseURL).href);
  await page.evaluate(({ key, head, archived, archive }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('heads');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('heads', 'readwrite');
      tx.objectStore('heads').add(head, key);
      if (archive) tx.objectStore('heads').add(archived, [key, archived.source]);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { key, head, archived, archive });
  return page;
}

async function snapshot(probe) {
  return probe.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(['heads', 'claims']);
      const store = tx.objectStore('heads');
      const keys = store.getAllKeys();
      const heads = store.getAll();
      const claims = tx.objectStore('claims').getAll();
      tx.oncomplete = () => {
        db.close();
        resolve({
          heads: heads.result.filter((_, i) => !Array.isArray(keys.result[i][1])),
          claims: claims.result,
        });
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

async function openOwner(page) {
  await page.goto('/');
  await expect(save(page)).toBeEnabled();
}

async function openDuplicate(context, baseURL) {
  const page = await context.newPage();
  await page.goto(baseURL);
  await expect(takeover(page)).toBeEnabled();
  await expect(loose(page)).toHaveAttribute('readonly', '');
  return page;
}

test('H2-C · a duplicate can fork and advance without changing the original head', async ({
  page, context, baseURL,
}) => {
  const inspector = await probe(context, baseURL);
  await openOwner(page);
  const duplicate = await openDuplicate(context, baseURL);
  await duplicate.getByRole('button', { name: 'Save as a separate draft' }).click();
  await expect(status(duplicate)).toHaveText('Saved on this device');
  await expect(save(duplicate)).toBeEnabled();
  await loose(duplicate).fill('08');
  await save(duplicate).click();
  await expect(status(duplicate)).toHaveText('Saved on this device');
  await loose(page).fill('04');
  await save(page).click();
  await expect(status(page)).toHaveText('Saved on this device');
  const values = await snapshot(inspector);
  expect(values.heads).toEqual([
    expect.objectContaining({ source: head.source, generation: 2, loose: '04' }),
    expect.objectContaining({ generation: 2, loose: '08', parent: { source: head.source, generation: 1 } }),
  ]);
  expect(values.heads[1].source).not.toBe(head.source);
  expect(new Set(values.claims.map(claim => claim.token)).size).toBe(2);
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const parentPath = '/api/checkpoints/' + head.source + '/1';
  expect((await duplicate.request.get(parentPath)).status()).toBe(404);

  await duplicate.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(duplicate.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const child = values.heads[1].source;
  expect(await (await duplicate.request.get(parentPath)).json()).toMatchObject(head);
  expect(await (await duplicate.request.get('/api/checkpoints/' + child + '/2')).json()).toMatchObject({
    loose: '08', parent: { source: head.source, generation: 1 },
  });
  const receiptResponse = await duplicate.request.post('/api/item-ack', {
    data: { itemId: head.itemId, itemVersion: head.itemVersion },
  });
  expect(receiptResponse.ok()).toBe(true);
  const { receipt } = await receiptResponse.json();
  const publishParent = checkpoint => duplicate.request.put('/api/checkpoints', {
    data: { checkpoint, receipt, historyOnly: true },
  });
  expect((await publishParent(head)).status()).toBe(200);
  expect((await publishParent({ ...head, loose: '99' })).status()).toBe(409);
  expect(await (await duplicate.request.get(parentPath)).json()).toMatchObject(head);
  const published = await (await duplicate.request.get('/api/checkpoints')).json();
  expect(published).toEqual(expect.arrayContaining([
    expect.objectContaining({ source: head.source, generation: 2 }),
    expect.objectContaining({ source: child, generation: 2 }),
  ]));
});

test('H2-C · takeover fences stale save and archive activation and wake becomes read-only', async ({
  page, context, baseURL,
}) => {
  const inspector = await probe(context, baseURL, { archive: true });
  await openOwner(page);
  const oldArchive = page.getByRole('button', { name: 'Open local draft 22222222 · save 1' });
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await expect(oldArchive).toBeEnabled();
  const duplicate = await openDuplicate(context, baseURL);
  // Keep focus changes from revalidating the old tab before the transactional check.
  await page.evaluate(() => {
    window.addEventListener('focus', event => event.stopImmediatePropagation(), { capture: true });
    document.addEventListener('visibilitychange', event => event.stopImmediatePropagation(), { capture: true });
  });
  const epoch = (await snapshot(inspector)).claims[0].epoch;
  await takeover(duplicate).click();
  await expect(save(duplicate)).toBeEnabled();
  const transferred = await snapshot(inspector);
  expect(transferred.claims[0].epoch).toBe(epoch + 1);
  await oldArchive.evaluate(button => button.click());
  await expect(page.getByText('Could not open that draft.', { exact: true })).toBeVisible();
  expect(await snapshot(inspector)).toEqual(transferred);
  await loose(page).fill('05');
  await save(page).evaluate(button => button.click());
  await expect(status(page)).toContainText('Could not save');
  await expect(loose(page)).toHaveValue('05');
  await expect(loose(page)).toHaveAttribute('readonly', '');
  expect(await snapshot(inspector)).toEqual(transferred);

  const waiting = await openDuplicate(context, baseURL);
  await takeover(waiting).click();
  await expect(save(waiting)).toBeEnabled();
  await loose(waiting).fill('07');
  await save(waiting).click();
  await expect(status(waiting)).toHaveText('Saved on this device');
  const ownerState = await snapshot(inspector);
  await page.getByRole('button', { name: 'Save as a separate draft' }).evaluate(button => button.click());
  await expect(status(page)).toHaveText('Saved on this device');
  const forked = await snapshot(inspector);
  expect(forked.heads).toHaveLength(3);
  const ownerHead = ownerState.heads.find(record => record.source === head.source);
  expect(ownerHead).toMatchObject({ generation: 2, loose: '07' });
  expect(forked.heads.find(record => record.source === head.source)).toEqual(ownerHead);
  expect(forked.heads.find(record => record.source === archived.source)).toEqual(archived);
  expect(forked.claims[0]).toEqual(ownerState.claims[0]);
  const fork = forked.heads.find(record => record.parent?.source === head.source);
  expect(fork).toMatchObject({
    loose: '05', generation: 1, parent: { source: head.source, generation: 1 },
  });
  expect([head.source, archived.source]).not.toContain(fork.source);
  await duplicate.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(loose(duplicate)).toHaveAttribute('readonly', '');
});

test('H2-C · a save that commits before takeover becomes the new owner’s head', async ({
  page, context, baseURL,
}) => {
  const inspector = await probe(context, baseURL);
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (this.name === 'heads' && window.holdOwnerSave) {
        const hold = () => {
          window.ownerPutReached = true;
          if (window.holdOwnerSave) this.get(key).onsuccess = hold;
        };
        request.addEventListener('success', hold);
      }
      return request;
    };
  });
  await openOwner(page);
  const duplicate = await openDuplicate(context, baseURL);
  await loose(page).fill('006');
  await page.evaluate(() => { window.holdOwnerSave = true; });
  await save(page).evaluate(button => button.click());
  await page.waitForFunction(() => window.ownerPutReached);
  await takeover(duplicate).evaluate(button => button.click());
  await expect(takeover(duplicate)).toBeDisabled();
  await page.evaluate(() => { window.holdOwnerSave = false; });
  await expect(save(duplicate)).toBeEnabled();
  await expect(loose(duplicate)).toHaveValue('006');
  expect((await snapshot(inspector)).heads).toEqual([
    expect.objectContaining({ source: head.source, generation: 2, loose: '006' }),
  ]);
});

test('H2-C · an editor without ownership support remains read-only', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: fixtureHeaders() });
  try {
    await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    const inspector = await probe(context, baseURL);
    const page = await context.newPage();
    await page.goto(baseURL);
    await expect(loose(page)).toHaveValue('3');
    await expect(loose(page)).toHaveAttribute('readonly', '');
    await expect(save(page)).toBeDisabled();
    expect(await snapshot(inspector)).toEqual({ heads: [head], claims: [] });
  } finally {
    await context.close();
  }
});


test('H2-C · takeover and publication dispatch are ordered by the same lock', async ({
  page, context, baseURL,
}) => {
  await probe(context, baseURL);
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await original(input, init);
      if (input === '/api/item-ack') window.holdPublicationCheck = true;
      return response;
    };
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (key) {
      const request = get.call(this, key);
      if (this.name === 'claims' && this.transaction.mode === 'readonly' && window.holdPublicationCheck) {
        const hold = () => {
          window.publicationCheckReached = true;
          if (window.holdPublicationCheck) get.call(this, key).onsuccess = hold;
        };
        request.addEventListener('success', hold);
      }
      return request;
    };
  });
  await openOwner(page);
  const duplicate = await openDuplicate(context, baseURL);
  const put = page.waitForRequest(request => request.method() === 'PUT' && request.url().endsWith('/api/checkpoints'));
  await page.getByRole('button', { name: 'Sync saved draft' }).evaluate(button => button.click());
  await page.waitForFunction(() => window.publicationCheckReached);
  const held = await page.evaluate(async () => (await navigator.locks.query()).held.map(lock => lock.name));
  expect(held).toContain('spectov-publication-' + key);
  await takeover(duplicate).evaluate(button => button.click());
  await duplicate.waitForFunction(async name =>
    (await navigator.locks.query()).pending.some(lock => lock.name === name), 'spectov-publication-' + key);
  await expect(save(duplicate)).toBeDisabled();
  await page.evaluate(() => { window.holdPublicationCheck = false; });
  await put;
  await expect(save(duplicate)).toBeEnabled();

  // Switch ownership before the next publisher has its item receipt.
  const next = await openDuplicate(context, baseURL);
  let release;
  const heldReceipt = new Promise(resolve => { release = resolve; });
  await duplicate.route('**/api/item-ack', async route => {
    await heldReceipt;
    await route.continue();
  });
  let putsAfterTakeover = 0;
  duplicate.on('request', request => {
    if (request.method() === 'PUT' && request.url().endsWith('/api/checkpoints')) putsAfterTakeover++;
  });
  const ack = duplicate.waitForRequest('**/api/item-ack');
  await duplicate.getByRole('button', { name: 'Sync saved draft' }).evaluate(button => button.click());
  await ack;
  try {
    await takeover(next).evaluate(button => button.click());
    await expect(save(next)).toBeEnabled();
  } finally {
    release();
  }
  await expect(duplicate.getByRole('status', { name: 'Device sync' })).toContainText('Could not sync');
  expect(putsAfterTakeover).toBe(0);
});
