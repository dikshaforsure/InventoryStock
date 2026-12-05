// Local end-to-end check of the production sign-in path over real TLS, with a synthetic identity
// provider. Needs a migrated disposable database (DATABASE_URL) and a build (npm run build).
// Ports: app 4183, HTTPS 4184, provider 4185. Nothing here is used in production.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Set DATABASE_URL to a migrated disposable database');
const devicePolicy = process.argv[2] ?? 'online';
const here = new URL('.', import.meta.url);
const origin = 'https://127.0.0.1:4184';
const issuer = 'https://127.0.0.1:4185';
const clientId = 'staging-client';
const clientSecret = randomBytes(24).toString('hex');

// One throwaway certificate for both listeners.
const dir = mkdtempSync(join(tmpdir(), 'spectov-staging-'));
const certFile = join(dir, 'cert.pem');
const keyFile = join(dir, 'key.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1',
  '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', keyFile, '-out', certFile], { stdio: 'ignore' });
const ca = readFileSync(certFile);

// Synthetic provider.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const codes = new Map();
let subject;
const provider = https.createServer({ cert: ca, key: readFileSync(keyFile) }, async (req, res) => {
  const url = new URL(req.url, issuer);
  const json = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (url.pathname === '/.well-known/openid-configuration') {
    return json(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
      jwks_uri: `${issuer}/jwks`, id_token_signing_alg_values_supported: ['RS256'], response_types_supported: ['code'],
      code_challenge_methods_supported: ['S256'], subject_types_supported: ['public'] });
  }
  if (url.pathname === '/jwks') return json(200, { keys: [jwk] });
  if (url.pathname === '/authorize') {
    const p = url.searchParams;
    assert.equal(p.get('client_id'), clientId);
    const code = randomUUID();
    codes.set(code, { nonce: p.get('nonce'), challenge: p.get('code_challenge'), sub: subject });
    const back = new URL(p.get('redirect_uri'));
    back.searchParams.set('code', code);
    back.searchParams.set('state', p.get('state'));
    return res.writeHead(302, { location: back.href }).end();
  }
  if (url.pathname === '/token' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const form = new URLSearchParams(body);
    const [id, secretValue] = Buffer.from(req.headers.authorization.split(' ')[1], 'base64').toString().split(':')
      .map(decodeURIComponent);
    const grant = codes.get(form.get('code'));
    codes.delete(form.get('code'));
    if (id !== clientId || secretValue !== clientSecret || !grant ||
        createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== grant.challenge) {
      return json(400, { error: 'invalid_grant' });
    }
    const now = Math.floor(Date.now() / 1000);
    const payload = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: issuer, aud: clientId, sub: grant.sub,
      iat: now, exp: now + 300, auth_time: now, nonce: grant.nonce })}`;
    const id_token = `${payload}.${sign('RSA-SHA256', Buffer.from(payload), privateKey).toString('base64url')}`;
    return json(200, { access_token: 'unused', token_type: 'Bearer', id_token });
  }
  json(404, {});
});
await once(provider.listen(4185, '127.0.0.1'), 'listening');

const node = (args, env = {}) => spawn(process.execPath, args, { cwd: new URL('..', here),
  env: { ...process.env, DATABASE_URL: databaseUrl, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
async function admin(...args) {
  const child = node(['production/bootstrap.mjs', ...args]);
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  const [code] = await once(child, 'exit');
  return { code, out: out.trim() };
}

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

const secretFile = join(dir, 'session-secret');
writeFileSync(secretFile, randomBytes(32).toString('hex'));
const server = node(['production/start.mjs'], {
  PUBLIC_ORIGIN: origin, TLS_PORT: '4184', APP_PORT: '4183', TLS_CERT_FILE: certFile, TLS_KEY_FILE: keyFile,
  SESSION_SECRET_FILE: secretFile, OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: clientSecret,
  OIDC_REDIRECT_URI: `${origin}/login/callback`, DEVICE_POLICY: devicePolicy, NODE_EXTRA_CA_CERTS: certFile,
});
let log = '';
server.stderr.on('data', d => { log += d; });
await new Promise((resolve, reject) => {
  server.stdout.on('data', d => { if (String(d).includes('listening')) resolve(); });
  server.once('exit', () => reject(new Error(`Server exited: ${log}`)));
});

function request(url, { headers = {}, method = 'GET', body } = {}) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const all = payload ? { ...headers, 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : headers;
  return new Promise((resolve, reject) => {
    const req = https.request(url, { ca, headers: all, method }, res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text,
        json: () => JSON.parse(text) }));
    });
    req.on('error', reject);
    req.end(payload);
  });
}
const api = (cookie, path, options = {}) => request(`${origin}${path}`, { ...options, headers: { cookie, ...options.headers } });
const cookieOf = (res, name) => res.headers['set-cookie']?.find(c => c.startsWith(`${name}=`))?.split(';')[0];
const navigate = { accept: 'text/html', 'sec-fetch-mode': 'navigate' };

async function signIn(sub, { keepBinding = true } = {}) {
  subject = sub;
  const start = await request(`${origin}/login`);
  assert.equal(start.status, 303);
  const binding = cookieOf(start, '__Host-spectov-login');
  assert.match(start.headers['set-cookie'].join(), /Secure; HttpOnly; SameSite=Lax/);
  const authorize = await request(start.headers.location);
  assert.equal(authorize.status, 302);
  const callback = authorize.headers.location;
  const done = await request(callback, { headers: keepBinding ? { cookie: binding } : {} });
  return { done, callback, binding, session: cookieOf(done, '__Host-spectov-session') };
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
  await check(`API with the session (device policy ${devicePolicy})`, async () => {
    const res = await request(`${origin}/api/counts`, { headers: { cookie: session } });
    if (devicePolicy !== 'online') return assert.equal(res.status, 403);
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(res.body).coordinator, true);
    const setup = await request(`${origin}/api/setup`, { headers: { cookie: session } });
    assert.equal(setup.status, 200);
    assert.ok(JSON.parse(setup.body).catalog.some(item => item.id === `item-${run}`));
  });
  if (devicePolicy === 'online') {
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
  console.error(`FAILED after ${results.length} checks:`, error.message, log);
  process.exitCode = 1;
} finally {
  server.kill();
  provider.close();
}
