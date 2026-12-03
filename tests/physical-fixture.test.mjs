import test from 'node:test';
import assert from 'node:assert/strict';
import { physicalAuthority } from './physical-fixture.mjs';

test('physical fixture binds the original grant to its profile, origin, Edge build and qualified target', () => {
  const headers = {
    host: '127.0.0.1:4173',
    cookie: 'unused=1; spectov_h2d_physical=secret',
    'sec-ch-ua-full-version-list': '"Chromium";v="150.0.0.0", "Microsoft Edge";v="150.1.2.3"',
  };
  const request = values => ({ get: name => values[name] });
  const issued = Date.now();
  const authorize = physicalAuthority('secret', '150.1.2.3', () => true, issued);
  const principal = { tenantId: 'north', userId: 'counter', authenticatedAt: issued };
  assert.deepEqual(authorize(request(headers)), principal);
  assert.deepEqual(authorize(request(headers)), principal);
  assert.equal(physicalAuthority('secret', '150.1.2.3', () => true, issued - 86400000)(request(headers)), null);
  for (const invalid of [
    { host: 'localhost:4173' }, { cookie: '' }, { cookie: 'spectov_h2d_physical=old' },
    { 'sec-ch-ua-full-version-list': '' }, { 'sec-ch-ua-full-version-list': '"Microsoft Edge";v="150.1.2.4"' },
  ]) assert.equal(authorize(request({ ...headers, ...invalid })), null);
  for (const check of [() => false, () => { throw Error('inventory unavailable'); }])
    assert.equal(physicalAuthority('secret', '150.1.2.3', check, issued)(request(headers)), null);
});
