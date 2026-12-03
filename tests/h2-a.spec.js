import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createApp } from '../dist/server/app.js';
import { fixtureHeaders } from './fixture-auth.mjs';

const compiledWorker = new URL('../dist/client/shell-worker.js', import.meta.url);
const reminder = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';

async function shellInventory(page) {
  return page.evaluate(async () => {
    const names = (await caches.keys()).filter(name => name.startsWith('spectov-shell-'));
    return Promise.all(names.map(async name => ({
      name,
      paths: (await (await caches.open(name)).keys()).map(request => {
        const url = new URL(request.url);
        return url.origin === location.origin ? url.pathname + url.search : request.url;
      }).sort(),
    })));
  });
}

test('H2-A · warm shell caches only compiled static files, cold profile requires connectivity', async ({
  page, browser, baseURL,
}) => {
  const worker = await readFile(compiledWorker, 'utf8');
  const manifest = JSON.parse(worker.split('\n')[1].slice('const manifest = '.length, -1));
  const paths = manifest.map(([path]) => path).sort();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Training cones' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.getByLabel('Loose units').fill('3');
  await page.getByRole('button', { name: 'Save draft on this device' }).click();
  await expect(page.getByRole('status', { name: 'Device save' })).toHaveText('Saved on this device');
  await page.getByRole('button', { name: 'Sync saved draft' }).click();
  await expect(page.getByRole('status', { name: 'Device sync' })).toHaveText('Synced and available on other devices');
  const readPrivate = await page.evaluate(async () => {
    const response = await fetch('/api/checkpoints');
    const [head] = await response.json();
    const detail = await fetch('/api/checkpoints/' + head.source + '/' + head.generation);
    return detail.ok;
  });
  expect(readPrivate).toBe(true);

  expect(await shellInventory(page)).toEqual([{ name: expect.stringMatching(/^spectov-shell-[a-f0-9]{64}$/), paths }]);
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText(reminder);
  await expect(page.getByRole('heading', { name: 'Training cones' })).toHaveCount(0);
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  expect(await page.evaluate(() => fetch('/api/item').then(() => true, () => false))).toBe(false);
  expect(await shellInventory(page)).toEqual([{ name: expect.any(String), paths }]);

  const cold = await browser.newContext({ offline: true, extraHTTPHeaders: fixtureHeaders() });
  try {
    const newPage = await cold.newPage();
    await expect(newPage.goto(baseURL)).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
    await cold.setOffline(false);
    await newPage.goto(baseURL);
    await expect(newPage.getByRole('heading', { name: 'Training cones' })).toBeVisible();
  } finally {
    await cold.close();
  }
});

test('H2-A · corrupt update preserves the complete shell and valid update waits for old clients', async ({ page, context }) => {
  const worker = await readFile(compiledWorker, 'utf8');
  const manifest = JSON.parse(worker.split('\n')[1].slice('const manifest = '.length, -1));
  const [scriptAsset] = manifest.find(([path]) => path.endsWith('.js'));
  expect(scriptAsset).toBeTruthy();
  const nextWorker = worker.replace(/const version = "[a-f0-9]{64}";/, 'const version = "' + '1'.repeat(64) + '";');
  let updating = false;
  let corrupt = true;
  const app = createApp(null);
  const server = createServer((req, res) => {
    if (updating && req.url === '/shell-worker.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      return res.end(nextWorker);
    }
    if (updating && corrupt && req.url === scriptAsset) {
      res.writeHead(200, { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' });
      return res.end('/* mismatched build */');
    }
    app(req, res);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;

  async function updateState() {
    return page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      const result = new Promise(resolve => {
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          const check = () => {
            if (worker.state === 'installed' || worker.state === 'redundant') resolve(worker.state);
          };
          worker.addEventListener('statechange', check);
          check();
        }, { once: true });
      });
      await registration.update();
      return result;
    });
  }

  try {
    await page.goto(origin);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText('Could not load the count sheet or recover its draft.');
    const previous = await shellInventory(page);
    expect(previous).toHaveLength(1);
    updating = true;
    expect(await updateState()).toBe('redundant');
    expect(await shellInventory(page)).toEqual(previous);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText(reminder);
    expect(await shellInventory(page)).toEqual(previous);

    corrupt = false;
    await context.setOffline(false);
    expect(await updateState()).toBe('installed');
    expect(await page.evaluate(async () => Boolean((await navigator.serviceWorker.ready).waiting))).toBe(true);
    const next = { name: 'spectov-shell-' + '1'.repeat(64), paths: previous[0].paths };
    expect(await shellInventory(page)).toEqual(expect.arrayContaining([previous[0], next]));
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(origin);
    await expect.poll(() => shellInventory(reopened)).toEqual([next]);
    await context.setOffline(true);
    await reopened.reload();
    await expect(reopened.getByRole('alert')).toHaveText(reminder);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

