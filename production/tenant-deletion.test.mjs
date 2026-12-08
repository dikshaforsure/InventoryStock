import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { sessionCookie, sessions } from './session.mjs';

test('ordinary Coordinator sessions do not require or carry a reauthentication proof', () => {
  const secret = 'session-secret-for-unit-tests-which-is-over-32-bytes';
  const now = 1_800_000_000_000;
  const auth = sessions(secret, () => now);
  const principal = {
    tenantId: 'tenant-a', userId: 'coordinator', authenticatedAt: now - 1000,
    sessionId: randomUUID()
  };
  const issued = auth.issue(principal).split(';')[0];
  const read = auth.read({ headers: { cookie: issued } });
  assert.deepEqual(read, principal);
  const body = JSON.parse(Buffer.from(issued.split('=')[1].split('.')[0], 'base64url').toString('utf8'));
  assert.deepEqual(body, [principal.tenantId, principal.userId, principal.authenticatedAt, principal.sessionId]);
});

test('old signed session cookies with an unused fifth field remain readable', () => {
  const secret = 'session-secret-for-unit-tests-which-is-over-32-bytes';
  const now = 1_800_000_000_000;
  const auth = sessions(secret, () => now);
  const principal = {
    tenantId: 'tenant-a', userId: 'coordinator', authenticatedAt: now - 1000,
    sessionId: randomUUID()
  };
  const legacyBody = Buffer.from(JSON.stringify([
    principal.tenantId, principal.userId, principal.authenticatedAt, principal.sessionId, now - 2000
  ])).toString('base64url');
  const signature = createHmac('sha256', secret).update(legacyBody).digest('base64url');
  const legacy = auth.read({ headers: { cookie: sessionCookie + '=' + legacyBody + '.' + signature } });
  assert.deepEqual(legacy, principal);
});

test('four-field legacy session cookies remain readable', () => {
  const secret = 'session-secret-for-unit-tests-which-is-over-32-bytes';
  const now = 1_800_000_000_000;
  const auth = sessions(secret, () => now);
  const principal = {
    tenantId: 'tenant-a', userId: 'coordinator', authenticatedAt: now - 1000,
    sessionId: randomUUID()
  };
  const legacyBody = Buffer.from(JSON.stringify([
    principal.tenantId, principal.userId, principal.authenticatedAt, principal.sessionId
  ])).toString('base64url');
  const signature = createHmac('sha256', secret).update(legacyBody).digest('base64url');
  const legacy = auth.read({ headers: { cookie: sessionCookie + '=' + legacyBody + '.' + signature } });
  assert.deepEqual(legacy, principal);
});
