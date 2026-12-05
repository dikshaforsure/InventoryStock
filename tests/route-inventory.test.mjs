// H5-01 S0. The route inventory must equal the permissions matrix (tests/h5-matrix.mjs), and every
// /api route must refuse a request without a valid session (matrix row A1): no session, a forged
// session token, or client-supplied tenant and user IDs. Runs against the built service (dist).
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createApp } from '../dist/server/app.js';
import { initializeSessions, reauthenticateFixture } from './fixture-auth.mjs';
import { concrete, routes } from './h5-matrix.mjs';

initializeSessions(randomUUID);
// No request in this file may reach the database; any use of the pool fails the test.
const pool = new Proxy({}, { get() { throw new Error('A1 request reached the database'); } });
const app = createApp(pool, reauthenticateFixture, () => true, reauthenticateFixture,
  async () => null, async () => true);

function inventory() {
  const found = [];
  for (const layer of app.router.stack) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) found.push(`${method.toUpperCase()} ${layer.route.path}`);
  }
  return found.filter(route => route.split(' ')[1].startsWith('/api')).sort();
}

test('S0 every /api route is in the permissions matrix, and the matrix lists no other route', () => {
  assert.deepEqual(inventory(), Object.keys(routes).sort());
  for (const [route, rows] of Object.entries(routes)) {
    assert.ok(rows.includes('A1'), `${route} lacks A1`);
    assert.ok(rows.includes('A10'), `${route} lacks A10`);
    assert.ok(rows.some(row => row === 'A2' || row === 'A3'), `${route} has no isolation row`);
  }
});

test('A1 no session, a forged session or client-supplied identity gets 401 and no-store on every route', async () => {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const attempts = [
    {},
    { 'x-spectov-test-session': randomUUID(), 'x-spectov-test-reauthentication': randomUUID() },
    { 'x-tenant-id': 'north', 'x-user-id': 'counter', 'x-spectov-tenant': 'north', 'x-spectov-user': 'counter' },
  ];
  try {
    for (const route of Object.keys(routes)) {
      const [method, path] = route.split(' ');
      for (const headers of attempts) {
        const body = method === 'GET' ? undefined : JSON.stringify({ tenantId: 'north', userId: 'counter' });
        const response = await fetch(base + concrete(path) + '?tenantId=north&userId=counter', {
          method, body, headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}) } });
        assert.equal(response.status, 401, `${route} ${JSON.stringify(headers)}`);
        assert.equal(response.headers.get('cache-control'), 'no-store', route);
        assert.equal(await response.text(), 'Unauthorized', route);
      }
    }
  } finally {
    server.close();
  }
});
