import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { DEFAULT_INVENTORY_NAME, normalizeInventoryName, resolveMembership } from './registration.mjs';

const previousRegistration = process.env.COORDINATOR_REGISTRATION;
before(() => { process.env.COORDINATOR_REGISTRATION = 'true'; });
after(() => { if (previousRegistration === undefined) delete process.env.COORDINATOR_REGISTRATION;
  else process.env.COORDINATOR_REGISTRATION = previousRegistration; });

function mockPool({ existing = null, failAt } = {}) {
  const statements = [];
  const client = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push({ sql: normalized, params });
      if (normalized === 'BEGIN' || normalized === 'COMMIT' || normalized === 'ROLLBACK' || normalized.startsWith('SET LOCAL') ||
          normalized.startsWith('SELECT pg_advisory_xact_lock')) return { rowCount: null, rows: [] };
      if (normalized.includes('FROM production_account WHERE issuer=$1 AND subject=$2 FOR SHARE'))
        return existing ? { rowCount: 1, rows: [existing] } : { rowCount: 0, rows: [] };
      if (failAt && normalized.includes(failAt)) throw new Error('synthetic failure');
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  return { statements, async connect() { return client; } };
}

const identity = { issuer: 'https://issuer.example.test', subject: 'subject-1', email: 'owner@example.test' };

test('new empty inventory, display name and Coordinator grant share one transaction', async () => {
  const pool = mockPool();
  const result = await resolveMembership(pool, identity, 'empty', undefined, '  My Warehouse  ');
  assert.equal(result.userId, 'coordinator');
  const tenant = pool.statements.find(entry => entry.sql.startsWith('INSERT INTO production_tenant'));
  assert.deepEqual(tenant.params.slice(1), ['My Warehouse']);
  assert.ok(pool.statements.some(entry => entry.sql.startsWith('INSERT INTO count_coordinator')));
  assert.equal(pool.statements.at(-1).sql, 'COMMIT');
});

test('existing identity returns to its tenant without changing its inventory name', async () => {
  const pool = mockPool({ existing: { tenantId: 'old-tenant', userId: 'owner', enabled: true } });
  const result = await resolveMembership(pool, identity, 'sample', undefined, 'A different name');
  assert.deepEqual(result, { tenantId: 'old-tenant', userId: 'owner' });
  assert.equal(pool.statements.some(entry => entry.sql.startsWith('INSERT INTO production_tenant')), false);
  assert.equal(pool.statements.at(-1).sql, 'COMMIT');
});

test('sample catalog is initialized in the same transaction as tenant and Coordinator', async () => {
  const pool = mockPool();
  await resolveMembership(pool, identity, 'sample', undefined, 'My Warehouse');
  assert.equal(pool.statements.filter(entry => entry.sql.startsWith('INSERT INTO catalog_item')).length, 8);
  assert.ok(pool.statements.some(entry => entry.sql.startsWith('INSERT INTO count_coordinator')));
  assert.equal(pool.statements.at(-1).sql, 'COMMIT');
});

test('failed Coordinator creation rolls back the entire new inventory', async () => {
  const pool = mockPool({ failAt: 'INSERT INTO count_coordinator' });
  await assert.rejects(resolveMembership(pool, identity, 'empty', undefined, 'My Warehouse'), /synthetic failure/);
  assert.equal(pool.statements.at(-1).sql, 'ROLLBACK');
});

test('inventory name defaults to a general name and rejects unsafe or overlong values', () => {
  assert.equal(normalizeInventoryName(undefined), DEFAULT_INVENTORY_NAME);
  assert.equal(normalizeInventoryName('   '), DEFAULT_INVENTORY_NAME);
  assert.equal(normalizeInventoryName('  My Warehouse  '), 'My Warehouse');
  assert.equal(normalizeInventoryName('x'.repeat(81)), null);
  assert.equal(normalizeInventoryName('bad\nname'), null);
});
