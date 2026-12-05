import { useEffect, useState } from 'react';
import { listResolutions, markResolution, stageResolution, type RecordGrant, type ResolutionEntry } from './checkpoint';
import { lockWork, requireLease } from './lease';
import { absentReceipt, isSettled, maySend, refusedSend } from './outcome-state';
import { ArrivalNote, autoResume, useCountName, useWorkspace } from './workspace';
import { hostedDevice } from './hosted';

// N-g: conflict inspection and resolution for a delegated Reviewer who counts nothing.
// Every resolution is still authorized by the server at commit: delegation, tenant and count,
// nonparticipant, current version, current session and the closure fence.
export type ReviewSummary = { id: string; itemId: string; version: number; countId: string; countName?: string; shelf: string; item: string };
export type ReviewState = { scope: string; counts: string[]; conflicts: ReviewSummary[] };
type Observation = { id: string; actor: string; recordedAt: string;
  observation: { baseRevision: number; mode: string; cartons: string; loose: string; reason: string | null; quantity: number } };
type Conflict = { id: string; version: number; itemId: string; revision: number; quantity: number | null; resolved: boolean;
  observations: Observation[]; decisions: { version: number; selected: string; quantity: number }[];
  canResolve: boolean; grant?: RecordGrant };

const describe = (o: Observation['observation']) =>
  o.mode === 'units' ? o.loose + ' units' : o.cartons + ' cartons + ' + o.loose + ' units';

export function Review({ initial, read }: { initial: ReviewState; read: (path: string) => Promise<any> }) {
  const [state, setState] = useState(initial);
  const [conflict, setConflict] = useState<Conflict>();
  const [resolutions, setResolutions] = useState<ResolutionEntry[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const key = JSON.stringify([state.scope, 'review']);
  // Production pilot: the conflict being inspected follows the user to their other devices automatically.
  const workspace = useWorkspace({ scope: state.scope, key: 'review', route: '/', state: { conflictId: conflict?.id ?? '' },
    label: `Reviewing the conflict for ${state.conflicts.find(entry => entry.id === conflict?.id)?.item ?? 'a line'}`,
    restore: value => { if (value.conflictId) void perform(() => inspect(String(value.conflictId))); },
    empty: value => !value.conflictId });
  useEffect(() => { void autoResume(state.scope, true, () => undefined); }, [state.scope]);

  useEffect(() => {
    let live = true;
    void listResolutions(key).then(found => { if (live) setResolutions(found); })
      .catch(() => { if (live) setMessage('Could not read pending resolutions on this device.'); });
    return () => { live = false; };
  }, [key]);

  // One Reviewer action at a time across this profile's tabs.
  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      requireLease();
      await navigator.locks.request('spectov-review-' + key, action);
    } catch {
      setMessage('Could not confirm the operation. Check its outcome before retrying.');
    } finally { setBusy(false); }
  }
  async function reload() {
    const response = await fetch('/api/review', { cache: 'no-store' });
    requireLease();
    if (response.status === 401) { lockWork(); return; }
    if (response.status === 403) {
      // The delegation is no longer current. Show nothing resolvable; stored intents stay listed.
      setConflict(undefined);
      setState(previous => ({ ...previous, counts: [], conflicts: [] }));
      setMessage('Your review delegation is not current. Pending resolutions remain on this device.');
      return;
    }
    if (!response.ok) throw new Error('Review unavailable');
    const next: ReviewState & { scope: string } = await response.json();
    if (next.scope !== state.scope) { lockWork(); return; }
    setState(next);
    // An inspected conflict that is no longer listed is no longer resolvable here.
    setConflict(open => open && next.conflicts.some(entry => entry.id === open.id) ? open : undefined);
  }
  // Conflict detail without locking the session on a lost delegation: 404 means no longer available.
  async function detail(id: string): Promise<Conflict | undefined> {
    const response = await fetch('/api/conflicts/' + encodeURIComponent(id), { cache: 'no-store' });
    requireLease();
    if (response.status === 401) { lockWork(); return; }
    if (response.status === 404) {
      setConflict(undefined);
      setMessage('This conflict is no longer available to you.');
      await reload();
      return;
    }
    if (!response.ok) throw new Error('Conflict unavailable');
    const found: Conflict = await response.json();
    requireLease();
    if (found.id !== id) throw new Error('Conflict does not match');
    return found;
  }
  async function inspect(id: string) {
    setConflict(undefined);
    const found = await detail(id);
    if (found) setConflict(found);
  }
  async function send(entry: ResolutionEntry, lookup: boolean) {
    if (!lookup) {
      const { disposition: known } = await markResolution(key, undefined, undefined, entry, 'unknown');
      if (!maySend('resolution', known)) {
        setResolutions(await listResolutions(key));
        setMessage(refusedSend('resolution', known));
        return;
      }
    }
    const response = await (lookup
      ? fetch('/api/operations/' + encodeURIComponent(entry.command.operationId))
      : fetch('/api/conflicts/' + encodeURIComponent(entry.conflictId) + '/resolve', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry.command) }));
    requireLease();
    if (response.status === 401) { lockWork(); return; }
    if (response.status === 403) {
      // Refused before any receipt lookup: says nothing about whether it was resolved.
      setResolutions(await listResolutions(key));
      setMessage('You are not authorized to send this now. Its outcome is unchanged.');
      return;
    }
    let disposition = 'unknown';
    if (response.ok || [409, 410].includes(response.status)) {
      const outcome = await response.json();
      if (outcome.operationId === entry.command.operationId)
        disposition = outcome.disposition === 'expired' ? 'expired-unconfirmed' : outcome.disposition;
    }
    if (lookup && disposition === 'unknown') {
      // No receipt yet: keep the previously known state, such as expired-unconfirmed.
      const stored = await listResolutions(key);
      setResolutions(stored);
      setMessage(absentReceipt('resolution',
        stored.find(item => item.command.operationId === entry.command.operationId)?.disposition ?? 'unknown'));
      return;
    }
    ({ disposition } = await markResolution(key, undefined, undefined, entry, disposition));
    setResolutions(await listResolutions(key));
    setMessage(disposition === 'resolved' ? 'Server confirmed the resolution.' : 'Resolution outcome: ' + disposition);
    if (disposition === 'resolved') { setConflict(undefined); await reload(); }
  }
  async function resolve(selected: Observation) {
    if (!conflict?.canResolve) return;
    // Reconfirm the version and take the delegated grant immediately before staging the intent.
    const latest = await detail(conflict.id);
    if (!latest) return;
    if (!latest.canResolve || !latest.grant) {
      setConflict(latest); setMessage('You can no longer resolve this conflict.'); return;
    }
    if (latest.version !== conflict.version || !latest.observations.some(o => o.id === selected.id)) {
      setConflict(latest); setMessage('The conflict changed. Compare the observations again.'); return;
    }
    const entry = await stageResolution(key, undefined, undefined, conflict.id, {
      operationId: latest.grant.signature + '.' + crypto.randomUUID(), grant: latest.grant,
      version: conflict.version, selected: selected.id });
    setResolutions(await listResolutions(key));
    if (entry.command.selected !== selected.id) {
      setMessage('A different choice is already pending for this conflict version. Check its outcome.'); return;
    }
    await send(entry, false);
  }

  return (
    <main>
      <h1>{hostedDevice() ? 'Settle disagreements' : 'Conflict review'}</h1>
      {hostedDevice() && <p className="lead">Two counters recorded different quantities for these lines. Open one, compare what each
        recorded, and choose the quantity that is right.</p>}
      <ArrivalNote />
      {workspace.panel}
      <p>Delegated counts: {state.counts.map((count, index) => <span key={count}>{index ? ', ' : ''}<CountName id={count} /></span>)}</p>
      <section aria-labelledby="open-conflicts">
        <h2 id="open-conflicts">Open conflicts</h2>
        {state.conflicts.length ? (
          <ul aria-label="Open conflicts">
            {state.conflicts.map(entry => <li key={entry.id}>
              {entry.item} · {entry.shelf} · {entry.countName ?? <CountName id={entry.countId} />} · version {entry.version}
              <button type="button" disabled={busy} onClick={() => void perform(() => inspect(entry.id))}>
                Inspect conflict for {entry.item}</button>
            </li>)}
          </ul>
        ) : <p>No open conflicts.</p>}
        <button type="button" disabled={busy} onClick={() => void perform(reload)}>Refresh conflicts</button>
      </section>
      {conflict && <section aria-label="Conflict">
        <h2>{hostedDevice() ? 'What each counter recorded' : <>Competing observations · version {conflict.version}</>}</h2>
        <p>Current official quantity {conflict.quantity ?? 'blank'} · revision {conflict.revision}</p>
        <ol aria-label="Observations">{conflict.observations.map(o => <li key={o.id}>
          <span>{o.observation.quantity} ({describe(o.observation)}) · recorded by {o.actor} · based on revision {o.observation.baseRevision}
            {o.observation.reason ? ' · reason: ' + o.observation.reason : ''}</span>
          {conflict.canResolve && <button type="button" disabled={busy}
            onClick={() => void perform(() => resolve(o))}>Choose observation {o.observation.quantity} ({o.id})</button>}
        </li>)}</ol>
        {!conflict.canResolve && <p role="status">You can review this conflict but cannot resolve it.</p>}
        {conflict.decisions.length > 0 && <p>Earlier decisions: {conflict.decisions.map(d => 'version ' + d.version + ' chose ' + d.quantity).join('; ')}</p>}
      </section>}
      {resolutions.length > 0 && <ul aria-label="Resolutions">{resolutions.map(entry => <li key={entry.command.operationId}>
        Resolution for version {entry.command.version} · {entry.disposition}{entry.superseded ? " (earlier attempt)" : ""}
        {!isSettled('resolution', entry.disposition) && !entry.superseded && <>
          <button type="button" disabled={busy || !maySend('resolution', entry.disposition)}
            onClick={() => void perform(() => send(entry, false))}>Send resolution</button>
          <button type="button" disabled={busy} onClick={() => void perform(() => send(entry, true))}>Check resolution outcome</button>
        </>}
      </li>)}</ul>}
      <p role="status" aria-label="Review status">{message}</p>
    </main>
  );
}

function CountName({ id }: { id: string }) { return <>{useCountName(id)}</>; }
