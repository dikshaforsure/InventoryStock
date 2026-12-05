import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { countGrant, sessionGrantFor, verifySessionSignature } from '../server/commands.ts';

// H5-02 slice 5, review note R-2: the session grant's signature binds the session it names, not only the
// sign-in time. A grant whose session is altered while issued stays the same must not verify.
const secret = '00000000-0000-4000-8000-000000000000';
const p = { tenantId: 'north', userId: 'h5-counter' };
const first = 'a'.repeat(64);
const later = 'b'.repeat(64);
const id = grant => grant.signature + '.0e3c9a52-6b7e-4f43-9a2b-3c1d5e6f7a8b';

test('R-2 a session grant verifies only for the session, sign-in time, tenant, user and secret it was signed for', () => {
  const grant = sessionGrantFor(secret, p, first, 1_000);
  assert.equal(verifySessionSignature(secret, p, id(grant), grant), true);
  // The same sign-in time and signature, another session: refused.
  assert.equal(verifySessionSignature(secret, p, id(grant), { ...grant, session: later }), false);
  assert.equal(verifySessionSignature(secret, p, id(grant), { ...grant, issued: 1_001 }), false);
  assert.equal(verifySessionSignature(secret, { ...p, userId: 'h5-other' }, id(grant), grant), false);
  assert.equal(verifySessionSignature(secret, { ...p, tenantId: 'south' }, id(grant), grant), false);
  assert.equal(verifySessionSignature('10000000-0000-4000-8000-000000000000', p, id(grant), grant), false);
  // Two sessions signed in at the same moment get different signatures.
  assert.notEqual(sessionGrantFor(secret, p, later, 1_000).signature, grant.signature);
  // A malformed session or operation ID is refused before any comparison.
  assert.equal(verifySessionSignature(secret, p, id(grant), { ...grant, session: 'A'.repeat(64) }), false);
  assert.equal(verifySessionSignature(secret, p, 'x', grant), false);
});

test('R-2 a session grant never equals a count grant over the same values', () => {
  assert.notEqual(sessionGrantFor(secret, p, first, 1_000).signature, countGrant(secret, p, first, 1_000).signature);
});
