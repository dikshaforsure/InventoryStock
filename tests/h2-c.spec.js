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
      const heads = tx.objectStore('heads').getAll();
      const claims = tx.objectStore('claims').getAll();
      tx.oncomplete = () => {
        db.close();
        resolve({ heads: heads.result, claims: claims.result });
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

