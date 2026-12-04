import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { acknowledged, edited, initialInput, isStaleHead, isStaleInput, isUnsaved, recordingConfirmed,
  saveBase, shown, unconfirmed } from '../client/draft-state.ts';

const facts = (itemRevision, headRevision, hasInput = true) => ({ itemRevision, headRevision, hasInput });
const units = loose => ({ mode: 'units', cartons: '', loose });

test('I1 input begun before the row changed stays stale through later edits and saves', () => {
  let state = edited(initialInput(1, false), facts(1, undefined, false));
  assert.equal(isStaleInput(state, facts(2, undefined)), true);
  state = edited(state, facts(2, undefined));
  assert.equal(state.revision, 1);
  assert.equal(saveBase(state, facts(2, undefined)), 1);
  state = acknowledged(unconfirmed(state), state.epoch, 1, true);
  assert.equal(isStaleHead(facts(2, 1)), true);
  assert.equal(isStaleInput(state, facts(2, 1)), false);
});

test('I1 editing a stale synced view keeps its revision', () => {
  const state = edited(shown(initialInput(2, false), 1, false), facts(2, undefined));
  assert.equal(state.revision, 1);
  assert.equal(isStaleInput(state, facts(2, undefined)), true);
});

test('I1 new typing on a current view takes the current revision', () => {
  const state = edited(initialInput(1, true), facts(3, 3, false));
  assert.equal(state.revision, 3);
  assert.equal(isStaleInput(state, facts(3, 3)), false);
});

test('I2 a completion acknowledges only the input it started from', () => {
  const first = edited(initialInput(1, false), facts(1, undefined, false));
  const later = edited(first, facts(1, undefined));
  assert.equal(acknowledged(later, first.epoch, 1, true), later);
  assert.equal(isUnsaved(acknowledged(later, later.epoch, 1, true)), false);
  assert.equal(isUnsaved(acknowledged(later, later.epoch, 1, false)), true);
});

test('I1 a confirmed recording moves only the exact recorded input', () => {
  const state = edited(initialInput(1, false), facts(1, undefined, false));
  const command = { ...units('5'), baseRevision: 1 };
  assert.equal(recordingConfirmed(state, units('5'), command, 2).revision, 2);
  assert.equal(recordingConfirmed(state, units('8'), command, 2).revision, 1);
  assert.equal(recordingConfirmed({ ...state, revision: 0 }, units('5'), command, 2).revision, 0);
});

test('I1/I2 a recording confirms the visible input only if its variance reason was the one sent', () => {
  const state = initialInput(1, true);
  const command = { ...units('27'), baseRevision: 1, reason: 'Three cones damaged' };
  assert.equal(recordingConfirmed(state, { ...units('27'), reason: ' Three cones damaged ' }, command, 2).revision, 2);
  assert.equal(recordingConfirmed(state, { ...units('27'), reason: 'Two damaged' }, command, 2).revision, 1);
  assert.equal(recordingConfirmed(state, { ...units('27'), reason: '' }, command, 2).revision, 1);
  // A blank reason is sent as none.
  assert.equal(recordingConfirmed(state, { ...units('27'), reason: '   ' }, { ...command, reason: null }, 2).revision, 2);
  assert.equal(recordingConfirmed(state, units('27'), { ...command, reason: null }, 2).revision, 2);
});
