// Local end-to-end check of the production sign-in path, device policy and first vertical slice.
// Usage: DATABASE_URL=<migrated disposable database> node production/staging-check.mjs
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startStaging } from './harness.mjs';

const { origin, issuer, dir, admin, request, api, cookieOf, navigate, signIn, stop, log } = await startStaging();
const run = randomBytes(3).toString('hex');
const coordinator = `coord-${run}`;
const counter = `counter-${run}`;
const catalogFile = join(dir, 'catalog.json');
writeFileSync(catalogFile, JSON.stringify([{ id: `item-${run}`, name: 'Bins', shelf: 'Store A', packSize: 6, onHand: 24 }]));
for (const args of [['tenant', 'pilot'], ['user', 'pilot', coordinator, issuer, `sub-${run}`],
  ['role', 'pilot', coordinator, 'coordinator'], ['catalog', 'pilot', catalogFile],
  ['user', 'pilot', counter, issuer, `sub-counter-${run}`]]) {
  assert.equal((await admin(...args)).code, 0, `bootstrap ${args[0]}`);
}

const results = [];
async function check(name, fn) {
  await fn();
  results.push(name);
}
try {
  await check('readiness probe answers 200', async () => {
    assert.equal((await request(`${origin}/health/ready`)).status, 200);
  });
  await check('anonymous navigation redirects to /login', async () => {
    const res = await request(`${origin}/`, { headers: navigate });
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/login');
  });
  await check('anonymous API call is refused', async () => {
    assert.equal((await request(`${origin}/api/counts`)).status, 401);
  });
  const { done, callback, binding, session } = await signIn(`sub-${run}`);
  await check('provisioned account signs in and gets a session cookie', async () => {
    assert.equal(done.status, 303);
    assert.equal(done.headers.location, '/');
    assert.ok(session);
  });
  await check('signed-in navigation reaches the app shell', async () => {
    const res = await request(`${origin}/`, { headers: { ...navigate, cookie: session } });
    assert.equal(res.status, 200);
    assert.match(res.body, /<div id="root">|<script/);
  });
  await check('an unenrolled browser gets an online-only lease', async () => {
    const res = await request(`${origin}/api/counts`, { headers: { cookie: session } });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).lease.qualified, 'online');
    assert.equal(JSON.parse(res.body).coordinator, true);
    const setup = await request(`${origin}/api/setup`, { headers: { cookie: session } });
    assert.equal(setup.status, 200);
    assert.ok(JSON.parse(setup.body).catalog.some(item => item.id === `item-${run}`));
  });
  {
    const countId = randomUUID();
    const itemId = `${countId}/item-${run}`;
    const command = async (path, body) => {
      const { grant } = (await api(session, `/api/counts/${countId}/grant`)).json();
      return api(session, path, { method: 'POST', body: { ...body, grant, operationId: `${grant.signature}.${randomUUID()}` } });
    };
    await check('Coordinator creates a count from the imported catalog', async () => {
      const res = await command('/api/counts', { countId, name: `Pilot ${run}`, items: [`item-${run}`] });
      assert.equal(res.status, 200, res.body);
      assert.equal(res.json().disposition, 'created');
    });
    await check('Coordinator assigns the line to a counter', async () => {
      const res = await command(`/api/counts/${countId}/assignments`, { assignments: [{ itemId, userId: counter }] });
      assert.equal(res.status, 200, res.body);
    });
    const source = randomUUID();
    await check('counter signs in on device A, opens the assigned line and saves a draft', async () => {
      const deviceA = (await signIn(`sub-counter-${run}`)).session;
      const item = (await api(deviceA, '/api/item')).json();
      assert.equal(item.id, itemId);
      const { receipt } = (await api(deviceA, '/api/item-ack', { method: 'POST',
        body: { itemId, itemVersion: item.revision } })).json();
      const saved = await api(deviceA, '/api/checkpoints', { method: 'PUT', body: { receipt, checkpoint: {
        schemaVersion: 1, itemId, itemVersion: item.revision, source, generation: 1, mode: 'units',
        cartons: '', loose: '17', focus: null, parent: null } } });
      assert.ok(saved.status < 300, `checkpoint save ${saved.status} ${saved.body}`);
    });
    await check('counter signs in on device B and resumes the draft online', async () => {
      const deviceB = (await signIn(`sub-counter-${run}`)).session;
      const list = (await api(deviceB, '/api/checkpoints')).json();
      assert.ok(list.some(entry => entry.source === source && entry.itemId === itemId));
      const draft = await api(deviceB, `/api/checkpoints/${source}/1`);
      assert.equal(draft.status, 200);
      assert.equal(draft.json().loose, '17');
    });
    await check('the counter cannot reach Coordinator setup', async () => {
      const deviceC = (await signIn(`sub-counter-${run}`)).session;
      assert.equal((await api(deviceC, '/api/setup')).status, 403);
    });
  }
  await check('an enrolled device gets the qualified offline lease; revoking it returns the device to online-only', async () => {
    const issued = await admin('device', 'pilot', `laptop-${run}`);
    assert.equal(issued.code, 0, issued.out);
    const code = issued.out.match(/code=([A-Za-z0-9_-]{24})/)[1];
    assert.equal((await api(session, `/device/enroll?code=${code}`)).status, 200);
    const forged = await api(session, '/device/enroll', { method: 'POST', form: { code }, headers: { origin: 'https://evil.test' } });
    assert.equal(forged.status, 403);
    const anonymous = await request(`${origin}/device/enroll`, { method: 'POST', form: { code }, headers: { origin } });
    assert.equal(anonymous.status, 401);
    const enrolled = await api(session, '/device/enroll', { method: 'POST', form: { code }, headers: { origin } });
    assert.equal(enrolled.status, 200, enrolled.body);
    const device = cookieOf(enrolled, '__Host-spectov-device');
    assert.ok(device);
    const again = await api(session, '/device/enroll', { method: 'POST', form: { code }, headers: { origin } });
    assert.equal(again.status, 403);
    const both = `${session}; ${device}`;
    assert.equal((await api(both, '/api/counts')).json().lease.qualified, true);
    assert.equal((await api(session, '/api/counts')).json().lease.qualified, 'online');
    assert.equal((await admin('device-revoke', 'pilot', `laptop-${run}`)).code, 0);
    assert.equal((await api(both, '/api/counts')).json().lease.qualified, 'online');
  });
  await check('a replayed callback is refused', async () => {
    assert.equal((await request(callback, { headers: { cookie: binding } })).status, 403);
  });
  await check('a callback from another browser (no binding cookie) is refused', async () => {
    assert.equal((await signIn(`sub-${run}`, { keepBinding: false })).done.status, 403);
  });
  await check('an unprovisioned identity is refused', async () => {
    const res = await signIn('stranger');
    assert.equal(res.done.status, 403);
    assert.equal(res.session, undefined);
  });
  await check('a tampered session cookie is refused', async () => {
    const forged = session.replace(/.$/, c => (c === 'A' ? 'B' : 'A'));
    assert.equal((await request(`${origin}/api/counts`, { headers: { cookie: forged } })).status, 401);
  });
  await check('disabling the account ends its session and blocks sign-in', async () => {
    assert.equal((await admin('disable', 'pilot', coordinator)).code, 0);
    assert.equal((await request(`${origin}/api/counts`, { headers: { cookie: session } })).status, 401);
    const nav = await request(`${origin}/`, { headers: { ...navigate, cookie: session } });
    assert.equal(nav.headers.location, '/login');
    assert.equal((await signIn(`sub-${run}`)).done.status, 403);
  });
  for (const name of results) console.log(`ok - ${name}`);
  console.log(`${results.length} checks passed`);
} catch (error) {
  for (const name of results) console.log(`ok - ${name}`);
  console.error(`FAILED after ${results.length} checks:`, error.message, log());
  process.exitCode = 1;
} finally {
  await stop();
}
