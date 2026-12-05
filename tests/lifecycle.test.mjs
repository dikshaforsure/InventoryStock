import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { acceptsRecording, decideTransition, submissionBlockers } from '../server/lifecycle.ts';

const row = (over = {}) => ({ itemId: 'a', expected: 30, official: 30, reason: null, conflict: false, ...over });
const open = { status: 'open', revision: 1, isOpen: true };
const submitted = { status: 'submitted', revision: 2, isOpen: false };

test('I4 missing counts, unexplained variances and open conflicts block Submit', () => {
  assert.deepEqual(submissionBlockers([]), [{ itemId: null, kind: 'empty' }]);
  assert.deepEqual(submissionBlockers([row({ official: null })]), [{ itemId: 'a', kind: 'missing' }]);
  assert.deepEqual(submissionBlockers([row({ official: 27 })]), [{ itemId: 'a', kind: 'unexplained' }]);
  assert.deepEqual(submissionBlockers([row({ official: 27, reason: '   ' })]), [{ itemId: 'a', kind: 'unexplained' }]);
  assert.deepEqual(submissionBlockers([row({ official: 27, reason: 'Three cones damaged' })]), []);
  assert.deepEqual(submissionBlockers([row({ conflict: true })]), [{ itemId: 'a', kind: 'conflict' }]);
  // Decision 5: a conflict winner without a reason stays unexplained after the conflict closes.
  assert.deepEqual(submissionBlockers([row({ official: 27, conflict: false })]).map(b => b.kind), ['unexplained']);
  const decision = decideTransition('submit', open, { revision: 1 }, [row({ official: null }), row({ itemId: 'b' })]);
  assert.deepEqual(decision, { ok: false, disposition: 'blocked', blockers: [{ itemId: 'a', kind: 'missing' }] });
});

test('I4 only legal transitions on the exact current revision', () => {
  assert.deepEqual(decideTransition('submit', open, { revision: 1 }, [row()]),
    { ok: true, from: 'open', to: 'submitted', revision: 2, isOpen: false, reason: null });
  assert.deepEqual(decideTransition('approve', submitted, { revision: 2 }, []),
    { ok: true, from: 'submitted', to: 'approved', revision: 3, isOpen: false, reason: null });
  assert.deepEqual(decideTransition('return', submitted, { revision: 2, reason: '  Recount shelf B ' }, []),
    { ok: true, from: 'submitted', to: 'returned', revision: 3, isOpen: true, reason: 'Recount shelf B' });
  const returned = { status: 'returned', revision: 3, isOpen: true };
  assert.equal(decideTransition('submit', returned, { revision: 3 }, [row()]).ok, true);
  // Stale approval and both race orders: whichever lands second sees a newer revision.
  assert.deepEqual(decideTransition('approve', returned, { revision: 2 }, []), { ok: false, disposition: 'stale-revision' });
  assert.deepEqual(decideTransition('return', { ...submitted, status: 'approved', revision: 3 }, { revision: 2, reason: 'x' }, []),
    { ok: false, disposition: 'stale-revision' });
  for (const kind of ['return', 'approve']) assert.deepEqual(decideTransition(kind, open, { revision: 1, reason: 'x' }, []),
    { ok: false, disposition: 'illegal-transition' });
  assert.deepEqual(decideTransition('submit', submitted, { revision: 2 }, [row()]), { ok: false, disposition: 'illegal-transition' });
});

test('I4 Approved is immutable and Return needs a nonblank reason', () => {
  const approved = { status: 'approved', revision: 3, isOpen: false };
  for (const kind of ['submit', 'return', 'approve'])
    assert.deepEqual(decideTransition(kind, approved, { revision: 3, reason: 'x' }, [row()]), { ok: false, disposition: 'illegal-transition' });
  for (const reason of [undefined, null, '', '  ', 7, 'x'.repeat(513)])
    assert.deepEqual(decideTransition('return', submitted, { revision: 2, reason }, []), { ok: false, disposition: 'reason-required' });
});

test('I5 Submitted, Approved and closed counts accept no recording; an H3-closed count cannot be submitted', () => {
  assert.equal(acceptsRecording(open), true);
  assert.equal(acceptsRecording({ status: 'returned', revision: 3, isOpen: true }), true);
  assert.equal(acceptsRecording(submitted), false);
  assert.equal(acceptsRecording({ status: 'approved', revision: 3, isOpen: false }), false);
  assert.equal(acceptsRecording({ ...open, isOpen: false }), false);
  assert.deepEqual(decideTransition('submit', { ...open, isOpen: false }, { revision: 1 }, [row()]), { ok: false, disposition: 'closed' });
});
