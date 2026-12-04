import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { contextKey, decodeContext, defaults, encodeContext } from '../client/navigation.ts';

test('I8 a saved sheet context restores filter, sort and anchor for its own count', () => {
  const saved = { ...defaults('c1'), filter: 'uncounted', sort: 'item', anchor: 'c1/north-balls' };
  assert.deepEqual(decodeContext(encodeContext(saved), 'c1'), { context: saved, writable: true });
  assert.deepEqual(decodeContext(encodeContext(saved), 'c2'), { context: null, writable: true });
  assert.notEqual(contextKey('["north","a"]', 'c1'), contextKey('["north","b"]', 'c1'));
});

test('I8 malformed contexts are ignored, and another version is preserved untouched', () => {
  for (const raw of [null, '{', '[]', 'null', JSON.stringify({ ...defaults('c1'), filter: 'everything' }),
    JSON.stringify({ ...defaults('c1'), anchor: 'x'.repeat(129) })])
    assert.deepEqual(decodeContext(raw, 'c1'), { context: null, writable: true });
  for (const schemaVersion of [2, 99])
    assert.deepEqual(decodeContext(JSON.stringify({ ...defaults('c1'), schemaVersion }), 'c1'), { context: null, writable: false });
});
