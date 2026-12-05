import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isKnownVersion, validVersionFields, withSchema } from '../server/checkpoint-schema.ts';

const op = 'a'.repeat(64) + '.0e3c9a52-6b7e-4f43-9a2b-3c1d5e6f7a8b';

test('I8 a draft is written at the lowest version that holds it', () => {
  assert.equal(withSchema({ loose: '5' }, 1).schemaVersion, 1);
  assert.equal(withSchema({ loose: '5', operations: [op] }, 3).schemaVersion, 3);
  const reasoned = withSchema({ loose: '27', reason: 'Two balls fl' }, 1);
  assert.deepEqual(reasoned, { loose: '27', reason: 'Two balls fl', schemaVersion: 4 });
  assert.deepEqual(withSchema({ loose: '27', reason: '  ', operations: [op] }, 3), { loose: '27', operations: [op], schemaVersion: 3 });
  // A writer that kept the previous H3 version keeps it; leaving version 4 falls back by content.
  assert.equal(withSchema({ loose: '5', schemaVersion: 4 }, 1).schemaVersion, 1);
  assert.equal(withSchema({ loose: '5', operations: [op] }, 4).schemaVersion, 3);
  assert.equal(withSchema({ loose: '5' }, 4).schemaVersion, 1);
});

test('I8 version fields are validated per version; unknown versions are never read', () => {
  assert.equal(validVersionFields({ schemaVersion: 1 }), true);
  assert.equal(validVersionFields({ schemaVersion: 1, operations: ['stray'] }), true); // as accepted before H4
  assert.equal(validVersionFields({ schemaVersion: 1, reason: 'x' }), false);
  assert.equal(validVersionFields({ schemaVersion: 3, operations: [op] }), true);
  assert.equal(validVersionFields({ schemaVersion: 3, operations: [op], reason: 'x' }), false);
  assert.equal(validVersionFields({ schemaVersion: 4, reason: 'x' }), true);
  assert.equal(validVersionFields({ schemaVersion: 4, reason: 'x', operations: [op] }), true);
  for (const reason of [undefined, '', '  ', 'x'.repeat(513), 'a\0b', 7])
    assert.equal(validVersionFields({ schemaVersion: 4, reason }), false);
  for (const version of [0, 2, 5, 9, '4', null]) {
    assert.equal(isKnownVersion(version), false);
    assert.equal(validVersionFields({ schemaVersion: version, reason: 'x' }), false);
  }
});
