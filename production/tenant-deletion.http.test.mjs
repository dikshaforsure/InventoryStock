import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startStaging } from './harness.mjs';

let staging;
let db;

before(async () => {
  staging = await startStaging();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
});

after(async () => {
  await staging?.stop();
  await db?.end();
});

const cookie = (...parts) => parts.filter(Boolean).join('; ');
const cookieValue = (headers, name) => headers?.find(value => value.startsWith(name + '='))?.split(';')[0];

test('Coordinator must reauthenticate with Google, type the exact inventory name, and only then purge it', {
  timeout: 120_000
}, async () => {
  const suffix = randomBytes(4).toString('hex');
  const tenant = 'delete-http-' + suffix;
  const keepTenant = 'delete-keep-' + suffix;
  const coordinatorSubject = 'delete-coordinator-' + suffix;
  const memberSubject = 'delete-member-' + suffix;
  const keepSubject = 'delete-keep-' + suffix;
  const inventoryName = 'Warehouse Delete ' + suffix;

  const tenantProvision = await staging.admin('tenant', tenant);
  assert.equal(tenantProvision.code, 0, tenantProvision.out || 'Tenant provisioning failed without output.');
  assert.equal((await staging.admin('user', tenant, 'coordinator', staging.issuer, coordinatorSubject)).code, 0);
  assert.equal((await staging.admin('role', tenant, 'coordinator', 'coordinator')).code, 0);
  assert.equal((await staging.admin('user', tenant, 'counter-one', staging.issuer, memberSubject)).code, 0);

  assert.equal((await staging.admin('tenant', keepTenant)).code, 0);
  assert.equal((await staging.admin('user', keepTenant, 'coordinator', staging.issuer, keepSubject)).code, 0);
  assert.equal((await staging.admin('role', keepTenant, 'coordinator', 'coordinator')).code, 0);

  await db.query('UPDATE production_tenant SET display_name=$2 WHERE id=$1', [tenant, inventoryName]);
  await db.query(
    "INSERT INTO production_workspace(tenant_id,user_id,key,label,route,state,device,version) " +
    "VALUES ($1,$2,'unfinished','Unfinished draft','/','{\"draft\":\"remove-this\"}'::jsonb,'test-device',1)",
    [tenant, 'counter-one']);
  await db.query(
    "INSERT INTO production_editor(tenant_id,user_id,key,holder,device) " +
    "VALUES ($1,$2,'editor',gen_random_uuid(),'test-device')",
    [tenant, 'counter-one']);

  const memberSignIn = await staging.signIn(memberSubject);
  assert.equal(memberSignIn.done.status, 303);
  const memberContext = cookieValue(memberSignIn.done.headers['set-cookie'], '__Host-spectov-context');
  const memberCookie = cookie(memberSignIn.session, memberContext, memberSignIn.binding);
  const memberDangerPage = await staging.request(staging.origin + '/admin/delete-inventory', {
    headers: { cookie: memberCookie, ...staging.navigate }
  });
  assert.equal(memberDangerPage.status, 403);

  const signIn = await staging.signIn(coordinatorSubject);
  assert.equal(signIn.done.status, 303);
  assert.ok(signIn.session);
  const oldContext = cookieValue(signIn.done.headers['set-cookie'], '__Host-spectov-context');
  const oldCookie = cookie(signIn.session, oldContext, signIn.binding);

  const dangerPage = await staging.request(staging.origin + '/admin/delete-inventory', {
    headers: { cookie: oldCookie, ...staging.navigate }
  });
  assert.equal(dangerPage.status, 200);
  assert.match(dangerPage.body, /Reauthenticate with Google/);
  assert.ok(dangerPage.body.includes(inventoryName));

  const reauthInstructions = await staging.request(staging.origin + '/admin/delete-inventory/reauth', {
    headers: { cookie: oldCookie, ...staging.navigate }
  });
  assert.equal(reauthInstructions.status, 200);
  assert.match(reauthInstructions.body, /Google does not allow this app to force a fresh Google Account sign-in/);
  assert.match(reauthInstructions.body, /sign out of your Google account/);

  const oldContextValue = oldContext.slice(oldContext.indexOf('=') + 1);
  const reauthStart = await staging.request(staging.origin + '/admin/delete-inventory/reauth', {
    method: 'POST',
    headers: { cookie: oldCookie, origin: staging.origin },
    form: { pageContext: oldContextValue }
  });
  assert.equal(reauthStart.status, 303);
  const authorization = new URL(reauthStart.headers.location);
  assert.deepEqual(JSON.parse(authorization.searchParams.get('claims')), {
    id_token: { auth_time: { essential: true } }
  });
  assert.equal(authorization.searchParams.has('max_age'), false);
  const reauthBinding = cookieValue(reauthStart.headers['set-cookie'], '__Host-spectov-login') ?? signIn.binding;
  const authorize = await staging.request(reauthStart.headers.location);
  assert.equal(authorize.status, 302);
  const callback = await staging.request(authorize.headers.location, {
    headers: { cookie: cookie(signIn.session, oldContext, reauthBinding) }
  });
  assert.equal(callback.status, 303);
  assert.equal(callback.headers.location, '/admin/delete-inventory');
  const freshSession = cookieValue(callback.headers['set-cookie'], '__Host-spectov-session');
  const freshContext = cookieValue(callback.headers['set-cookie'], '__Host-spectov-context');
  assert.ok(freshSession);
  assert.ok(freshContext);

  const freshCookie = cookie(freshSession, freshContext);
  const formHeaders = { cookie: freshCookie, origin: staging.origin };
  const pageContext = freshContext.slice(freshContext.indexOf('=') + 1);
  const challenge = await staging.request(staging.origin + '/admin/delete-inventory/challenge', {
    method: 'POST',
    headers: formHeaders,
    form: { pageContext }
  });
  assert.equal(challenge.status, 200);
  assert.ok(challenge.body.includes(inventoryName));
  const token = challenge.body.match(/name="token" value="([A-Za-z0-9_-]{43})"/)?.[1];
  assert.ok(token, 'the confirmation page should contain a one-use challenge token');

  const mismatch = await staging.request(staging.origin + '/admin/delete-inventory/confirm', {
    method: 'POST',
    headers: formHeaders,
    form: { pageContext, token, inventoryName: 'Wrong inventory name', acknowledged: 'yes' }
  });
  assert.equal(mismatch.status, 400);
  assert.match(mismatch.body, /4 attempts remain/);
  assert.equal((await db.query('SELECT 1 FROM production_tenant WHERE id=$1', [tenant])).rowCount, 1);

  const confirmed = await staging.request(staging.origin + '/admin/delete-inventory/confirm', {
    method: 'POST',
    headers: formHeaders,
    form: { pageContext, token, inventoryName, acknowledged: 'yes' }
  });
  assert.equal(confirmed.status, 200);
  assert.match(confirmed.body, /Inventory deleted/);
  assert.equal((await db.query('SELECT 1 FROM production_tenant WHERE id=$1', [tenant])).rowCount, 0);
  const staleSessionApi = await staging.api(oldCookie, '/api/me');
  assert.equal(staleSessionApi.status, 401);

  for (const table of [
    'production_account', 'production_invite', 'production_device', 'production_workspace',
    'production_editor', 'auth_session', 'session_revocation', 'production_tenant_deletion_challenge'
  ]) {
    const result = await db.query('SELECT EXISTS (SELECT 1 FROM public.' + table + ' WHERE tenant_id=$1) AS found', [tenant]);
    assert.equal(result.rows[0].found, false, table);
  }
  assert.equal((await db.query('SELECT 1 FROM production_tenant WHERE id=$1', [keepTenant])).rowCount, 1);
  assert.equal((await db.query(
    'SELECT 1 FROM production_account WHERE tenant_id=$1 AND user_id=$2', [keepTenant, 'coordinator']
  )).rowCount, 1);
});
