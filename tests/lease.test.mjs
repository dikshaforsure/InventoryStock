import test from 'node:test';
import assert from 'node:assert/strict';
import { liveBudget, maximumLease } from '../client/lease.ts';

const start = { ticks: 10, wall: 100000 };
const grant = { issued: 20, serverNow: 20, expires: 5020, qualified: true };
const after = ms => ({ ticks: start.ticks + ms, wall: start.wall + ms });

test('lease starts at dispatch, expires early and activity cannot renew it', () => {
  const check = liveBudget(start, grant);
  for (const ms of [400, 2000, 3999]) assert.equal(check(after(ms)), true);
  assert.equal(check(after(4000)), false);
  assert.equal(check(after(1)), false);
  assert.equal(liveBudget(start, grant)(after(4500)), false);
  assert.equal(liveBudget(start, { ...grant, serverNow: 4500 })(start), false);
  assert.equal(liveBudget(start, { ...grant, serverNow: 19 })(start), false);
});

test('duration cap, qualification, gaps and clock anomalies fail closed', () => {
  const full = { ...grant, expires: grant.issued + maximumLease };
  assert.equal(liveBudget(start, full)(start), true);
  for (const invalid of [{ ...full, expires: full.expires + 1 }, { ...grant, qualified: false }]) {
    assert.equal(liveBudget(start, invalid)(start), false);
  }
  for (const now of [after(5001), { ...after(2), wall: start.wall - 1 },
    { ...after(2), wall: start.wall + 1200 }, { ...after(2), ticks: NaN }]) {
    const check = liveBudget(start, full);
    assert.equal(check(now), false);
    assert.equal(check(after(1)), false);
  }
});

test('an online-only lease is live only while connected and never comes back by itself', () => {
  let connected = true;
  const online = { ...grant, qualified: 'online' };
  const check = liveBudget(start, online, () => connected);
  assert.equal(check(after(400)), true);
  connected = false;
  assert.equal(check(after(800)), false);
  connected = true;
  assert.equal(check(after(1200)), false);
  assert.equal(liveBudget(start, { ...online, qualified: 'offline' }, () => true)(start), false);
  // The online-only lease keeps every other bound: it still expires early.
  assert.equal(liveBudget(start, online, () => true)(after(4000)), false);
});
