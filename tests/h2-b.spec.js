import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixtureHeaders } from './fixture-auth.mjs';

const key = JSON.stringify([JSON.stringify(['north', 'counter']), 'fixture-item']);
const active = {
  schemaVersion: 1, itemId: 'fixture-item', itemVersion: 1,
  source: '10000000-0000-4000-8000-000000000000', generation: 3, parent: null,
  mode: 'cartons', cartons: '02', loose: '003', focus: { field: 'loose', start: 1, end: 3 },
};
const archive = { ...active, source: '20000000-0000-4000-8000-000000000000', generation: 2, loose: '007' };
const incompatible = {
  ...active, schemaVersion: 2, source: '30000000-0000-4000-8000-000000000000',
  futurePayload: { originalOperationId: 'fixture-pending', inputs: ['0008', ''] },
};

async function inspectCheckpoints(context, baseURL) {
  const page = await context.newPage();
  await page.route('**/checkpoint-probe', route => route.fulfill({ contentType: 'text/html', body: '<title>Probe</title>' }));
  await page.goto(new URL('/checkpoint-probe', baseURL).href);
  return page;
}

async function storedBytes(page, seed = [], overwrite = false) {
  return page.evaluate(({ seed, overwrite }) => new Promise((resolve, reject) => {
    const open = indexedDB.open('spectov-checkpoints');
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => open.result.createObjectStore('heads');
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('heads', seed.length ? 'readwrite' : 'readonly');
      const store = tx.objectStore('heads');
      for (const [key, value] of seed) {
      if (overwrite) store.put(value, key);
      else store.add(value, key);
    }
      const keys = store.getAllKeys();
      const values = store.getAll();
      tx.oncomplete = () => {
        db.close();
        resolve(keys.result.map((key, index) => [JSON.stringify(key), JSON.stringify(values.result[index])]));
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), { seed, overwrite });
}

test('H2-B · committed v1 checkpoints and incompatible bytes survive write faults, upgrade interruption and browser crash', async ({
  playwright, baseURL,
}, testInfo) => {
  const profile = testInfo.outputPath('persistent-profile');
  // After the crash below, Edge may restore the crashed session's tabs, including an editor this test
  // closed. A restored editor is a live second tab that owns the draft and leaves this tab read-only.
  // Files in place of the session folders keep Edge from recording tabs to restore. IndexedDB and the
  // rest of the profile are unchanged.
  mkdirSync(join(profile, 'Default'), { recursive: true });
  for (const folder of ['Sessions', 'Sessions_Encrypted']) writeFileSync(join(profile, 'Default', folder), '');
  const launch = () => playwright.chromium.launchPersistentContext(profile, {
    channel: process.env.H1_BROWSER_CHANNEL || undefined, headless: true, baseURL,
    extraHTTPHeaders: fixtureHeaders(),
  });
  let context = await launch();
  try {
    const probe = await inspectCheckpoints(context, baseURL);
    const seeded = await storedBytes(probe, [[key, active], [[key, archive.source], archive],
      [[key, incompatible.source], incompatible]]);
    expect(seeded).toHaveLength(3);

    const editor = await context.newPage();
    await editor.addInitScript(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        if (this.name !== 'heads' || this.transaction.db.name !== 'spectov-checkpoints') {
          return put.call(this, value, key);
        }
        window.checkpointReached = true;
        window.checkpointDurability = this.transaction.durability;
        if (window.checkpointFault === 'quota') throw new DOMException('Fixture storage full', 'QuotaExceededError');
        const request = put.call(this, value, key);
        request.addEventListener('success', () => {
          if (window.checkpointFault === 'abort') this.transaction.abort();
          const hold = () => {
            if (window.checkpointFault === 'hold') this.get(key).onsuccess = hold;
          };
          hold();
        });
        return request;
      };
    });
    await editor.goto('/');
    const loose = editor.getByLabel('Loose units', { exact: true });
    const save = editor.getByRole('button', { name: 'Save draft on this device' });
    const saveStatus = editor.getByRole('status', { name: 'Device save' });
    await expect(loose).toHaveValue('003');
    await editor.getByRole('button', { name: 'Find drafts' }).click();
    await expect(editor.getByRole('button', { name: 'Open local draft 20000000 · save 2' })).toBeVisible();
    await expect(editor.getByText('Some drafts need a compatible version', { exact: false })).toBeVisible();

    for (const [fault, input] of [['quota', '05'], ['abort', '06']]) {
      await editor.evaluate(fault => { window.checkpointFault = fault; }, fault);
      await loose.fill(input);
      await save.click();
      await expect(saveStatus).toContainText('Could not save');
      await expect(loose).toHaveValue(input);
      expect(await storedBytes(probe)).toEqual(seeded);
    }

    await loose.fill('004');
    await loose.evaluate(input => input.setSelectionRange(1, 3));
    await editor.evaluate(() => {
      window.checkpointReached = false;
      window.checkpointFault = 'hold';
    });
    await save.click();
    await editor.waitForFunction(() => window.checkpointReached);
    await expect(save).toBeDisabled();
    await expect(saveStatus).toBeEmpty();
    expect(await editor.evaluate(() => window.checkpointDurability)).toBe('strict');
    await editor.evaluate(() => { window.checkpointFault = undefined; });
    await expect(saveStatus).toHaveText('Saved on this device');
    const confirmed = await storedBytes(probe);
    expect(confirmed[0][0]).toBe(JSON.stringify(key));
    expect(JSON.parse(confirmed[0][1])).toEqual({ ...active, loose: '004', generation: 4 });
    expect(confirmed.slice(1)).toEqual(seeded.slice(1));

    await editor.close();
    await probe.evaluate(() => {
      const upgrade = indexedDB.open('spectov-checkpoints', 3);
      upgrade.onupgradeneeded = () => {
        const store = upgrade.transaction.objectStore('heads');
        store.clear().onsuccess = () => {
          const hold = () => {
            window.checkpointUpgradePending = true;
            store.count().onsuccess = hold;
          };
          hold();
        };
      };
    });
    await probe.waitForFunction(() => window.checkpointUpgradePending === true);
    const cdp = await context.newCDPSession(probe);
    const closed = context.waitForEvent('close');
    await cdp.send('Browser.crash').catch(() => {});
    await closed;

    context = await launch();
    const reopened = await inspectCheckpoints(context, baseURL);
    expect(await storedBytes(reopened)).toEqual(confirmed);
    const restored = await context.newPage();
    await context.setOffline(true);
    await restored.goto('/');
    await expect(restored.getByRole('alert')).toContainText('Saved work is retained');
    await expect(restored.getByLabel('Loose units', { exact: true })).toHaveCount(0);
    expect(await storedBytes(reopened)).toEqual(confirmed);
    await context.setOffline(false);
    await restored.reload();
    await expect(restored.getByLabel('Loose units', { exact: true })).toHaveValue('004');
    await expect(restored.getByLabel('Loose units', { exact: true })).toBeFocused();
    expect(await restored.getByLabel('Loose units', { exact: true }).evaluate(input =>
      [input.selectionStart, input.selectionEnd])).toEqual([1, 3]);
    await restored.getByRole('button', { name: 'Find drafts' }).click();
    await restored.getByRole('button', { name: 'Open local draft 20000000 · save 2' }).click();
    await expect(restored.getByLabel('Loose units', { exact: true })).toHaveValue('007');
    expect(await storedBytes(reopened)).toEqual([
      [JSON.stringify(key), confirmed[1][1]],
      [JSON.stringify([key, active.source]), confirmed[0][1]],
      confirmed[2],
    ]);
  } finally {
    await context.close();
  }
});

test('H2-B · invalid archives are hidden and a rejected selection preserves every record', async ({
  page, context, baseURL,
}) => {
  const probe = await inspectCheckpoints(context, baseURL);
  const archiveKey = [key, archive.source];
  const wrongItem = { ...archive, source: '40000000-0000-4000-8000-000000000000', itemId: 'another-item' };
  const wrongKey = { ...archive, source: '50000000-0000-4000-8000-000000000000' };
  const malformed = { ...archive, source: '70000000-0000-4000-8000-000000000000', loose: 7 };
  await storedBytes(probe, [
    [key, active], [archiveKey, archive], [[key, wrongItem.source], wrongItem],
    [[key, '60000000-0000-4000-8000-000000000000'], wrongKey], [[key, malformed.source], malformed],
  ]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Find drafts' }).click();
  const choice = page.getByRole('button', { name: 'Open local draft 20000000 · save 2' });
  await expect(choice).toBeVisible();
  await expect(page.getByRole('button', { name: /Open local draft/ })).toHaveCount(1);
  await expect(page.getByText('Some drafts need a compatible version', { exact: false })).toBeVisible();

  for (const patch of [
    { itemId: wrongItem.itemId },
    { generation: archive.generation + 1 },
    { source: wrongKey.source },
    { loose: malformed.loose },
  ]) {
    const before = await storedBytes(probe, [[archiveKey, { ...archive, ...patch }]], true);
    await choice.click();
    await expect(page.getByText('Could not open that draft.', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue(active.loose);
    expect(await storedBytes(probe)).toEqual(before);
  }
});

test('H2-B · archive collision leaves the existing active and archived records intact', async ({
  page, context, baseURL,
}) => {
  const probe = await inspectCheckpoints(context, baseURL);
  const before = await storedBytes(probe, [
    [key, active], [[key, active.source], { ...active, loose: '001', generation: 1 }],
    [[key, archive.source], archive],
  ]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Find drafts' }).click();
  await page.getByRole('button', { name: 'Open local draft 20000000 · save 2' }).click();
  await expect(page.getByText('Could not open that draft.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue(active.loose);
  expect(await storedBytes(probe)).toEqual(before);
});

test('H2-B · an unsupported active record prompts for a compatible update and is retained', async ({
  page, context, baseURL,
}) => {
  const probe = await inspectCheckpoints(context, baseURL);
  const before = await storedBytes(probe, [[key, incompatible]]);
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(
    'Update InventoryStocks to a compatible version to open this draft. It is still saved on this device.');
  await expect(page.getByRole('button', { name: 'Save draft on this device' })).toHaveCount(0);
  expect(await storedBytes(probe)).toEqual(before);
});

test('H2-B · a malformed active record is retained and a legacy v1 record still opens', async ({
  page, context, baseURL,
}) => {
  const probe = await inspectCheckpoints(context, baseURL);
  const before = await storedBytes(probe, [[key, { ...active, mode: 'invalid' }]]);
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
  await expect(page.getByRole('button', { name: 'Save draft on this device' })).toHaveCount(0);
  expect(await storedBytes(probe)).toEqual(before);

  const legacy = { ...active };
  delete legacy.parent;
  const restored = await storedBytes(probe, [[key, legacy]], true);
  await page.reload();
  await expect(page.getByLabel('Loose units', { exact: true })).toHaveValue('003');
  expect(await storedBytes(probe)).toEqual(restored);
});
