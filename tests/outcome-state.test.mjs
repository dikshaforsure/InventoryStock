import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { absentReceipt, blocksNewRecord, maySend, mergeOutcome } from '../client/outcome-state.ts';

const kinds = ['record', 'resolution'];

test('I2 closed and known expiry are never weakened to unknown', () => {
  for (const kind of kinds) {
    assert.equal(mergeOutcome(kind, 'closed', 'unknown'), 'closed');
    assert.equal(mergeOutcome(kind, 'expired-unconfirmed', 'unknown'), 'expired-unconfirmed');
    assert.equal(mergeOutcome(kind, 'unknown', 'closed'), 'closed');
  }
  assert.equal(mergeOutcome('record', 'recorded', 'unknown'), 'recorded');
  assert.equal(mergeOutcome('record', 'contested', 'closed'), 'contested');
  assert.equal(mergeOutcome('resolution', 'resolved', 'unknown'), 'resolved');
  assert.equal(mergeOutcome('record', 'expired-unconfirmed', 'recorded'), 'recorded');
});

test('I3 known refusals are not dispatched again', () => {
  for (const kind of kinds) for (const known of ['closed', 'expired-unconfirmed']) assert.equal(maySend(kind, known), false);
  assert.equal(maySend('record', 'stale-revision'), true);
  assert.equal(maySend('record', 'unknown'), true);
  assert.equal(maySend('resolution', 'stale-conflict'), false);
});

test('H5-02 D-06: only a recording whose outcome may still change blocks a new Record Count', () => {
  for (const blocking of ['queued', 'unknown', 'stale-revision']) assert.equal(blocksNewRecord(blocking), true);
  for (const known of ['recorded', 'contested', 'closed', 'expired-unconfirmed']) assert.equal(blocksNewRecord(known), false);
});

test('I3 an absent receipt reports what is already known', () => {
  assert.equal(absentReceipt('record', 'unknown'), 'No receipt was found. The recording outcome is still unknown.');
  assert.equal(absentReceipt('resolution', 'expired-unconfirmed'),
    'No receipt was found. The resolution is known to be expired and unconfirmed.');
});
