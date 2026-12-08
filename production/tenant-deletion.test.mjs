import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { hasFreshAuthentication } from './tenant-deletion.mjs';
import { sessionCookie, sessions } from './session.mjs';

test('inventory deletion requires a recent reauthentication proven by a verified ID-token auth_time', () => {
  const now = 1_800_000_000_000;
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: now }, now), true);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: now - 300_000 }, now), true);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: now - 300_001 }, now), false);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: now + 30_000 }, now), true);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: now + 30_001 }, now), false);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now }, now), false);
  assert.equal(hasFreshAuthentication({ authenticatedAt: now, reauthenticatedAt: 1.5 }, now), false);
});

test('the reauthentication proof is signed into the session and legacy cookies remain readable', () => {
  const secret = 'session-secret-for-unit-tests-which-is-over-32-bytes';
  const now = 1_800_000_000_000;
  const auth = sessions(secret, () => now);
  const principal = {
    tenantId: 'tenant-a', userId: 'coordinator', authenticatedAt: now - 1000,
    sessionId: randomUUID(), reauthenticatedAt: now - 2000
  };
  const issued = auth.issue(principal).split(';')[0];
  const read = auth.read({ headers: { cookie: issued } });
  assert.deepEqual(read, principal);

  const legacyBody = Buffer.from(JSON.stringify([
    principal.tenantId, principal.userId, principal.authenticatedAt, principal.sessionId
  ])).toString('base64url');
  const signature = createHmac('sha256', secret).update(legacyBody).digest('base64url');
  const legacy = auth.read({ headers: { cookie: sessionCookie + '=' + legacyBody + '.' + signature } });
  assert.deepEqual(legacy, {
    tenantId: principal.tenantId, userId: principal.userId,
    authenticatedAt: principal.authenticatedAt, sessionId: principal.sessionId
  });
});
