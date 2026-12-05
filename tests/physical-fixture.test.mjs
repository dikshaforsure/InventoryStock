import test from 'node:test';
import assert from 'node:assert/strict';
import { physicalAuthority, physicalRecovery } from './physical-fixture.mjs';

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

test('physical recovery consumes its credential and requires the in-memory page key afterward', async () => {
  const principal = { tenantId: 'north', userId: 'counter', authenticatedAt: Date.now() };
  const exchange = physicalRecovery(request => request.get('cookie') === 'provisioned' ? principal : null);
  const item = { id: 'fixture-item', revision: 1 };
  const request = ({ cookie, key } = {}) => ({ get: name => name === 'cookie' ? cookie : key });
  const provisioned = request({ cookie: 'provisioned' });
  assert.equal(await exchange.beginRecovery(request()), null);
  assert.equal(exchange.reauthenticate(provisioned), null);
  const key = await exchange.beginRecovery(provisioned, item);
  assert.equal(typeof key, 'string');
  assert.equal(await exchange.beginRecovery(provisioned), null);
  assert.equal(exchange.reauthenticate(provisioned), null);
  assert.equal(exchange.reauthenticate(request({ key })), null);
  assert.deepEqual(exchange.reauthenticate(request({ cookie: 'provisioned', key })), { ...principal, recoveryItem: item });
});
