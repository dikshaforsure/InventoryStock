import { useEffect, useRef, useState } from 'react';
import { readRecoveryCheckpoint, readStaleDrafts, type Checkpoint } from './checkpoint';
import { preview } from './preview';
import { sheetLink } from './selection';

// A paused private draft reopened while its count no longer accepts counting (SPEC "Resuming a private
// workflow"). This view only reads: the draft stays on this device, outside the submission, and nothing
// here can edit, record, submit or reopen the count (I5, I8).
export type PausedState = {
  itemId: string; item: string; shelf: string; expected: number; packSize: number; official: number | null; itemRevision: number;
  countId: string; countName: string; status: 'open' | 'submitted' | 'returned' | 'approved'; countRevision: number;
  returnReason: string | null; actions: ('submit' | 'return' | 'approve')[]; signInRequired: boolean; scope: string;
};

const statusName = { open: 'Open', submitted: 'Submitted', returned: 'Returned', approved: 'Approved' } as const;
const fallback: Record<PausedState['status'], string> = {
  // H5-02 Q4: the line was retired while its count stays open.
  open: 'This line is no longer open for counting, so your draft opens read-only.',
  submitted: 'The count is submitted, so your draft opens read-only and stays outside the submission.',
  returned: 'Your access to count this line could not be confirmed, so your draft opens read-only.',
  approved: 'The count is approved and cannot be edited or reopened. Your draft is kept separately and cannot change it.',
};

export function Paused({ state }: { state: PausedState }) {
  const [draft, setDraft] = useState<Checkpoint | null>();
  const [unreadable, setUnreadable] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const key = JSON.stringify([state.scope, state.itemId]);
    const item = { id: state.itemId, revision: state.itemRevision };
    // H5-02 slice 3: a draft saved before the row changed is still this user's draft. Show the latest one,
    // with the revision it was drafted against, rather than saying the device holds none.
    readRecoveryCheckpoint(key, item)
      .then(async view => view.head ?? (await readStaleDrafts(key, item))
        .sort((a, b) => b.itemVersion - a.itemVersion || b.generation - a.generation)[0] ?? null)
      .then(setDraft, () => { setUnreadable(true); setDraft(null); });
  }, [state]);
  // Focus cannot return to an editor field that is closed, so it starts at the draft and the reason is shown.
  useEffect(() => { if (draft !== undefined) heading.current?.focus(); }, [draft]);
  const review = state.status === 'submitted' ? state.actions.filter(action => action !== 'submit') : [];
  return <main>
    <nav aria-label="Count sheet"><a href={sheetLink(state.countId)}>Back to count sheet</a></nav>
    <h1>{state.countName}</h1>
    <p aria-label="Count state">Status: {statusName[state.status]} · count revision {state.countRevision} · row revision {state.itemRevision}</p>
    {state.returnReason && state.status === 'returned' && <p aria-label="Return reason">Returned: {state.returnReason}</p>}
    <section aria-labelledby="paused-draft">
      <h2 id="paused-draft" ref={heading} tabIndex={-1}>{state.item}: your private draft</h2>
      <p role="status" aria-label="Draft disposition">{fallback[state.status]}</p>
      {draft === undefined ? <p>Reading the draft on this device…</p>
        : draft ? <dl aria-label="Draft values">
            <div><dt>Draft</dt><dd>{draft.mode === 'units' ? draft.loose + ' units' : draft.cartons + ' cartons + ' + draft.loose + ' units'}</dd></div>
            <div><dt>Preview</dt><dd>{preview(draft.mode, draft.cartons, draft.loose, state.packSize)}</dd></div>
            <div><dt>Variance reason</dt><dd>{draft.reason ?? ''}</dd></div>
            <div><dt>Drafted against row revision</dt><dd>{draft.itemVersion}</dd></div>
          </dl>
        : <p>{unreadable ? 'The draft on this device cannot be shown here. It is kept unchanged.' : 'No private draft for this line is saved on this device.'}</p>}
      <p>Official quantity {state.official ?? '—'} · expected {state.expected}</p>
    </section>
    <section aria-label="Allowed commands">
      {state.status === 'approved' ? <p><a href={sheetLink(state.countId) + '/report'}>Open final report</a></p>
        : review.length ? <p>On the count sheet you can: {review.map(action => action === 'return' ? 'Return' : 'Approve').join(', ')}.</p>
        : <p>No commands are available to you on this line now.</p>}
    </section>
  </main>;
}
