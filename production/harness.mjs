// Local staging harness for the production server over real TLS, with a synthetic identity provider.
// Needs a migrated disposable database and a build (npm run build). Ports: app 4183, HTTPS 4184,
// provider 4185. Nothing here is used in production.
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

export async function startStaging(databaseUrl = process.env.DATABASE_URL) {
  if (!databaseUrl) throw new Error('Set DATABASE_URL to a migrated disposable database');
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
  let email;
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
      const requestedClaims = p.get('claims');
      const includeAuthTime = requestedClaims
        ? JSON.parse(requestedClaims).id_token?.auth_time?.essential === true
        : false;
      codes.set(code, { nonce: p.get('nonce'), challenge: p.get('code_challenge'), sub: subject, email, includeAuthTime });
      const back = new URL(p.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', p.get('state'));
      return res.writeHead(302, { location: back.href }).end();
    }
    if (url.pathname === '/token' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      // Like Google: the client authenticates in the form body (client_secret_post). A Basic header is not
      // decoded, so a percent-encoded ID in one would not match.
      if (req.headers.authorization) return json(401, { error: 'invalid_client' });
      const [id, secretValue] = [form.get('client_id'), form.get('client_secret')];
      const grant = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      if (id !== clientId || secretValue !== clientSecret || !grant ||
          createHash('sha256').update(form.get('code_verifier')).digest('base64url') !== grant.challenge) {
        return json(400, { error: 'invalid_grant' });
      }
      const now = Math.floor(Date.now() / 1000);
      const payload = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: issuer, aud: clientId, sub: grant.sub,
        iat: now, exp: now + 300, ...(grant.includeAuthTime ? { auth_time: now } : {}), nonce: grant.nonce,
        ...(grant.email ? { email: grant.email.address, email_verified: grant.email.verified } : {}) })}`;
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
    const [code, signal] = await once(child, 'close');
    return { code, signal, out: out.trim() };
  }


  const secretFile = join(dir, 'session-secret');
  writeFileSync(secretFile, randomBytes(32).toString('hex'));
  const server = node(['production/start.mjs'], {
    PUBLIC_ORIGIN: origin, TLS_PORT: '4184', APP_PORT: '4183', TLS_CERT_FILE: certFile, TLS_KEY_FILE: keyFile,
    SESSION_SECRET_FILE: secretFile, OIDC_ISSUER: issuer, OIDC_CLIENT_ID: clientId, OIDC_CLIENT_SECRET: clientSecret,
    OIDC_REDIRECT_URI: `${origin}/login/callback`, NODE_EXTRA_CA_CERTS: certFile,
  });
  let log = '';
  server.stderr.on('data', d => { log += d; });
  await new Promise((resolve, reject) => {
    server.stdout.on('data', d => { if (String(d).includes('listening')) resolve(); });
    server.once('exit', () => reject(new Error(`Server exited: ${log}`)));
  });

  function request(url, { headers = {}, method = 'GET', body, form } = {}) {
    const payload = form ? new URLSearchParams(form).toString() : body === undefined ? undefined : JSON.stringify(body);
    const type = form ? 'application/x-www-form-urlencoded' : 'application/json';
    const all = payload ? { ...headers, 'content-type': type, 'content-length': Buffer.byteLength(payload) } : headers;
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
  const contexts = new Map();
  const api = (cookie, path, options = {}) => {
    const context = contexts.get(cookie?.split(';')[0]);
    return request(`${origin}${path}`, { ...options, headers: { cookie, ...options.headers },
      ...(options.form ? { form: { pageContext: context, ...options.form } } : {}) });
  };
  const cookieOf = (res, name) => res.headers['set-cookie']?.find(c => c.startsWith(`${name}=`))?.split(';')[0];
  const navigate = { accept: 'text/html', 'sec-fetch-mode': 'navigate' };

  async function signIn(sub, { keepBinding = true, mail, verified = true, catalog } = {}) {
    subject = sub;
    email = mail ? { address: mail, verified } : undefined;
    const start = catalog ? await request(`${origin}/register`, { method:'POST', headers:{ origin }, form:{ catalog } })
      : await request(`${origin}/login`);
    assert.equal(start.status, 303);
    const binding = cookieOf(start, '__Host-spectov-login');
    assert.match(start.headers['set-cookie'].join(), /Secure; HttpOnly; SameSite=Lax/);
    const authorize = await request(start.headers.location);
    assert.equal(authorize.status, 302);
    const callback = authorize.headers.location;
    const done = await request(callback, { headers: keepBinding ? { cookie: binding } : {} });
    const session = cookieOf(done, '__Host-spectov-session');
    if (session) contexts.set(session, cookieOf(done, '__Host-spectov-context').split('=')[1]);
    return { done, callback, binding, session };
  }
  const setSubject = (sub, mail) => { subject = sub; email = mail ? { address: mail, verified: true } : undefined; };
  const stop = async () => {
    server.kill();
    provider.close();
    await once(server, 'exit').catch(() => {});
  };
  return { origin, issuer, ca, dir, node, certFile, secretFile, clientId, clientSecret, admin, request, api, cookieOf, navigate, signIn,
    setSubject, stop, log: () => log };
}
