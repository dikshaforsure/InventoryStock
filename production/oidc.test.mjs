import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { createLogin } from './oidc.mjs';

const issuer = 'https://issuer.example.test';
const redirectUri = 'https://spectov.example.test/login/callback';
const clientId = '123-synthetic.apps.googleusercontent.com';
const clientSecret = 'synthetic-test-only';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const otherKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');

async function fixture({ claims = {}, wrongSignature = false, missingToken = false, registered = true,
  accountEnabled = true, discoveryIssuer = issuer, tokenError = false, claimInvite, beginOptions } = {}) {
  const metadata = {
    issuer: discoveryIssuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`, id_token_signing_alg_values_supported: ['RS256'],
    code_challenge_methods_supported: ['S256'], response_types_supported: ['code'],
  };
  const now = Math.floor(Date.now() / 1000);
  let expectedAttempt;
  let exchanges = 0;
  let lookups = 0;
  const pool = {
    async connect() {
      const events = new Set();
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized === 'BEGIN') { events.add('begin'); return { rowCount: null, rows: [] }; }
          if (normalized.includes('pg_advisory_xact_lock_shared')) {
            assert.deepEqual(params, [JSON.stringify(['production-account-identity', issuer, 'IdP-Subject-Preserves-Case'])]);
            events.add('identity-lock');
            return { rowCount: null, rows: [] };
          }
          if (normalized.startsWith('SELECT tenant_id AS')) {
            assert.ok(events.has('identity-lock'), 'account lookup must occur under the shared identity lock');
            lookups++;
            assert.match(normalized, /WHERE issuer=\$1 AND subject=\$2$/);
            assert.deepEqual(params, [issuer, 'IdP-Subject-Preserves-Case']);
            return registered ? { rowCount: 1, rows: [{ tenantId: 'local-tenant', userId: 'local-user', enabled: accountEnabled }] }
              : { rowCount: 0, rows: [] };
          }
          if (normalized === 'COMMIT') { events.add('commit'); return { rowCount: null, rows: [] }; }
          if (normalized === 'ROLLBACK') { events.add('rollback'); return { rowCount: null, rows: [] }; }
          throw new Error('Unexpected OIDC account lookup SQL: ' + normalized);
        },
        release() { assert.ok(events.has('commit') || events.has('rollback')); },
      };
    },
  };
  const login = await createLogin({ issuer, redirectUri, clientId, clientSecret, pool, claimInvite,
    async fetch(url, options) {
      switch (String(url)) {
        case `${issuer}/.well-known/openid-configuration`:
          return Response.json(metadata);
        case metadata.jwks_uri:
          return Response.json({ keys: [jwk] });
        case metadata.token_endpoint: {
          exchanges++;
          assert.equal(options.method, 'POST');
          // client_secret_post, with the client ID unencoded: Google does not decode a Basic header.
          assert.equal(new Headers(options.headers).get('authorization'), null);
          const requestBody = options.body instanceof URLSearchParams ? options.body.toString() : String(options.body);
          const body = new URLSearchParams(requestBody);
          const rawClientId = requestBody.split('&').find(part => part.startsWith('client_id='));
          assert.equal(rawClientId, `client_id=${clientId}`, 'the hyphenated client ID must not be percent-escaped in client_secret_post');
          assert.equal(body.get('client_id'), clientId);
          assert.equal(body.get('client_secret'), clientSecret);
          assert.equal(body.get('redirect_uri'), redirectUri);
          assert.equal(body.get('code'), 'code');
          assert.equal(body.get('code_verifier'), expectedAttempt.verifier);
          if (tokenError) return Response.json({ error: 'invalid_grant' }, { status: 400 });
          const tokenClaims = {
            iss: issuer, aud: clientId, sub: 'IdP-Subject-Preserves-Case', exp: now + 300, iat: now,
            nonce: expectedAttempt.nonce, ...claims,
            email: 'ignored@example.test', tenant_id: 'untrusted-tenant', roles: ['coordinator'],
          };
          if (expectedAttempt.requireRecentAuth && !Object.hasOwn(claims, 'auth_time')) tokenClaims.auth_time = now;
          const payload = `${encode({ alg: 'RS256', kid: jwk.kid })}.${encode(tokenClaims)}`;
          const signature = sign('RSA-SHA256', Buffer.from(payload), wrongSignature ? otherKey : privateKey);
          return Response.json({ access_token: 'ignored-access-token', token_type: 'Bearer',
            ...(missingToken ? {} : { id_token: `${payload}.${signature.toString('base64url')}` }) });
        }
        default: throw new Error('Unexpected OIDC endpoint');
      }
    },
  });
  const { authorizationUrl, attempt } = await login.beginLogin(beginOptions);
  expectedAttempt = attempt;
  const attempts = new Map([[attempt.state, attempt]]);
  const callback = new URL(redirectUri);
  callback.searchParams.set('code', 'code');
  callback.searchParams.set('state', attempt.state);
  const takeAttempt = state => {
    const value = attempts.get(state);
    attempts.delete(state);
    return value;
  };
  return { authorizationUrl, attempt, now, callback, takeAttempt,
    complete: (url = callback, take = takeAttempt) => login.completeLogin(url, take),
    counts: () => ({ exchanges, lookups }) };
}

test('authorization code with PKCE, state and nonce maps only the verified issuer and subject', async () => {
  const { authorizationUrl, attempt, now, complete, counts } = await fixture();
  const params = authorizationUrl.searchParams;
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('scope'), 'openid');
  assert.equal(params.has('max_age'), false);
  assert.equal(params.has('claims'), false);
  assert.equal(params.get('prompt'), 'select_account');
  assert.equal(params.get('state'), attempt.state);
  assert.equal(params.get('nonce'), attempt.nonce);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.equal(params.get('code_challenge'), createHash('sha256').update(attempt.verifier).digest('base64url'));
  const before = Date.now();
  const { sessionId, authenticatedAt, ...principal } = await complete();
  assert.match(sessionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(principal, { tenantId: 'local-tenant', userId: 'local-user' });
  // The app session starts at the verified callback, not at the provider's earlier sign-in.
  assert.ok(authenticatedAt >= before && authenticatedAt <= Date.now());
  await assert.rejects(complete(), /^Error: OIDC login rejected$/);
  assert.deepEqual(counts(), { exchanges: 1, lookups: 1 });
});

const rejectedCallbacks = {
  'wrong state': ({ callback }) => callback.searchParams.set('state', 'wrong-state'),
  'duplicate state': ({ callback }) => callback.searchParams.append('state', 'duplicate-state'),
  'duplicate code': ({ callback }) => callback.searchParams.append('code', 'duplicate-code'),
  'different callback origin': ({ callback }) => { callback.hostname = 'elsewhere.example.test'; },
  'different callback path': ({ callback }) => { callback.pathname = '/different'; },
  'expired attempt': ({ attempt }) => { attempt.expiresAt = Date.now() - 1; },
  'provider authorization denial': ({ callback }) => callback.searchParams.set('error', 'access_denied'),
  'wrong response issuer': ({ callback }) => callback.searchParams.set('iss', 'https://elsewhere.example.test'),
};
for (const [name, change] of Object.entries(rejectedCallbacks)) {
  test(`rejects ${name} before token exchange`, async () => {
    const flow = await fixture();
    change(flow);
    await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
    assert.deepEqual(flow.counts(), { exchanges: 0, lookups: 0 });
  });
}

test('redirect on a different browser has no bound login attempt', async () => {
  const flow = await fixture();
  await assert.rejects(flow.complete(flow.callback, () => undefined), /OIDC login rejected/);
  assert.deepEqual(flow.counts(), { exchanges: 0, lookups: 0 });
});

const rejectedTokens = {
  'wrong signing key': { wrongSignature: true },
  'wrong token issuer': { claims: { iss: 'https://elsewhere.example.test' } },
  'wrong audience': { claims: { aud: 'another-client' } },
  'expired token': { claims: { exp: 1 } },
  'missing ID token': { missingToken: true },
  'missing subject': { claims: { sub: undefined } },
  'wrong nonce': { claims: { nonce: 'wrong-nonce' } },
  'token endpoint denial': { tokenError: true },
};
for (const [name, options] of Object.entries(rejectedTokens)) {
  test(`rejects ${name} before account lookup`, async () => {
    const flow = await fixture(options);
    await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
    assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 0 });
  });
}

// Google answers max_age=0 with the user's earlier sign-in on the device, or with no auth_time at all.
for (const [name, claims] of Object.entries({
  'an earlier provider sign-in (stale auth_time)': { auth_time: 1 },
  'no auth_time': { auth_time: undefined },
})) {
  test(`accepts ${name}; the session starts now`, async () => {
    const flow = await fixture({ claims });
    const { authenticatedAt } = await flow.complete();
    assert.ok(Math.abs(authenticatedAt - Date.now()) < 5000);
  });
}

const deletionReauth = { requireRecentAuth: true };

test('deletion reauthentication explicitly requests auth_time and binds it to the attempt start', async () => {
  const flow = await fixture({ beginOptions: deletionReauth });
  const params = flow.authorizationUrl.searchParams;
  assert.deepEqual(JSON.parse(params.get('claims')), {
    id_token: { auth_time: { essential: true } }
  });
  assert.equal(params.has('max_age'), false, 'Google does not support app-forced Google Account reauthentication');
  assert.equal(flow.attempt.requireRecentAuth, true);
  assert.ok(Number.isSafeInteger(flow.attempt.requireRecentAuthAt));
  const principal = await flow.complete();
  assert.ok(Number.isSafeInteger(principal.reauthenticatedAt));
  assert.ok(Math.abs(principal.reauthenticatedAt - Date.now()) < 5_000);
});

test('deletion reauthentication rejects auth_time that predates the request', async () => {
  const flow = await fixture({
    claims: { auth_time: Math.floor(Date.now() / 1000) - 90 },
    beginOptions: deletionReauth
  });
  await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
  assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 0 });
});

test('deletion reauthentication rejects a missing auth_time claim', async () => {
  const flow = await fixture({
    claims: { auth_time: undefined },
    beginOptions: deletionReauth
  });
  await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
  assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 0 });
});

test('deletion reauthentication cannot claim an invitation or create another membership', async () => {
  let claims = 0;
  const flow = await fixture({
    registered: false,
    beginOptions: deletionReauth,
    claimInvite: async () => { claims++; return { tenantId: 'other-tenant', userId: 'coordinator' }; }
  });
  await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
  assert.equal(claims, 0);
  assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 1 });
});

test('valid ID token for an unknown account is denied without an invite', async () => {
  const flow = await fixture({ registered: false });
  await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
  assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 1 });
});

test('a verified disabled identity receives a distinct result and cannot claim an invite', async () => {
  let claims = 0;
  const flow = await fixture({ accountEnabled: false, claimInvite: async () => { claims++; return null; } });
  assert.deepEqual(await flow.complete(), { disabled: true });
  assert.equal(claims, 0);
  assert.deepEqual(flow.counts(), { exchanges: 1, lookups: 1 });
});

test('discovery refuses an issuer mismatch', async () => {
  await assert.rejects(fixture({ discoveryIssuer: 'https://elsewhere.example.test' }), /issuer/i);
});

test('an unknown identity with a provider-verified email claims its invite; scope asks for email', async () => {
  const claimed = [];
  const flow = await fixture({ registered: false, claims: { email_verified: true },
    claimInvite: async request => { claimed.push(request); return { tenantId: 'pilot', userId: 'counter-1' }; } });
  assert.equal(flow.authorizationUrl.searchParams.get('scope'), 'openid email');
  const { sessionId, authenticatedAt, ...principal } = await flow.complete();
  assert.deepEqual(principal, { tenantId: 'pilot', userId: 'counter-1' });
  assert.ok(Math.abs(authenticatedAt - Date.now()) < 5000);
  assert.deepEqual(claimed, [{ issuer, subject: 'IdP-Subject-Preserves-Case', email: 'ignored@example.test' }]);
});

for (const [name, options] of Object.entries({
  'an unverified email': { claims: { email_verified: false }, result: { tenantId: 'pilot', userId: 'x' } },
  'a verified email with no open invite': { claims: { email_verified: true }, result: null },
})) {
  test(`${name} is denied`, async () => {
    let calls = 0;
    const flow = await fixture({ registered: false, claims: options.claims,
      claimInvite: async () => { calls++; return options.result; } });
    await assert.rejects(flow.complete(), /^Error: OIDC login rejected$/);
    assert.equal(calls, options.claims.email_verified ? 1 : 0);
  });
}

test('the startup description shows the public client ID and never the secret', async () => {
  const { describeClient } = await import('./oidc.mjs');
  const line = describeClient('123-abc.apps.googleusercontent.com', 'GOCSPX-very-secret');
  assert.match(line, /^OIDC client 123-abc\.apps\.googleusercontent\.com; secret 18 characters, sha256 starts [0-9a-f]{8}$/);
  assert.doesNotMatch(line, /very-secret/);
  assert.match(describeClient('123 abc', 's'), /client 123 abc \(contains spaces or unusual characters\)/);
});
