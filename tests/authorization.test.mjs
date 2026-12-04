import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { permits } from '../server/authorization.ts';

const none = { session: true, recovery: false, coordinator: false, counter: false, reviewer: false, recordedInCount: false };
const actions = ['create', 'assign', 'read-count', 'submit', 'return', 'approve'];
const allowed = facts => actions.filter(action => permits(action, { ...none, ...facts }));

test('I6 each role grants only its own actions', () => {
  assert.deepEqual(allowed({}), []);
  assert.deepEqual(allowed({ coordinator: true }), ['create', 'assign', 'read-count']);
  assert.deepEqual(allowed({ counter: true }), ['read-count', 'submit']);
  assert.deepEqual(allowed({ reviewer: true }), ['read-count', 'return', 'approve']);
});

test('I6 decision 4: a Reviewer who recorded in the count may not review it', () => {
  assert.deepEqual(allowed({ reviewer: true, recordedInCount: true }), ['read-count']);
  assert.deepEqual(allowed({ reviewer: true, counter: true, recordedInCount: true }), ['read-count', 'submit']);
});

test('I6 a stale session or a recovery principal is refused every count action', () => {
  const everything = { coordinator: true, counter: true, reviewer: true };
  assert.deepEqual(allowed({ ...everything, session: false }), []);
  assert.deepEqual(allowed({ ...everything, recovery: true }), []);
});

test('H5 decision 1: a Reviewer who is or was assigned in the count, or submitted it, may not return or approve', () => {
  assert.deepEqual(allowed({ reviewer: true, assignedInCount: true }), ['read-count']);
  assert.deepEqual(allowed({ reviewer: true, counter: true, assignedInCount: true }), ['read-count', 'submit']);
  assert.deepEqual(allowed({ reviewer: true, submittedCount: true }), ['read-count']);
  assert.deepEqual(allowed({ reviewer: true, assignedInCount: false, submittedCount: false }), ['read-count', 'return', 'approve']);
});

test('H5 decision 2: only an enabled Coordinator delegates, and never through a recovery principal', () => {
  const all = { session: true, coordinator: true, counter: true, reviewer: true };
  assert.equal(permits('delegate', { ...none, coordinator: true }), true);
  for (const facts of [{ counter: true }, { reviewer: true }, { counter: true, reviewer: true }])
    assert.equal(permits('delegate', { ...none, ...facts }), false);
  assert.equal(permits('delegate', { ...none, ...all, session: false }), false);
  assert.equal(permits('delegate', { ...none, ...all, recovery: true }), false);
});
