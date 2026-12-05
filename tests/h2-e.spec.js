import { expect, test } from '@playwright/test';
import pg from 'pg';
import { once } from 'node:events';
import { createApp } from '../dist/server/app.js';
import { fixtureControlHeaders, fixtureHeaders } from './fixture-auth.mjs';
import { physicalRecovery } from './physical-fixture.mjs';

const save = page => page.getByRole('button', { name: 'Save draft on this device' });
const loose = page => page.getByLabel('Loose units', { exact: true });

function storedHeads(page, addOpaque = false) {
  return page.evaluate(addOpaque => new Promise((resolve, reject) => {
    const request = indexedDB.open('spectov-checkpoints');
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => {
      const database = request.result;
      const tx = database.transaction('heads', addOpaque ? 'readwrite' : 'readonly');
      const heads = tx.objectStore('heads');
      if (addOpaque) heads.add({ schemaVersion: 9, operationId: 'pending-1', payload: ['opaque', 17] },
        ['unrelated-scope', 'opaque-source']);
      const keys = heads.getAllKeys();
      const values = heads.getAll();
      tx.oncomplete = () => { database.close(); resolve([keys.result, values.result]); };
      tx.onabort = () => { database.close(); reject(tx.error); };
    };
  }), addOpaque);
}

async function confirm(page, value) {
  await loose(page).fill(value);
  await loose(page).evaluate(input => input.setSelectionRange(1, 2));
  await save(page).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
}

async function publish(page) {
  const acknowledged = page.waitForResponse(response => response.request().method() === 'PUT' &&
    response.url().endsWith('/api/checkpoints') && response.ok());
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  const { source, generation } = await (await acknowledged).json();
  return { source, generation };
}

test('H2-E restores the second offline generation only after fresh validation and syncs only on request',
  async ({ playwright, baseURL }, info) => {
    const profile = info.outputPath('a');
    const launch = (path, options = {}) => playwright.chromium.launchPersistentContext(path, {
      channel: process.env.H1_BROWSER_CHANNEL, baseURL, extraHTTPHeaders: fixtureHeaders(), ...options,
    });
    let a = await launch(profile);
    let b;
    try {
      const editor = await a.newPage();
      await editor.goto('/');
      await editor.getByLabel('Cartons', { exact: true }).fill('2');
      await confirm(editor, '03');
      const first = await publish(editor);
      await editor.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await a.setOffline(true);
      await confirm(editor, '04');
      const confirmed = await storedHeads(editor, true);

      b = await launch(info.outputPath('b'), { extraHTTPHeaders: fixtureHeaders('b') });
      const other = await b.newPage();
      await other.goto('/');
      await other.getByRole('button', { name: 'Find drafts' }).click();
      await other.getByRole('button', {
        name: `Open synced draft ${first.source.slice(0, 8)} · save ${first.generation}`,
      }).click();
      await expect(loose(other)).toHaveValue('03');

      await a.close();
      a = await launch(profile, { offline: true, extraHTTPHeaders: fixtureHeaders('a', false) });
      const reopened = await a.newPage();
      await reopened.goto('/');
      await expect(reopened.getByRole('alert')).toHaveText(/Saved work is retained/);
      await a.setOffline(false);
      await reopened.reload();
      await expect(reopened.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
      await expect(loose(reopened)).toHaveCount(0);
      expect(await storedHeads(reopened)).toEqual(confirmed);
      await a.setExtraHTTPHeaders(fixtureHeaders());

      const mutations = [];
      reopened.on('request', request => {
        if (request.method() === 'PUT' || request.url().endsWith('/api/item-ack')) mutations.push(request.method());
      });
      await reopened.reload();
      await expect(loose(reopened)).toHaveValue('04');
      await expect(loose(reopened)).toBeFocused();
      expect(await loose(reopened).evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([1, 2]);
      expect(mutations).toEqual([]);
      expect(await storedHeads(reopened)).toEqual(confirmed);
      await expect(loose(other)).toHaveValue('03');
      const listing = await (await other.request.get('/api/checkpoints')).json();
      expect(listing.find(head => head.source === first.source)).toMatchObject(first);
      const second = await publish(reopened);
      expect(second).toEqual({ source: first.source, generation: first.generation + 1 });
      expect(mutations).toEqual(['POST', 'PUT']);
      const saved = await (await other.request.get(`/api/checkpoints/${second.source}/${second.generation}`)).json();
      expect(saved).toMatchObject({ ...second, cartons: '2', loose: '04', parent: null });
    } finally {
      await a.close();
      await b?.close();
    }
  });

test('H2-E changed stocktake, capability or item revision denies recovery and protected checkpoint reads',
  async ({ page }) => {
    await page.goto('/');
    await confirm(page, '05');
    const saved = await publish(page);
    const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const validate = () => page.request.post('/api/recovery-validation', {
      data: { itemId: 'fixture-item', itemVersion: 1 },
    });
    const path = `/api/checkpoints/${saved.source}/${saved.generation}`;
    try {
      for (const [change, restore] of [
        ["UPDATE stocktake_item SET stocktake_open=false WHERE id='fixture-item'",
          "UPDATE stocktake_item SET stocktake_open=true WHERE id='fixture-item'"],
        ["UPDATE count_assignment SET can_count=false WHERE tenant_id='north' AND user_id='counter'",
          "UPDATE count_assignment SET can_count=true WHERE tenant_id='north' AND user_id='counter'"],
        ["UPDATE count_assignment SET assignment_active=false WHERE tenant_id='north' AND user_id='counter'",
          "UPDATE count_assignment SET assignment_active=true WHERE tenant_id='north' AND user_id='counter'"],
        ["UPDATE stocktake_item SET revision=2 WHERE id='fixture-item'",
          "UPDATE stocktake_item SET revision=1 WHERE id='fixture-item'"],
      ]) {
        await db.query(change);
        try {
          expect((await validate()).status()).toBe(403);
          expect((await page.request.get(path)).status()).toBe(404);
          const rows = await (await page.request.get('/api/checkpoints')).json();
          expect(rows.some(row => row.source === saved.source)).toBe(false);
        } finally {
          await db.query(restore);
        }
        expect((await page.request.get(path)).status()).toBe(200);
      }
      expect((await page.request.get('http://127.0.0.1:4174/')).ok()).toBe(true);
      expect((await page.request.post('http://127.0.0.1:4174/api/recovery-validation', {
        data: { itemId: 'fixture-item', itemVersion: 1 },
      })).status()).toBe(401);
    } finally {
      await db.end();
    }
  });

test('H2-E replaced, expired and revoked sessions cannot validate recovery', async ({ request }) => {
  const change = state => request.post('/__fixture/recovery-session', {
    headers: fixtureControlHeaders(), data: { state },
  });
  const validate = headers => request.post('/api/recovery-validation', {
    headers, data: { itemId: 'fixture-item', itemVersion: 1 },
  });
  const original = await (await change('valid')).json();
  expect((await validate(original)).status()).toBe(200);
  const expired = await (await change('expired')).json();
  expect((await validate(original)).status()).toBe(401);
  expect((await validate(expired)).status()).toBe(401);
  const current = await (await change('valid')).json();
  expect((await validate(current)).status()).toBe(200);
  expect((await change('revoked')).status()).toBe(204);
  expect((await validate(current)).status()).toBe(401);
});

test('H2-E a late successful recovery response cannot unlock an invalidated page', async ({ page }) => {
  let received;
  const responseHeld = new Promise(resolve => { received = resolve; });
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route('**/api/recovery-validation', async route => {
    const response = await route.fetch();
    received(response.status());
    await wait;
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto('/');
  expect(await responseHeld).toBe(200);
  await page.evaluate(() => document.dispatchEvent(new Event('freeze')));
  release();
  await expect(page.getByRole('alert')).toHaveText(/Saved work is retained/);
  await expect(loose(page)).toHaveCount(0);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
});

test('H2-E preserves a stale active draft and opens its eligible sibling only while authorized',
  async ({ page, context }) => {
    await page.goto('/');
    await confirm(page, '06');
    const sibling = await page.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open('spectov-checkpoints');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('heads', 'readwrite');
        const store = tx.objectStore('heads');
        const all = store.openCursor();
        const source = crypto.randomUUID();
        all.onsuccess = () => {
          const current = all.result;
          store.add({ ...current.value, source }, [current.key, source]);
          current.update({ ...current.value, itemVersion: 2, loose: '09' });
        };
        tx.oncomplete = () => { db.close(); resolve(source); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }));
    const baseline = await storedHeads(page);
    const picker = () => page.getByRole('button', { name: 'Find drafts' }).click();
    const eligible = () => page.getByRole('button', { name: `Open local draft ${sibling.slice(0, 8)} · save 1` });
    await page.reload();
    await expect(loose(page)).toHaveValue('');
    await picker();
    await eligible().click();
    await expect(loose(page)).toHaveValue('06');
    expect(await storedHeads(page)).toEqual(baseline);

    await page.reload();
    await picker();
    await expect(eligible()).toBeVisible();
    await context.setExtraHTTPHeaders(fixtureHeaders('otherTenant'));
    await eligible().click();
    await expect(page.getByRole('alert')).toHaveText(/Saved work is retained/);
    await expect(loose(page)).toHaveCount(0);
    expect(await storedHeads(page)).toEqual(baseline);
  });

test('H2-E a protected picker denial after validation locks the live editor', async ({ page }) => {
  await page.goto('/');
  await confirm(page, '06');
  const baseline = await storedHeads(page);
  await page.route('**/api/checkpoints', route => route.fulfill({ status: 403 }));
  const validation = page.waitForResponse(response =>
    response.url().endsWith('/api/recovery-validation') && response.ok());
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await validation;
  await expect(page.getByRole('alert')).toHaveText(/Saved work is retained/);
  await expect(page.getByRole('list', { name: 'Drafts' })).toHaveCount(0);
  expect(await storedHeads(page)).toEqual(baseline);
});

test('H2-E physical-style item route releases data only after the fresh exchange', async () => {
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const principal = { tenantId: 'north', userId: 'counter', authenticatedAt: Date.now() };
  const authenticate = request => request.get('x-enrolled-fixture') === 'dedicated' ? principal : null;
  const recovery = physicalRecovery(request => request.get('x-recovery-fixture') === 'fresh' ? principal : null);
  let verified = true;
  let holdItem;
  let receivedItem;
  const observedPool = {
    async query(...args) {
      const result = await db.query(...args);
      if (holdItem) {
        receivedItem();
        await holdItem;
      }
      return result;
    },
  };
  const server = createApp(observedPool, authenticate, () => true, recovery.reauthenticate, recovery.beginRecovery,
    async () => verified).listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const enrolled = { 'x-enrolled-fixture': 'dedicated', 'x-recovery-fixture': 'fresh' };
    const call = (path, headers = enrolled, method = 'GET') => fetch(origin + path, { headers, method });
    const exchange = headers => call('/api/recovery-exchange', headers, 'POST');
    const before = await call('/api/item');
    expect(before.status).toBe(428);
    expect(await before.text()).not.toMatch(/Training cones|stocktake|qualified/);
    expect((await exchange({ 'x-enrolled-fixture': 'dedicated' })).status).toBe(403);
    verified = false;
    expect((await exchange(enrolled)).status).toBe(403);
    verified = true;

    let release;
    holdItem = new Promise(resolve => { release = resolve; });
    const held = new Promise(resolve => { receivedItem = resolve; });
    const pending = exchange(enrolled);
    await held;
    verified = false;
    release();
    const denied = await pending;
    holdItem = undefined;
    expect(denied.status).toBe(403);
    expect(await denied.text()).not.toMatch(/Training cones|lease|recoveryKey/);
    verified = true;

    const accepted = await exchange(enrolled);
    expect(accepted.status).toBe(200);
    const { recoveryKey, ...item } = await accepted.json();
    expect(item).toMatchObject({ id: 'fixture-item', item: 'Training cones', lease: { qualified: true } });
    expect(typeof recoveryKey).toBe('string');
    const current = { ...enrolled, 'x-spectov-recovery-key': recoveryKey };
    expect((await call('/api/item', current)).status).toBe(200);

    // A new execution retains only the provisioning credentials.
    expect((await call('/api/item')).status).toBe(428);
    expect((await exchange(enrolled)).status).toBe(403);
    expect((await call('/api/checkpoints')).status).toBe(401);
    verified = false;
    expect((await call('/api/item', current)).status).toBe(401);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await db.end();
  }
});
