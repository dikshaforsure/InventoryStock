import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { availableUntil, classify, commandWindow, countGrant, day, fingerprint, verifyCountGrant, wellFormed } from '../server/commands.ts';

const secret = '00000000-0000-4000-8000-000000000000';
const p = { tenantId: 'north', userId: 'coordinator' };
const id = grant => grant.signature + '.0e3c9a52-6b7e-4f43-9a2b-3c1d5e6f7a8b';

test('I3 an identical retry replays, a changed payload is refused, no receipt executes once', () => {
  const print = fingerprint(['submit', 'Equipment room', 1]);
  const prior = { fingerprint: print, outcome: { disposition: 'submitted', revision: 2 } };
  assert.deepEqual(classify(prior, print, 0, 1), { kind: 'replay', outcome: prior.outcome });
  assert.deepEqual(classify(prior, fingerprint(['submit', 'Equipment room', 2]), 0, 1), { kind: 'mismatch' });
  assert.deepEqual(classify(undefined, print, 0, 1), { kind: 'execute' });
});

test('I3 an expired command never runs, but its retained receipt still answers', () => {
  const issued = 1_000;
  assert.deepEqual(classify(undefined, 'f', issued, issued + commandWindow - 1), { kind: 'execute' });
  assert.deepEqual(classify(undefined, 'f', issued, issued + commandWindow), { kind: 'expired' });
  assert.deepEqual(classify({ fingerprint: 'f', outcome: 1 }, 'f', issued, issued + commandWindow + day), { kind: 'replay', outcome: 1 });
  assert.equal(availableUntil(issued).getTime(), issued + 60 * day);
});

test('I3 count grants bind tenant, actor and count, and never match an item grant shape', () => {
  const grant = countGrant(secret, p, 'Equipment room', 5);
  assert.equal(verifyCountGrant(secret, p, 'Equipment room', id(grant), grant), true);
  assert.equal(verifyCountGrant(secret, { ...p, tenantId: 'south' }, 'Equipment room', id(grant), grant), false);
  assert.equal(verifyCountGrant(secret, { ...p, userId: 'counter' }, 'Equipment room', id(grant), grant), false);
  assert.equal(verifyCountGrant(secret, p, 'Other room', id(grant), grant), false);
  assert.equal(verifyCountGrant(secret, p, 'Equipment room', id(grant), { ...grant, issued: 6 }), false);
  assert.equal(verifyCountGrant(secret, p, 'Equipment room', id(countGrant(secret, p, 'Equipment room', 6)), grant), false);
  for (const bad of [undefined, 'x', grant.signature + '.not-a-uuid', id(grant) + 'a'])
    assert.equal(wellFormed(bad, grant), false);
  assert.equal(wellFormed(id(grant), { issued: 1.5, signature: grant.signature }), false);
});
