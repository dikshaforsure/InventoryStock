import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  findProductionAccount, lockCoordinatorAdministration, productionAccountStatus, removeAccount,
} from './account-removal.mjs';

const identity = { issuer: 'https://issuer.example.test', subject: 'subject-123' };
const request = { tenantId: 'pilot', userId: 'counter-1', removedBy: 'coordinator-1' };
const account = {
  issuer: identity.issuer, subject: identity.subject, role: 'counter', enabled: true, coordinator: false,
};

function mockRemovalDb({
  target = account,
  remaining = [],
  endedSessions = 2,
  anonymizedInvites = 1,
} = {}) {
  const calls = [];
  return {
    calls,
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      calls.push({ sql: normalized, params });
      if (normalized.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
      if (normalized.includes('FROM production_account a') && normalized.includes('FOR UPDATE OF a')) {
        return target ? { rowCount: 1, rows: [target] } : { rowCount: 0, rows: [] };
      }
      if (normalized.includes('JOIN count_coordinator c')) return { rowCount: remaining.length, rows: remaining };
      if (normalized.startsWith('INSERT INTO session_revocation')) return { rowCount: 1, rows: [] };
      if (normalized.startsWith('UPDATE auth_session')) return { rowCount: endedSessions, rows: [] };
      if (normalized.startsWith('INSERT INTO production_account_retirement')) return { rowCount: 1, rows: [] };
      if (normalized.startsWith('UPDATE production_invite')) {
        return {
          rowCount: anonymizedInvites,
          rows: Array.from({ length: anonymizedInvites }, (_, i) => ({ email: `removed+${i}@deleted.invalid` })),
        };
      }
      if (normalized.startsWith('DELETE FROM production_account')) return { rowCount: 1, rows: [{ user_id: request.userId }] };
      throw new Error(`Unexpected SQL in test: ${normalized}`);
    },
  };
}

function at(calls, fragment) {
  const index = calls.findIndex(call => call.sql.includes(fragment));
  assert.notEqual(index, -1, `Missing SQL: ${fragment}`);
  return index;
}

test('removal revokes sessions, retires the ID, anonymizes invite email and deletes only membership', async () => {
  const db = mockRemovalDb();
  const result = await removeAccount(db, request);
  assert.deepEqual(result, {
    userId: 'counter-1', role: 'counter', sessionsEnded: 2, invitationsAnonymized: 1,
  });
  const identityLock = db.calls.findIndex(call => call.params[0] === JSON.stringify(['production-account-identity', account.issuer, account.subject]));
  const userLock = db.calls.findIndex(call => call.params[0] === JSON.stringify(['session-user', request.tenantId, request.userId]));
  assert.notEqual(identityLock, -1);
  assert.notEqual(userLock, -1);
  const watermark = at(db.calls, 'INSERT INTO session_revocation');
  const sessions = at(db.calls, 'UPDATE auth_session');
  const retired = at(db.calls, 'INSERT INTO production_account_retirement');
  const scrub = at(db.calls, 'UPDATE production_invite');
  const deleted = at(db.calls, 'DELETE FROM production_account');
  assert.ok(identityLock < userLock && userLock < watermark && watermark < sessions &&
    sessions < retired && retired < scrub && scrub < deleted);
  assert.match(db.calls[scrub].sql, /removed\+' \|\| gen_random_uuid\(\)::text \|\| '@deleted\.invalid'/);
  const mutations = db.calls.filter(call => /^(UPDATE|DELETE|TRUNCATE)\b/i.test(call.sql))
    .map(call => call.sql.match(/^(UPDATE|DELETE|TRUNCATE)(?:\s+FROM)?\s+(\S+)/i).slice(1));
  assert.deepEqual(mutations, [
    ['UPDATE', 'auth_session'],
    ['UPDATE', 'production_invite'],
    ['DELETE', 'production_account'],
  ]);
  assert.ok(!db.calls.some(call =>
    /production_workspace|production_editor|count_assignment|count_reviewer|conflict_resolver|delegation_event|record_event|count_transition|approved_report/.test(call.sql)));
});

test('self-removal is refused before database access', async () => {
  const db = mockRemovalDb();
  await assert.rejects(removeAccount(db, { ...request, removedBy: request.userId }), /cannot remove your own account/i);
  assert.equal(db.calls.length, 0);
});

test('unknown member is refused without writes', async () => {
  const db = mockRemovalDb({ target: null });
  await assert.rejects(removeAccount(db, request), /no such account/i);
  assert.equal(db.calls.some(call => /^(INSERT|UPDATE|DELETE)\b/i.test(call.sql)), false);
});

test('the last enabled Coordinator cannot be removed', async () => {
  const db = mockRemovalDb({
    target: { ...account, role: 'coordinator', coordinator: true },
    remaining: [],
  });
  await assert.rejects(removeAccount(db, request), /last enabled Coordinator/i);
  assert.equal(db.calls.some(call => /^(INSERT|UPDATE|DELETE)\b/i.test(call.sql)), false);
  assert.equal(db.calls.some(call => call.sql.includes('production-account-identity')), false);
});

test('a Coordinator can remove another Coordinator while an enabled Coordinator remains', async () => {
  const db = mockRemovalDb({
    target: { ...account, role: 'coordinator', coordinator: true },
    remaining: [{ user_id: 'coordinator-2' }],
  });
  const result = await removeAccount(db, request);
  assert.equal(result.role, 'coordinator');
});

test('a disabled account remains removable', async () => {
  const db = mockRemovalDb({ target: { ...account, enabled: false } });
  const result = await removeAccount(db, request);
  assert.equal(result.userId, request.userId);
  assert.equal(db.calls.some(call => call.sql.includes('JOIN count_coordinator c')), false);
});

test('OIDC account lookup commits its read under a shared identity lock', async () => {
  const events = [];
  const expected = { tenantId: 'pilot', userId: 'counter-1' };
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized === 'BEGIN') { events.push('begin'); return { rows: [] }; }
          if (normalized.includes('pg_advisory_xact_lock_shared')) {
            assert.deepEqual(params, [JSON.stringify(['production-account-identity', identity.issuer, identity.subject])]);
            events.push('shared-lock');
            return { rows: [] };
          }
          if (normalized.startsWith('SELECT tenant_id AS')) {
            assert.ok(events.includes('shared-lock'));
            events.push('lookup');
            return { rowCount: 1, rows: [expected] };
          }
          if (normalized === 'COMMIT') { events.push('commit'); return { rows: [] }; }
          if (normalized === 'ROLLBACK') { events.push('rollback'); return { rows: [] }; }
          throw new Error(`Unexpected SQL: ${normalized}`);
        },
        release() { events.push('release'); },
      };
    },
  };
  assert.deepEqual(await findProductionAccount(pool, identity), expected);
  assert.deepEqual(events, ['begin', 'shared-lock', 'lookup', 'commit', 'release']);
});

test('OIDC account lookup rolls back and releases its client on query failure', async () => {
  const events = [];
  const pool = {
    async connect() {
      return {
        async query(sql) {
          const normalized = sql.replace(/\s+/g, ' ').trim();
          if (normalized === 'BEGIN') { events.push('begin'); return { rows: [] }; }
          if (normalized.includes('pg_advisory_xact_lock_shared')) { events.push('shared-lock'); return { rows: [] }; }
          if (normalized.startsWith('SELECT tenant_id AS')) throw new Error('synthetic database failure');
          if (normalized === 'ROLLBACK') { events.push('rollback'); return { rows: [] }; }
          throw new Error(`Unexpected SQL: ${normalized}`);
        },
        release() { events.push('release'); },
      };
    },
  };
  await assert.rejects(findProductionAccount(pool, identity), /synthetic database failure/);
  assert.deepEqual(events, ['begin', 'shared-lock', 'rollback', 'release']);
});

test('Coordinator administration uses the tenant lock shared with the retirement guards', async () => {
  const calls = [];
  await lockCoordinatorAdministration({ query: async (sql, params) => calls.push({ sql, params }) }, 'pilot');
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /pg_advisory_xact_lock/);
  assert.deepEqual(calls[0].params, ['production-coordinator-admin:pilot']);
});


test('account status distinguishes disabled, enabled and missing memberships', async () => {
  for (const [rows, expected] of [
    [[{ enabled: false }], 'disabled'],
    [[{ enabled: true }], 'enabled'],
    [[], 'unknown'],
  ]) {
    const calls = [];
    const status = await productionAccountStatus({ query: async (sql, params) => {
      calls.push({ sql: sql.replace(/\\s+/g, ' ').trim(), params });
      return { rows };
    } }, { tenantId: 'pilot', userId: 'counter-1' });
    assert.equal(status, expected);
    assert.match(calls[0].sql, /FROM public\.production_account WHERE tenant_id=\\$1 AND user_id=\\$2/);
    assert.deepEqual(calls[0].params, ['pilot', 'counter-1']);
  }
});

test('disabling an account locks its verified identity before disabling and revoking sessions', async () => {
  const calls = [];
  const db = { async query(sql, params = []) {
    const normalized = sql.replace(/\\s+/g, ' ').trim();
    calls.push({ sql: normalized, params });
    if (normalized.startsWith('SELECT issuer, subject FROM production_account')) {
      return { rowCount: 1, rows: [{ issuer: identity.issuer, subject: identity.subject }] };
    }
    if (normalized.includes('pg_advisory_xact_lock')) return { rowCount: 1, rows: [] };
    if (normalized.startsWith('UPDATE production_account SET enabled=false')) return { rowCount: 1, rows: [] };
    if (normalized.startsWith('INSERT INTO session_revocation')) return { rowCount: 1, rows: [] };
    if (normalized.startsWith('UPDATE auth_session')) return { rowCount: 2, rows: [] };
    throw new Error('Unexpected SQL: ' + normalized);
  } };
  const { disableAccount } = await import('./invites.mjs');
  await disableAccount(db, 'pilot', 'counter-1', 'coordinator-1');
  const identityLock = calls.findIndex(call => call.params[0] === JSON.stringify([
    'production-account-identity', identity.issuer, identity.subject,
  ]));
  const disable = calls.findIndex(call => call.sql.startsWith('UPDATE production_account SET enabled=false'));
  const revoke = calls.findIndex(call => call.sql.startsWith('INSERT INTO session_revocation'));
  const endSessions = calls.findIndex(call => call.sql.startsWith('UPDATE auth_session'));
  assert.ok(identityLock >= 0 && identityLock < disable && disable < revoke && revoke < endSessions);
});
