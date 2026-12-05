// The single owner of count lifecycle rules (I4, I5). Pure: callers supply facts read under lock
// and apply the decision in the same transaction. db/008-lifecycle.sql enforces the same transitions.

export type CountStatus = 'open' | 'submitted' | 'returned' | 'approved';
export type TransitionKind = 'submit' | 'return' | 'approve';
export type Count = { status: CountStatus; revision: number; isOpen: boolean };
export type RowFacts = { itemId: string; expected: number; official: number | null; reason: string | null; conflict: boolean };
export type Blocker = { itemId: string | null; kind: 'empty' | 'missing' | 'unexplained' | 'conflict' };
export type Decision =
  | { ok: true; from: CountStatus; to: CountStatus; revision: number; isOpen: boolean; reason: string | null }
  | { ok: false; disposition: 'stale-revision' | 'illegal-transition' | 'closed' | 'blocked' | 'reason-required'; blockers?: Blocker[] };

export const maxReason = 512;

// A variance is explained only by a nonblank reason on the official observation (decision 5).
export const explained = (reason: unknown): reason is string =>
  typeof reason === 'string' && reason.trim() !== '' && reason.length <= maxReason;

export function submissionBlockers(rows: readonly RowFacts[]): Blocker[] {
  if (!rows.length) return [{ itemId: null, kind: 'empty' }];
  const blockers: Blocker[] = [];
  for (const row of rows) {
    if (row.conflict) blockers.push({ itemId: row.itemId, kind: 'conflict' });
    if (row.official === null) blockers.push({ itemId: row.itemId, kind: 'missing' });
    else if (row.official !== row.expected && !explained(row.reason)) blockers.push({ itemId: row.itemId, kind: 'unexplained' });
  }
  return blockers;
}

// Recording is possible only while the count is open for counting. Submitted and Approved never accept
// a recording, so an invalidated command cannot change or reopen them.
export const acceptsRecording = (count: Count) => count.isOpen && (count.status === 'open' || count.status === 'returned');

const legal: Record<TransitionKind, { from: readonly CountStatus[]; to: CountStatus; isOpen: boolean }> = {
  submit: { from: ['open', 'returned'], to: 'submitted', isOpen: false },
  return: { from: ['submitted'], to: 'returned', isOpen: true },
  approve: { from: ['submitted'], to: 'approved', isOpen: false },
};

// Decide one transition against the exact current revision. The revision check comes first so a late
// command aimed at an earlier revision is always reported as stale, never applied to a newer one.
export function decideTransition(kind: TransitionKind, count: Count, request: { revision: number; reason?: unknown },
  rows: readonly RowFacts[]): Decision {
  if (request.revision !== count.revision) return { ok: false, disposition: 'stale-revision' };
  const rule = legal[kind];
  if (!rule.from.includes(count.status)) return { ok: false, disposition: 'illegal-transition' };
  if (kind === 'submit') {
    if (!count.isOpen) return { ok: false, disposition: 'closed' };
    const blockers = submissionBlockers(rows);
    if (blockers.length) return { ok: false, disposition: 'blocked', blockers };
  }
  let reason: string | null = null;
  if (kind === 'return') {
    if (!explained(request.reason)) return { ok: false, disposition: 'reason-required' };
    reason = request.reason.trim();
  }
  return { ok: true, from: count.status, to: rule.to, revision: count.revision + 1, isOpen: rule.isOpen, reason };
}
