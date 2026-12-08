// Local end-to-end check of the production sign-in path, device policy and first vertical slice.
// Usage: DATABASE_URL=<migrated disposable database> node production/staging-check.mjs
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { startStaging } from './harness.mjs';

const staging = await startStaging();
const { origin, issuer, dir, admin, request, api, cookieOf, navigate, signIn, stop, log } = staging;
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
  await check('anonymous navigation redirects to /welcome', async () => {
    const res = await request(`${origin}/`, { headers: navigate });
    assert.equal(res.status, 303);
    assert.equal(res.headers.location, '/welcome');
  });
  await check('anonymous API call is refused', async () => {
    assert.equal((await request(`${origin}/api/counts`)).status, 401);
  });
  const { done, callback, binding, session } = await signIn(`sub-${run}`);
  await check('provisioned account signs in and gets a session cookie', async () => {
    assert.equal(done.status, 303);
    assert.equal(done.headers.location, '/signed-in');
    assert.ok(session);
  });
  await check('signed-in navigation reaches the app shell', async () => {
    const res = await request(`${origin}/`, { headers: { ...navigate, cookie: session } });
    assert.equal(res.status, 200);
    assert.match(res.body, /<div id="root">|<script/);
  });
  await check('every signed-in browser gets the offline lease without enrollment (owner decision, second, December 5, 2026)', async () => {
    const res = await request(`${origin}/api/counts`, { headers: { cookie: session } });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).lease.qualified, true);
    assert.equal(JSON.parse(res.body).coordinator, true);
    const setup = await request(`${origin}/api/setup`, { headers: { cookie: session } });
    assert.equal(setup.status, 200);
    assert.ok(JSON.parse(setup.body).catalog.some(item => item.id === `item-${run}`));
  });
  {
    const countId = randomUUID();
    const command = async (path, body) => {
      const { grant } = (await api(session, `/api/counts/${countId}/grant`)).json();
      return api(session, path, { method: 'POST', body: { ...body, grant, operationId: `${grant.signature}.${randomUUID()}` } });
    };
    await check('Coordinator creates a count from the imported catalog', async () => {
      const res = await command('/api/counts', { countId, name: `Pilot ${run}`, items: [`item-${run}`] });
      assert.equal(res.status, 200, res.body);
      assert.equal(res.json().disposition, 'created');
    });
    const itemId = (await api(session, `/api/counts/${countId}`)).json().lines[0].itemId;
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
  await check('old enrollment links still answer safely, and enrolling or revoking no longer changes the lease', async () => {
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
    assert.equal((await api(session, '/api/counts')).json().lease.qualified, true);
    assert.equal((await admin('device-revoke', 'pilot', `laptop-${run}`)).code, 0);
    assert.equal((await api(both, '/api/counts')).json().lease.qualified, true);
  });
  await check('the retired devices page stays Coordinator-only and changes no lease', async () => {
    const label = `tablet-${run}`;
    const counterSession = (await signIn(`sub-counter-${run}`)).session;
    assert.equal((await api(counterSession, '/admin/devices')).status, 403);
    assert.equal((await api(counterSession, '/admin/devices', { method: 'POST', headers: { origin },
      form: { action: 'issue', label } })).status, 403);
    assert.equal((await api(session, '/admin/devices', { method: 'POST', headers: { origin: 'https://evil.test' },
      form: { action: 'issue', label } })).status, 403);
    const issued = await api(session, '/admin/devices', { method: 'POST', headers: { origin }, form: { action: 'issue', label } });
    assert.equal(issued.status, 200, issued.body);
    const code = issued.body.match(/\/device\/enroll\?code=([A-Za-z0-9_-]{24})/)[1];
    const enrolled = await api(counterSession, '/device/enroll', { method: 'POST', form: { code }, headers: { origin } });
    assert.equal(enrolled.status, 200, enrolled.body);
    const both = `${counterSession}; ${cookieOf(enrolled, '__Host-spectov-device')}`;
    assert.equal((await api(both, '/api/counts')).json().lease.qualified, true);
    assert.match((await api(session, '/admin/devices')).body, /Qualified for offline work/);
    const revoked = await api(session, '/admin/devices', { method: 'POST', headers: { origin }, form: { action: 'revoke', label } });
    assert.equal(revoked.status, 200, revoked.body);
    assert.equal((await api(both, '/api/counts')).json().lease.qualified, true);
    assert.equal((await api(session, '/admin/devices', { method: 'POST', headers: { origin },
      form: { action: 'issue', label: 'Bad Name' } })).status, 400);
  });
  await check('catalog: a Coordinator adds and updates items in-app, and only a Coordinator can', async () => {
    const lines = `id, name, shelf, pack size, on hand\ncrates-${run}, Crates, Bay 9, 4, 8\n\nlids-${run}, Lids, Bay 9, 10, 30`;
    const counterSession = (await signIn(`sub-counter-${run}`)).session;
    assert.equal((await api(counterSession, '/admin/catalog')).status, 403);
    assert.equal((await api(counterSession, '/admin/catalog', { method: 'POST', headers: { origin }, form: { lines } })).status, 403);
    assert.equal((await api(session, '/admin/catalog', { method: 'POST', headers: { origin: 'https://evil.test' },
      form: { lines } })).status, 403);
    const saved = await api(session, '/admin/catalog', { method: 'POST', headers: { origin }, form: { lines } });
    assert.equal(saved.status, 200, saved.body);
    assert.match(saved.body, /Saved 2 items/);
    const listed = () => api(session, '/api/setup').then(res => res.json().catalog.filter(item => item.id.endsWith(run) && !item.id.startsWith('item-')));
    assert.deepEqual((await listed()).map(item => [item.id, item.onHand]), [[`crates-${run}`, 8], [`lids-${run}`, 30]]);
    const updated = await api(session, '/admin/catalog', { method: 'POST', headers: { origin },
      form: { lines: `crates-${run}, Crates, Bay 9, 4, 12` } });
    assert.equal(updated.status, 200, updated.body);
    assert.equal((await listed()).find(item => item.id === `crates-${run}`).onHand, 12);
    for (const bad of [`crates-${run}, Crates, Bay 9, 0, 1`, `Bad ID, X, Y, 1, 1`, 'only, three, values', '']) {
      assert.equal((await api(session, '/admin/catalog', { method: 'POST', headers: { origin }, form: { lines: bad } })).status,
        400, bad);
    }
    // Tenants can independently use the same local item code.
    const foreignFile = join(dir, `foreign-${run}.json`);
    writeFileSync(foreignFile, JSON.stringify([{ id: `foreign-${run}`, name: 'Other', shelf: 'X', packSize: 1, onHand: 1 }]));
    assert.equal((await admin('tenant', `other-${run}`)).code, 0);
    assert.equal((await admin('catalog', `other-${run}`, foreignFile)).code, 0);
    const clash = await api(session, '/admin/catalog', { method: 'POST', headers: { origin },
      form: { lines: `fresh-${run}, Fresh, Bay 1, 1, 1\nforeign-${run}, Mine, Y, 1, 1` } });
    assert.equal(clash.status, 200);
    assert.equal((await listed()).find(item => item.id === `foreign-${run}`).name, 'Mine');
    // Removing an item takes it out of count setup; saving its line again restores it.
    const catalogForm = form => api(session, '/admin/catalog', { method: 'POST', headers: { origin }, form });
    assert.equal((await api(counterSession, '/admin/catalog', { method: 'POST', headers: { origin },
      form: { action: 'remove', id: `lids-${run}` } })).status, 403);
    const removed = await catalogForm({ action: 'remove', id: `lids-${run}` });
    assert.equal(removed.status, 200, removed.body);
    assert.match(removed.body, /Removed items/);
    assert.ok(!(await listed()).some(item => item.id === `lids-${run}`));
    assert.equal((await catalogForm({ action: 'remove', id: `lids-${run}` })).status, 400);
    assert.equal((await catalogForm({ action: 'remove', id: `missing-${run}` })).status, 400);
    assert.equal((await catalogForm({ lines: `lids-${run}, Lids, Bay 9, 10, 25` })).status, 200);
    assert.equal((await listed()).find(item => item.id === `lids-${run}`)?.onHand, 25);
  });
  await check('invites: the first Coordinator joins by verified email and invites a counter in-app', async () => {
    const boss = `boss-${run}@example.test`;
    assert.equal((await admin('invite', 'pilot', boss, `boss-${run}`, 'coordinator')).code, 0);
    assert.equal((await signIn(`google-boss-${run}`, { mail: boss, verified: false })).done.status, 403);
    const joined = await signIn(`google-boss-${run}`, { mail: boss.toUpperCase() });
    assert.equal(joined.done.status, 303);
    const home = (await api(joined.session, '/api/counts')).json();
    assert.equal(home.coordinator, true);
    assert.equal((await api(joined.session, '/admin/invites')).status, 200);
    const counterMail = `counter2-${run}@example.test`;
    const forged = await api(joined.session, '/admin/invites', { method: 'POST', headers: { origin: 'https://evil.test' },
      form: { email: counterMail, userId: `counter2-${run}` } });
    assert.equal(forged.status, 403);
    const sent = await api(joined.session, '/admin/invites', { method: 'POST', headers: { origin },
      form: { email: counterMail, userId: `counter2-${run}` } });
    assert.equal(sent.status, 200, sent.body);
    assert.match(sent.body, new RegExp(`counter2-${run}`));
    const clash = await api(joined.session, '/admin/invites', { method: 'POST', headers: { origin },
      form: { email: `other-${run}@example.test`, userId: `boss-${run}` } });
    assert.equal(clash.status, 400);
    const member = await signIn(`google-counter2-${run}`, { mail: counterMail });
    assert.equal(member.done.status, 303);
    const memberHome = (await api(member.session, '/api/counts')).json();
    assert.equal(memberHome.coordinator, false);
    assert.equal(memberHome.scope, JSON.stringify(['pilot', `counter2-${run}`]));
    assert.equal((await api(member.session, '/admin/invites')).status, 403);
    // The invite is used up: another Google account with the same email gets nothing.
    assert.equal((await signIn(`google-impostor-${run}`, { mail: counterMail })).done.status, 403);
    assert.match((await api(joined.session, '/admin/invites')).body, /Joined/);

    // People management in-app: disable signs the member out everywhere and blocks sign-in; re-enable restores it.
    const people = form => api(joined.session, '/admin/invites', { method: 'POST', headers: { origin }, form });
    assert.equal((await api(member.session, '/admin/invites', { method: 'POST', headers: { origin },
      form: { action: 'disable', userId: `boss-${run}` } })).status, 403);
    const self = await people({ action: 'disable', userId: `boss-${run}` });
    assert.equal(self.status, 400);
    assert.match(self.body, /cannot disable your own account/);
    const off = await people({ action: 'disable', userId: `counter2-${run}` });
    assert.equal(off.status, 200, off.body);
    assert.match(off.body, /Disabled/);
    assert.equal((await api(member.session, '/api/counts')).status, 401);
    assert.equal((await signIn(`google-counter2-${run}`, { mail: counterMail })).done.status, 403);
    assert.equal((await people({ action: 'enable', userId: `counter2-${run}` })).status, 200);
    const back = await signIn(`google-counter2-${run}`, { mail: counterMail });
    assert.equal(back.done.status, 303);
    assert.equal((await api(back.session, '/api/counts')).status, 200);
    assert.equal((await api(member.session, '/api/counts')).status, 401);
    // An unused invite can be withdrawn; it then lets no one in.
    const spare = `spare-${run}@example.test`;
    assert.equal((await people({ email: spare, userId: `spare-${run}` })).status, 200);
    assert.equal((await people({ action: 'withdraw', email: spare })).status, 200);
    assert.equal((await people({ action: 'withdraw', email: spare })).status, 400);
    assert.equal((await signIn(`google-spare-${run}`, { mail: spare })).done.status, 403);
    assert.doesNotMatch((await api(joined.session, '/admin/invites')).body, new RegExp(`spare-${run}`));
  });
  if (process.env.COORDINATOR_REGISTRATION === 'true') {
    await check('independent registration, sample isolation and verified invitation selection', async () => {
      const mail = id => `${id}-${run}@example.test`;
      const register = (id, catalog, verified = true) => signIn(mail(id), { catalog, mail: mail(id), verified });
      assert.equal((await register('unverified', 'sample', false)).done.status, 403);
      const raced = await Promise.all([register('raced','sample'), register('raced','empty')]);
      const tenants = await Promise.all(raced.map(async account => {
        assert.equal(account.done.status, 303);
        return (await api(account.session, '/api/me')).json().tenantId;
      }));
      assert.equal(tenants[0], tenants[1]);
      const empty = await register('empty', 'empty');
      const sample = await register('sample', 'sample');
      const other = await register('other', 'sample');
      for (const [account, expected] of [[empty, 0], [sample, 8], [other, 8]]) {
        assert.equal(account.done.status, 303);
        const home = (await api(account.session, '/api/counts')).json();
        assert.equal(home.coordinator, true);
        assert.deepEqual(home.counts, []);
        assert.equal((await api(account.session, '/api/setup')).json().catalog.length, expected);
      }
      const profile = async account => (await api(account.session, '/api/me')).json();
      const sampleTenant = (await profile(sample)).tenantId;
      assert.notEqual(sampleTenant, (await profile(other)).tenantId);
      assert.equal((await profile(await register('sample', 'empty'))).tenantId, sampleTenant);
      const oldContext = cookieOf(sample.done, '__Host-spectov-context').split('=')[1];
      assert.equal((await api(other.session, '/api/workspace', {headers:{'x-spectov-context':oldContext}})).status, 401);
      assert.equal((await api(other.session, '/admin/catalog', {method:'POST', headers:{origin},
        form:{pageContext:oldContext, action:'remove',id:'demo-bins'}})).status, 403);
      const countId = randomUUID();
      const lines = [];
      for (const account of [sample, other]) {
        const {grant} = (await api(account.session, `/api/counts/${countId}/grant`)).json();
        assert.equal((await api(account.session, '/api/counts', {method:'POST',body:{countId, name:'Bins',
          items:['demo-bins'], grant, operationId:grant.signature + '.' + randomUUID()}})).status, 200);
        lines.push((await api(account.session, `/api/counts/${countId}`)).json().lines[0].itemId);
      }
      assert.notEqual(lines[0],lines[1]);
      const invite = (owner,id) => api(owner.session, '/admin/invites', {method:'POST',headers:{origin},
        form:{email:mail(id),userId:id,role:'reviewer'}});
      for (const owner of [sample, other]) assert.equal((await invite(owner,'employee')).status, 200);
      const pending = await signIn(mail('employee'), {mail:mail('employee')});
      assert.equal(pending.done.status, 200);
      const state = pending.done.body.match(/name="state" value="([^"]+)"/)[1];
      const selected = await request(origin + '/login/invitation', {method:'POST',headers:{origin,cookie:pending.binding},
        form:{state,choice:'0'}});
      assert.equal(selected.status,303);
      const employee = await profile(await register('employee','sample'));
      assert.equal(employee.role,'reviewer');
      assert.equal((await invite(sample,'independent')).status,200);
      const independent = await profile(await register('independent','empty'));
      assert.equal(independent.role,'coordinator');
      assert.notEqual(independent.tenantId,sampleTenant);
    });
  }
  await check('platform mode (Render): plain HTTP on PORT behind the platform proxy', async () => {
    const platform = staging.node(['production/start.mjs'], { INGRESS: 'platform', PORT: '4186', PUBLIC_ORIGIN: origin,
      SESSION_SECRET_FILE: staging.secretFile, OIDC_ISSUER: issuer, OIDC_CLIENT_ID: staging.clientId,
      OIDC_CLIENT_SECRET: staging.clientSecret, OIDC_REDIRECT_URI: `${origin}/login/callback`, NODE_EXTRA_CA_CERTS: staging.certFile });
    try {
      await new Promise((resolve, reject) => {
        platform.stdout.on('data', d => { if (String(d).includes('listening')) resolve(); });
        platform.once('exit', () => reject(new Error('platform server exited')));
      });
      const get = (path, headers = {}) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: 4186, path, headers },
        res => { res.resume(); res.on('end', () => resolve(res)); }).on('error', reject));
      const host = new URL(origin).host;
      assert.equal((await get('/health/ready')).statusCode, 200);
      assert.equal((await get('/login', { host })).statusCode, 400);
      assert.equal((await get('/login', { host: 'evil.test', 'x-forwarded-proto': 'https' })).statusCode, 400);
      const login = await get('/login', { host, 'x-forwarded-proto': 'https' });
      assert.equal(login.statusCode, 303);
      assert.ok(login.headers.location.startsWith(`${issuer}/authorize`));
      assert.match(login.headers['strict-transport-security'], /max-age/);
      assert.equal((await get('/api/counts', { host, 'x-forwarded-proto': 'https' })).statusCode, 401);
    } finally {
      platform.kill();
      await once(platform, 'exit').catch(() => {});
    }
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
    assert.equal(nav.headers.location, '/welcome');
    assert.equal((await signIn(`sub-${run}`)).done.status, 403);
    if (process.env.COORDINATOR_REGISTRATION === 'true') assert.equal(
      (await signIn(`sub-${run}`, {catalog:'empty', mail:`disabled-${run}@example.test`})).done.status, 403);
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
