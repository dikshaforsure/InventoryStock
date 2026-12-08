/// <reference types="vite/client" />

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { acknowledged, edited, initialInput, isStaleHead, isStaleInput, isUnsaved, recordingConfirmed,
  saveBase, shown, unconfirmed, type InputState } from './draft-state';
import { createRoot } from 'react-dom/client';
import {
  activateArchivedCheckpoint, advanceRecordedCheckpoint, advanceReviewedDraft, claimCheckpoint, discardLine, discardLocalWork, getEditorToken,
  hasLocalWork, readLineWork, type LineWork, IncompatibleCheckpointError, publishWithClaim, readArchivedCheckpoints, readCheckpoint, readForkParent,
  isRecoverable, listRecords, readRecoveryCheckpoint, readStaleDrafts, StaleCheckpointError, verifyCheckpoint, writeCheckpoint,
  type Checkpoint, type CheckpointRef, type CheckpointView, type Draft, type DraftChoice, type Focus, type Mode, type PendingRecord,
} from './checkpoint';
import { preview } from './preview';
import { beginLease, lockWork, lockedMessage, onlineOnly, onlineOnlyNotice, requireLease, sample, type Grant } from './lease';
import './style.css';
import { Recording } from './recording';
import { Review, type ReviewState } from './review';
import { CountsApp, isCountsRoute } from './counts';
import { Framed } from './shell';
import { hostedDevice } from './hosted';
import { recallLive, remember } from './offline';
import { useEditor, viewOnlyText } from './editor';
import { announceLine, ArrivalNote, deviceName, serverEntries, useCountName, useHosted, when } from './workspace';
import { selectedItem, sheetLink, withSelection } from './selection';
import { Paused, type PausedState } from './paused';
import { adoptScope, isSignedOutPage, SignedOut, SignInAgain, SignOutButton } from './session';

type Item = {
  id: string;
  stocktake: string;
  shelf: string;
  item: string;
  expected_quantity: number;
  frozen_pack_size: number;
  official_quantity: number | null;
  revision: number;
  scope: string;
  lease: Grant;
  // H4: the count this line belongs to, when it has one.
  count?: { countId: string; status: string; revision: number; returnReason: string | null; signInRequired: boolean };
};

function localKey(item: Item) {
  return JSON.stringify([item.scope, item.id]);
}

let recoveryKey: string | undefined;
function recoveryHeaders() {
  return recoveryKey ? { 'x-spectov-recovery-key': recoveryKey } : undefined;
}

async function protectedJson(response: Response) {
  if (response.status === 401 || response.status === 403) lockWork();
  if (!response.ok) throw new Error('Request failed');
  const value = await response.json();
  requireLease();
  return value;
}

async function sendJson(url: string, method: string, data: unknown) {
  requireLease();
  const response = await fetch(url, {
    method, headers: { ...recoveryHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  return protectedJson(response);
}

async function receiveJson(url: string) {
  requireLease();
  const response = await fetch(url, { headers: recoveryHeaders() });
  return protectedJson(response);
}

async function validateRecovery(item: Item, options: { signal?: AbortSignal; allowOffline?: boolean } = {}) {
  const { signal, allowOffline } = options;
  const response = await fetch('/api/recovery-validation', {
    method: 'POST',
    headers: { ...recoveryHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemId: item.id, itemVersion: item.revision }),
    signal,
  }).catch(error => {
    if (!allowOffline || !(error instanceof TypeError)) throw error;
    return null;
  });
  if (!response) {
    requireLease();
    return;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) lockWork();
    throw new Error(lockedMessage);
  }
  const result = await response.json();
  if (result.itemId !== item.id || result.itemVersion !== item.revision ||
      result.scope !== item.scope || result.authenticatedAt !== item.lease.issued) {
    lockWork();
    throw new Error(lockedMessage);
  }
}

// H5-02 N-8, Q7: the discard confirmation names how much would go, never what it holds.
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
function describeLineWork(work: LineWork) {
  return `This device holds ${plural(work.drafts, 'draft', 'drafts')} and ${plural(work.unsettled, 'command', 'commands')} the server has not confirmed`
    + (work.unknown ? `, of which ${work.unknown} ${work.unknown === 1 ? 'has' : 'have'} an unknown outcome: ${work.unknown === 1 ? 'it was' : 'they were'} sent and may already have been carried out.` : '.');
}

// H5-02 Q7: a line this account can no longer open. Its work on this device stays locked and is never sent;
// it returns if the same account gets access back. The owner may discard it with identity proof only: the
// server confirms that this same account is signed in now. Server records are untouched.
function UnavailableLine({ itemId }: { itemId: string }) {
  const [line, setLine] = useState<{ key: string; scope: string; work: LineWork }>();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => {
    const start = sample();
    let live = true;
    void (async () => {
      const response = await fetch('/api/session/grant', { cache: 'no-store' });
      if (!response.ok || !live) return;
      const { scope, lease }: { scope: string; lease: Grant } = await response.json();
      beginLease(start, lease, () => { if (live) { setLine(undefined); setStatus(lockedMessage); } });
      if (!adoptScope(scope, lease.issued)) return;
      const key = JSON.stringify([scope, itemId]);
      const work = await readLineWork(key);
      if (live && (work.drafts || work.unsettled)) setLine({ key, scope, work });
    })().catch(() => { /* nothing to offer */ });
    return () => { live = false; };
  }, [itemId]);
  async function discard() {
    if (!line) return;
    setBusy(true);
    try {
      const response = await fetch('/api/session/grant', { cache: 'no-store' });
      if (!response.ok || (await response.json()).scope !== line.scope) throw new Error(lockedMessage);
      await discardLine(line.key);
      setLine(undefined);
      setStatus('Discarded. None of your work for this line is left on this device.');
    } catch {
      setStatus('Could not discard. Your work is still saved on this device.');
    } finally { setBusy(false); setConfirming(false); }
  }
  return <>
    {line && <section aria-label="Work saved on this device">
      <p>{describeLineWork(line.work)} You can no longer open this line, so it stays locked here and is never sent.
        It opens again if your access returns.</p>
      {!confirming && <button type="button" disabled={busy} onClick={() => setConfirming(true)}>Discard this line's work on this device</button>}
      {confirming && <section role="alertdialog" aria-labelledby="discard-line-title" aria-describedby="discard-line-text">
        <h2 id="discard-line-title">Discard work saved on this device?</h2>
        <p id="discard-line-text">{describeLineWork(line.work)} This device holds the only copy of drafts that were not synced and of
          commands that were not sent. Discarding them cannot be undone. Work already synced or recorded stays on the server.</p>
        <button type="button" disabled={busy} onClick={() => void discard()}>Discard permanently</button>
        <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Keep my work</button>
      </section>}
    </section>}
    {status && <p role="status" aria-label="Discard status">{status}</p>}
  </>;
}

function App() {
  const [loaded, setLoaded] = useState<{ item: Item; view: CheckpointView; token?: string; empty: boolean }>();
  const [review, setReview] = useState<ReviewState>();
  const [paused, setPaused] = useState<PausedState>();
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const start = sample();
    const recovery = new AbortController();
    let cancelled = false;
    let active = false;
    const locked = () => {
      active = false;
      cancelled = true;
      recovery.abort();
      recoveryKey = undefined;
      document.documentElement.dataset.protected = 'locked';
      setLoaded(undefined);
      setReview(undefined);
      setPaused(undefined);
      setError(lockedMessage);
    };
    const check = () => {
      if (!active) return;
      try { requireLease(); } catch { /* lockWork has obscured the editor */ }
    };
    const end = () => { cancelled = true; lockWork(); locked(); };
    const visibility = () => {
      if (document.hidden) document.documentElement.dataset.protected = 'hidden';
      else {
        check();
        if (document.documentElement.dataset.protected === 'hidden' && active) {
          delete document.documentElement.dataset.protected;
        }
      }
    };
    window.addEventListener('pagehide', end);
    document.addEventListener('freeze', end);
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', visibility);
    const timer = window.setInterval(check, 500);
    // Hosted: offline, the line opens from what this device last received, while its 24-hour lease lasts.
    const keptKey = 'item' + location.search;
    let offlineItem: Item | null = null;
    const conflictReview = new URLSearchParams(location.search).has('conflicts');
    // The resolver screen must also open for someone who has a counting assignment.
    const initial = conflictReview ? Promise.resolve(new Response(null, { status: 404 }))
      : fetch(withSelection('/api/item'), { cache: 'no-store' });
    initial
      .catch(() => {
        offlineItem = recallLive<Item>(keptKey);
        if (!offlineItem && !cancelled) setError(lockedMessage);
        return null;
      })
      .then(async response => {
        if (!response) return offlineItem as Item | null;
        if (response.status === 428) {
          const exchanged = await fetch(withSelection('/api/recovery-exchange'), { method: 'POST', signal: recovery.signal });
          if (!exchanged.ok) throw new Error(lockedMessage);
          const { recoveryKey: key, ...item }: Item & { recoveryKey?: string } = await exchanged.json();
          if (cancelled) return null;
          if (typeof key !== 'string' || !key) throw new Error(lockedMessage);
          // Recovery restores one verified item; a different selected item stays closed here.
          if (selectedItem && item.id !== selectedItem) throw new Error('Item unavailable');
          recoveryKey = key;
          return item;
        }
        if (response.status === 404 && selectedItem) {
          // H4: the selected line no longer accepts counting; reopen its paused draft read-only.
          const state = await fetch('/api/paused?itemId=' + encodeURIComponent(selectedItem), { cache: 'no-store', signal: recovery.signal });
          if (state.ok) {
            const { lease, ...next }: PausedState & { lease: Grant } = await state.json();
            if (!cancelled) {
              beginLease(start, lease, locked);
              if (!adoptScope(next.scope, lease.issued)) return null;
              active = true;
              visibility();
              setPaused(next);
            }
            return null;
          }
          if (state.status === 401) throw new Error(lockedMessage);
        }
        if (response.status === 404) {
          // N-g: a delegated Reviewer counts nothing; other users still get "Item unavailable".
          const delegated = await fetch('/api/review', { cache: 'no-store', signal: recovery.signal });
          if (!delegated.ok) throw new Error('Item unavailable');
          const { lease, ...state }: ReviewState & { lease: Grant } = await delegated.json();
          if (!cancelled) {
            beginLease(start, lease, locked);
            if (!adoptScope(state.scope, lease.issued)) return null;
            active = true;
            visibility();
            setReview(state);
          }
          return null;
        }
        if (!response.ok) throw new Error('Item unavailable');
        const item: Item = await response.json();
        if (!cancelled) await validateRecovery(item, { signal: recovery.signal });
        remember(keptKey, item);
        return item;
      })
      .then(async item => {
        if (!item || cancelled) return;
        beginLease(start, item.lease, locked);
        if (!adoptScope(item.scope, item.lease.issued)) return;
        active = true;
        visibility();
        // Q8: read before anything of this page is written, so only earlier work counts.
        const empty = !await hasLocalWork(item.scope);
        let view = await readRecoveryCheckpoint(localKey(item), item);
        const token = await getEditorToken();
        if (token) view = await claimCheckpoint(view, item, token).catch(() => view);
        requireLease();
        if (!cancelled) setLoaded({ item, view, token, empty });
      })
      .catch(error => {
        if (!cancelled && error?.message === lockedMessage) locked();
        if (!cancelled && error?.message === 'Item unavailable') setUnavailable(true);
        if (!cancelled) setError(error instanceof IncompatibleCheckpointError
          || error?.message === lockedMessage ? error.message : 'Could not load the count sheet or recover its draft.');
        // Production pilot: someone with no line to open here (a Coordinator, a Reviewer) belongs on My Counts.
        // Only the hosted server answers /api/workspace, so the accepted error stays as it was elsewhere.
        if (!cancelled && error?.message !== lockedMessage && !new URLSearchParams(location.search).has('item')) {
          fetch('/api/workspace', { cache: 'no-store' }).then(response => {
            if (!cancelled && response.ok && response.headers.get('content-type')?.includes('json')) location.replace('/#/counts');
          }).catch(() => undefined);
        }
      });
    return () => {
      cancelled = true;
      recovery.abort();
      clearInterval(timer);
      window.removeEventListener('pagehide', end);
      document.removeEventListener('freeze', end);
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  // Production pilot: a way back to sign-in from the lock. The shell worker serves '/' from its cache,
  // so only /login reaches the identity provider. It sits outside the alert, whose text is unchanged.
  // H5-02 Q7: a line the account can no longer open offers the deliberate discard of its device work.
  if (error) return <><main role="alert">{error}{onlineOnly() && <p aria-label="Device mode">{onlineOnlyNotice}</p>}</main>
    {error === lockedMessage ? <SignInAgain /> : <p><a href="/#/counts">Go to My Counts</a></p>}
    {unavailable && selectedItem && <UnavailableLine itemId={selectedItem} />}</>;
  // The session controls follow the page's own controls, so the existing document order is unchanged.
  if (paused) return <div className="protected-editor"><Paused state={paused} /><SignOutButton /></div>;
  if (review) return <div className="protected-editor"><Review initial={review} read={receiveJson} /><SignOutButton /></div>;
  if (!loaded) return <main role="status">Loading count sheet…</main>;
  return <div className="protected-editor"><Editor item={loaded.item} entry={loaded.view} token={loaded.token} empty={loaded.empty}
    onRevision={item=>setLoaded(previous=>previous && {...previous,item})} /><SignOutButton /></div>;
}

function Editor({ item, entry, token, empty, onRevision }: {
  item: Item; entry: CheckpointView; token?: string; empty: boolean; onRevision:(item:Item)=>void;
}) {
  // Production pilot: counts set up in the app are stored under their ID; show the count's name instead.
  const countTitle = useCountName(item.stocktake);
  const initial = entry.head;
  const [view, setView] = useState(entry);
  const [lostClaim, setLostClaim] = useState(false);
  // December 6, 2026 (hosted): one editor for this line across all the account's tabs and devices. The first to open
  // it edits; any other opens it view-only, follows the synced draft and can take ownership.
  // December 6, 2026 (fourth decision): input typed offline is marked on this device until it is synced. Reconnected,
  // this tab then takes the line back (see useEditor) so that work syncs and the other device follows it.
  const offlineKey = 'spectov-line-offline:' + localKey(item);
  const reclaimRef = useRef<() => boolean>(() => false);
  const lineEditor = useEditor(hostedDevice() && token ? 'line:' + item.id : undefined, () => reclaimRef.current());
  const writable = Boolean(token && view.claim?.token === token && !lostClaim) && !lineEditor.readOnly;
  const key = localKey(item);
  const [draft, setDraft] = useState<Draft>(initial ?? {
    mode: 'cartons', cartons: '', loose: '', focus: null,
  });
  const [status, setStatus] = useState(initial ? 'Saved on this device' : '');
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState(initial);
  const [remoteStatus, setRemoteStatus] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [parent, setParent] = useState<CheckpointRef | null>(null);
  const [restoreFocus, setRestoreFocus] = useState(initial?.focus);
  const [choices, setChoices] = useState<{
    local: DraftChoice[]; remote: CheckpointRef[]; incompatible: boolean;
  }>();
  const [recoveryStatus, setRecoveryStatus] = useState('');
  const [recovering, setRecovering] = useState(false);
  const [staleDrafts, setStaleDrafts] = useState<Checkpoint[]>([]);
  const [sentHead, setSentHead] = useState(false);
  // One draft operation at a time in this tab: save, sync, queue or send, open, take over, continue.
  const [recordingBusy, setRecordingBusy] = useState(false);
  // The view the editor shows now, for completions that captured an earlier one.
  const viewRef = useRef(view);
  viewRef.current = view;
  const [showEarlier, setShowEarlier] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [discardWork, setDiscardWork] = useState<LineWork>();
  // N-8: counted when the confirmation opens, so it names unknown-outcome commands too.
  useEffect(() => {
    if (!confirmDiscard) { setDiscardWork(undefined); return; }
    let live = true;
    readLineWork(key).then(work => { if (live) setDiscardWork(work); }, () => {});
    return () => { live = false; };
  }, [confirmDiscard, key]);
  const [reviewStatus, setReviewStatus] = useState('');
  const cartonsInput = useRef<HTMLInputElement>(null);
  const looseInput = useRef<HTMLInputElement>(null);
  const focus = useRef<Focus | null>(initial?.focus ?? null);
  // What is known about the visible input. Changed only through draft-state transitions, and held
  // in a ref so that completions read it without waiting for a render.
  const input = useRef(initialInput(item.revision, Boolean(initial)));
  const [, setInputVersion] = useState(0);
  function applyInput(next: InputState) {
    input.current = next;
    setInputVersion(version => version + 1);
  }
  // The input on screen now, for completions that began before later edits.
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const hasInput = draft.cartons !== '' || draft.loose !== '' || (draft.reason ?? '') !== '';
  const facts = { itemRevision: item.revision, headRevision: local?.itemVersion, hasInput };
  // D-02: the visible draft, or input begun before the row changed, needs an explicit choice.
  const staleHead = isStaleHead(facts);
  // Input typed since the last save or load. A review choice must never silently replace it.
  const unsaved = isUnsaved(input.current);
  const staleInput = isStaleInput(input.current, facts);
  const stale = staleHead || staleInput;
  const operating = saving || syncing || recovering || recordingBusy;
  const describeDraft = (d: Draft) => (d.mode === 'units' ? d.loose + ' units' : d.cartons + ' cartons + ' + d.loose + ' units') +
    (d.reason?.trim() ? ' · reason: ' + d.reason.trim() : '');
  const editable = writable && !staleHead;
  // Owner decision, December 5, 2026: on the hosted server the draft saves as it is typed, syncs whenever online,
  // and the other device opens the latest synced draft by itself. Every save, sync and open is the same
  // operation the buttons perform, with the same claim, lease, revision and authorization checks.
  const hosted = useHosted();
  const syncedKey = 'spectov-line-synced:' + key;
  const saveRef = useRef(save);
  saveRef.current = save;
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    if (!hosted || !writable || !unsaved || operating || !editable) return;
    const timer = window.setTimeout(() => { if (isUnsaved(input.current)) void saveRef.current(); }, 700);
    return () => clearTimeout(timer);
  }, [hosted, draft, writable, unsaved, operating, editable]);
  const head = local ? local.source + ':' + local.generation : '';
  reclaimRef.current = () => {
    if (!localStorage.getItem(offlineKey)) return false;
    if (isUnsaved(input.current) || (local && local.itemVersion === item.revision && localStorage.getItem(syncedKey) !== head)) return true;
    // This tab's own draft is synced, or was overtaken by a recording: nothing left to bring back. (Another tab of this
    // device that holds no draft of its own leaves the mark to the tab that made it.)
    if (local) localStorage.removeItem(offlineKey);
    return false;
  };
  useEffect(() => {
    if (!hosted || !writable || !local || !status.startsWith('Saved') || localStorage.getItem(syncedKey) === head) return;
    if (remoteStatus.startsWith('Synced')) {
      localStorage.setItem(syncedKey, head);
      localStorage.removeItem(offlineKey);
      announceLine(item.id, `Counting ${item.item}`, { source: local.source, generation: local.generation });
      return;
    }
    const go = () => { if (navigator.onLine && !syncing) void syncRef.current(); };
    if (!remoteStatus && !operating) go();
    addEventListener('online', go);
    const timer = window.setInterval(go, 30000);
    return () => { removeEventListener('online', go); clearInterval(timer); };
  }, [hosted, writable, local, status, remoteStatus, operating, syncing, head]);
  // Live sync between the account's devices (hosted). While this line is open, every few seconds and on focus,
  // reconnecting or returning to the tab: (1) the official row is re-read, so a count recorded on another device
  // shows here at once (a draft begun before it then needs the accepted D-02 choice); (2) the latest draft another
  // device synced for this line opens here, unless this device has input not yet saved, or saved work of the
  // current revision still on its way to the server (that one syncs next, and the newest synced draft wins).
  const adoptedKey = 'spectov-line-adopted:' + key;
  const latestItem = useRef(item);
  latestItem.current = item;
  const operatingRef = useRef(operating);
  operatingRef.current = operating;
  const openRef = useRef(openDraft);
  openRef.current = openDraft;
  const refreshRef = useRef(refreshItem);
  refreshRef.current = refreshItem;
  const showRef = useRef(showDraft);
  showRef.current = showDraft;
  // December 6, 2026: a tab that only views this line (another tab on this device is editing it) follows the
  // newest draft synced from any device, for display only: it saves nothing and claims nothing.
  const viewedRemote = useRef('');
  useEffect(() => {
    if (!hosted || !token) return;
    let busy = false;
    let live = true;
    const tick = async () => {
      if (busy || !live || !navigator.onLine || document.visibilityState !== 'visible' || operatingRef.current) return;
      busy = true;
      try {
        const before = latestItem.current.revision;
        await refreshRef.current().catch(() => undefined);
        if (latestItem.current.revision !== before) return; // re-render first; adopt on the next tick
        const entries = await serverEntries(true);
        const entry = entries?.find(candidate => candidate.key === 'line:' + item.id);
        const state = entry?.state as { source?: unknown; generation?: unknown } | undefined;
        if (!writable) {
          if (!entry || typeof state?.source !== 'string' || !Number.isInteger(state.generation)) return;
          const remote = state.source + ':' + state.generation;
          if (viewedRemote.current === remote || isUnsaved(input.current) || reclaimRef.current()) return;
          const shown: Checkpoint | null = await fetch(`/api/checkpoints/${state.source}/${state.generation}`,
            { cache: 'no-store' }).then(response => response.ok ? response.json() : null, () => null);
          if (!live || !shown || shown.itemId !== item.id || shown.itemVersion !== latestItem.current.revision) return;
          viewedRemote.current = remote;
          showRef.current(shown, false);
          setRecoveryStatus(`Showing your latest draft from ${entry.device === deviceName() ? 'this device' : entry.device}, synced ${when(entry.syncedAt)}.`);
          return;
        }
        if (!entry || entry.device === deviceName() || typeof state?.source !== 'string' || !Number.isInteger(state.generation)) return;
        const remote = state.source + ':' + state.generation;
        if (localStorage.getItem(adoptedKey) === remote || isUnsaved(input.current) || operatingRef.current) return;
        const mine = viewRef.current.head;
        if (mine && mine.source === state.source && mine.generation >= (state.generation as number)) return;
        if (mine && mine.itemVersion === latestItem.current.revision &&
            localStorage.getItem(syncedKey) !== mine.source + ':' + mine.generation) return;
        // Only a draft of the row's current revision opens here; an older one was overtaken by a recording.
        const checkpoint: { itemVersion?: number } | null = await fetch(`/api/checkpoints/${state.source}/${state.generation}`,
          { cache: 'no-store' }).then(response => response.ok ? response.json() : null, () => null);
        if (!checkpoint || checkpoint.itemVersion !== latestItem.current.revision) {
          localStorage.setItem(adoptedKey, remote);
          return;
        }
        if (await openRef.current({ source: state.source, generation: state.generation as number }, false)) {
          localStorage.setItem(adoptedKey, remote);
          setRecoveryStatus(`Updated with your latest draft from ${entry.device}, synced ${when(entry.syncedAt)}.`);
        }
      } finally { busy = false; }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), 4000);
    const wake = () => void tick();
    addEventListener('online', wake);
    addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      live = false; clearInterval(timer); removeEventListener('online', wake); removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosted, writable, token, item.id]);

  useEffect(() => {
    let live = true;
    // Private drafts saved against an earlier revision stay on this device. Drafts whose
    // values were already sent as an explicit Record Count keep their original base.
    void Promise.all([readStaleDrafts(key, item), listRecords(key)]).then(([found, outbox]) => {
      if (!live) return;
      const latest = new Map<string, Checkpoint>();
      const sent = (draft: Checkpoint) => outbox.some(({ command }) => draft.operations?.includes(command.operationId) &&
        command.baseRevision === draft.itemVersion && command.mode === draft.mode && command.loose === draft.loose &&
        (draft.reason?.trim() || null) === command.reason &&
        command.cartons === (draft.mode === 'units' ? '' : draft.cartons));
      setSentHead(Boolean(local && sent(local)));
      for (const draft of found) {
        if (sent(draft)) continue;
        const kept = latest.get(draft.source);
        if (!kept || kept.generation < draft.generation) latest.set(draft.source, draft);
      }
      setStaleDrafts([...latest.values()].sort((a, b) => b.itemVersion - a.itemVersion || b.generation - a.generation));
    }).catch(() => { if (live) setStaleDrafts([]); });
    return () => { live = false; };
  }, [key, item.id, item.revision, local]);

  async function refreshItem() {
    const refreshed: Item = await receiveJson(withSelection('/api/item'));
    if (refreshed.id !== item.id || refreshed.scope !== item.scope || refreshed.lease.issued !== item.lease.issued) return;
    await validateRecovery(refreshed);
    const shown = latestItem.current;
    if (refreshed.revision === shown.revision && refreshed.official_quantity === shown.official_quantity &&
        JSON.stringify(refreshed.count ?? null) === JSON.stringify(shown.count ?? null)) return;
    onRevision(refreshed);
  }

  async function continueReviewed(source: Draft | null) {
    if (!token || !writable) return;
    const epoch = input.current.epoch;
    setRecovering(true);
    setReviewStatus('');
    try {
      await validateRecovery(item);
      const { held } = await navigator.locks.query();
      const live = (held ?? []).map(lock => lock.name ?? '').filter(name => name.startsWith('spectov-editor-'))
        .map(name => name.slice('spectov-editor-'.length));
      const reviewed = await advanceReviewedDraft(key, view, token, item,
        source ? { mode: source.mode, cartons: source.cartons, loose: source.loose, focus: null, reason: source.reason }
          : { mode: 'cartons', cartons: '', loose: '', focus: null }, live);
      setView(reviewed);
      setLostClaim(false);
      setParent(null);
      const replaced = replaceIfUnchanged(epoch, reviewed.head, true);
      setStaleDrafts([]);
      setShowEarlier(false);
      if (replaced) setReviewStatus(source ? `Draft moved to revision ${item.revision}. Review it before recording.`
        : `Started from the current official quantity. Earlier drafts remain on this device.`);
      else setReviewStatus(`Continued as a draft at revision ${item.revision}. Your newer input is kept here and is not saved yet.`);
    } catch {
      setReviewStatus('Could not continue that draft. It is still saved on this device. If another tab changed this row, reload to compare again.');
    } finally {
      setRecovering(false);
    }
  }

  async function confirmRecording(command: PendingRecord, revision: number) {
    if (!token || !writable || revision !== item.revision + 1) return;
    const refreshed: Item = await receiveJson(withSelection('/api/item'));
    if (refreshed.id !== item.id || refreshed.scope !== item.scope ||
        refreshed.lease.issued !== item.lease.issued || refreshed.revision !== revision) return;
    await validateRecovery(refreshed);
    const current = viewRef.current;
    const next = await advanceRecordedCheckpoint(key, current, token, command, revision);
    // Adopt the advanced draft only if the editor still shows the draft it advanced.
    if (next !== current && viewRef.current === current) {
      setView(next);
      setLocal(next.head);
      applyInput(recordingConfirmed(input.current, draftRef.current, command, revision));
    }
    onRevision(refreshed);
  }

  useLayoutEffect(() => {
    const savedFocus = restoreFocus;
    if (!savedFocus) return;
    const input = savedFocus.field === 'cartons' ? cartonsInput.current : looseInput.current;
    input?.focus();
    input?.setSelectionRange(savedFocus.start, savedFocus.end);
  }, [restoreFocus]);

  useEffect(() => {
    if (!writable || !token) return;
    let current = true;
    const revalidate = () => {
      void verifyCheckpoint(view, token).catch(() => {
        if (current) setLostClaim(true);
      });
    };
    const visible = () => {
      if (document.visibilityState === 'visible') revalidate();
    };
    window.addEventListener('focus', revalidate);
    window.addEventListener('pageshow', revalidate);
    document.addEventListener('visibilitychange', visible);
    return () => {
      current = false;
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('pageshow', revalidate);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [writable, token, view]);

  function rememberFocus(field: Focus['field'], input: HTMLInputElement) {
    focus.current = { field, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 };
  }

  function change<K extends 'mode' | 'cartons' | 'loose' | 'reason'>(field: K, value: Draft[K]) {
    try { requireLease(); } catch { return; }
    if (field === 'mode' && value === 'units' && focus.current?.field === 'cartons') focus.current = null;
    applyInput(edited(input.current, facts));
    if (!navigator.onLine) localStorage.setItem(offlineKey, '1');
    setStatus('');
    setRemoteStatus('');
    setDraft(current => ({ ...current, [field]: value }));
  }

  async function save(independent = false) {
    if (!token || (!writable && !independent)) return;
    const epoch = input.current.epoch;
    // D-02: input begun before the official row changed is saved at the revision it was begun at,
    // so the comparison stays until the user explicitly continues it at the current revision.
    const base = saveBase(input.current, facts);
    setSaving(true);
    applyInput(unconfirmed(input.current));
    setStatus('');
    setRemoteStatus('');
    try {
      const saved = await writeCheckpoint(key, view, token, item.id, base, {
        ...draft, focus: focus.current,
      }, parent, independent);
      setView(saved);
      setLostClaim(false);
      setLocal(saved.head);
      setParent(null);
      const reachable = saved.head ? await isRecoverable(key, item, saved.head) : false;
      acknowledgeSaved(epoch, reachable, base);
    } catch (error) {
      if (error instanceof StaleCheckpointError) setLostClaim(true);
      setStatus('Could not save on this device. Your inputs are still here.');
    } finally {
      setSaving(false);
    }
  }

  async function sync() {
    if (!local || !token || !writable) return;
    const epoch = input.current.epoch;
    const from = viewRef.current;
    setSyncing(true);
    setRemoteStatus('');
    try {
      await validateRecovery(item);
      requireLease();
      await verifyCheckpoint(view, token);
      const prerequisites: Checkpoint[] = [];
      const visited = new Set([local.source]);
      for (let parent = local.parent; parent;) {
        if (visited.has(parent.source)) throw new Error('Invalid checkpoint ancestry');
        visited.add(parent.source);
        const localParent = await readForkParent(key, item, parent);
        if (!localParent) break; // The existing server parent check handles synced parents.
        requireLease();
        const available = await fetch(`/api/checkpoints/${parent.source}/${parent.generation}`, { headers: recoveryHeaders() });
        if (available.ok) break;
        if (available.status !== 404) throw new Error('Could not verify fork parent');
        prerequisites.push(localParent);
        parent = localParent.parent;
      }
      const publish = async (checkpoint: Checkpoint, historyOnly: boolean) => {
        const { receipt } = await sendJson('/api/item-ack', 'POST', {
          itemId: checkpoint.itemId, itemVersion: checkpoint.itemVersion,
        });
        const acknowledged = await publishWithClaim(view, token, () =>
          sendJson('/api/checkpoints', 'PUT', { checkpoint, receipt, historyOnly }));
        if (acknowledged.source !== checkpoint.source || acknowledged.generation !== checkpoint.generation) {
          throw new Error('Checkpoint acknowledgment did not match');
        }
      };
      for (const checkpoint of prerequisites.reverse()) await publish(checkpoint, true);
      await publish(local, false);
      if (epoch === input.current.epoch && viewRef.current === from) setRemoteStatus('Synced and available on other devices');
    } catch (error) {
      if (error instanceof StaleCheckpointError) setLostClaim(true);
      if (epoch === input.current.epoch && viewRef.current === from) setRemoteStatus('Could not sync this draft. It is saved on this device.');
    } finally {
      setSyncing(false);
    }
  }

  async function findDrafts() {
    setRecovering(true);
    setRecoveryStatus('');
    try {
      await validateRecovery(item, { allowOffline: true });
      const { choices: local, incompatible } = await readArchivedCheckpoints(localKey(item), item, view.slot);
      try {
        const heads: (CheckpointRef & { itemId: string })[] = await receiveJson('/api/checkpoints');
        setChoices({ local, remote: heads.filter(head => head.itemId === item.id), incompatible });
      } catch {
        requireLease();
        setChoices({ local, remote: [], incompatible });
        setRecoveryStatus('Could not load synced drafts.');
      }
    } catch {
      setRecoveryStatus('Could not load drafts from this device.');
    } finally {
      setRecovering(false);
    }
  }

  function showDraft(checkpoint: Checkpoint | undefined, savedOnDevice: boolean) {
    requireLease();
    setDraft(checkpoint ?? { mode: 'cartons', cartons: '', loose: '', focus: null });
    setLocal(savedOnDevice ? checkpoint : undefined);
    focus.current = checkpoint?.focus ?? null;
    setRestoreFocus(checkpoint?.focus);
    // The shown input belongs to the revision its draft was saved at.
    applyInput(shown(input.current, checkpoint?.itemVersion ?? item.revision, Boolean(savedOnDevice && checkpoint)));
    setStatus(savedOnDevice && checkpoint ? 'Saved on this device' : '');
    setRemoteStatus('');
    setChoices(undefined);
  }

  // Replace visible input only if it has not changed since the operation began. Otherwise keep the
  // newer input visibly unsaved; the stored draft stays available.
  function replaceIfUnchanged(epoch: number, checkpoint: Checkpoint | undefined, savedOnDevice: boolean) {
    if (epoch === input.current.epoch) { showDraft(checkpoint, savedOnDevice); return true; }
    applyInput(unconfirmed(input.current));
    setLocal(savedOnDevice ? checkpoint : undefined);
    setStatus('');
    setChoices(undefined);
    setRecoveryStatus('Your newer input is kept here and is not saved yet.');
    return false;
  }
  // Acknowledge a local save only for the exact input it saved.
  function acknowledgeSaved(epoch: number, reachable: boolean, revision: number) {
    if (epoch !== input.current.epoch) return;
    applyInput(acknowledged(input.current, epoch, revision, reachable));
    setStatus(reachable ? 'Saved on this device' : 'Saved, but this draft could not be confirmed as reopenable. Your inputs are still here.');
  }

  // Hosted: take the line from the other tab or device, and this device's editor claim if another tab here holds it.
  async function takeLine() {
    await lineEditor.take();
    if (view.claim?.token !== token || lostClaim) await takeOver();
  }

  async function takeOver() {
    if (!token || isUnsaved(input.current)) return;
    const epoch = input.current.epoch;
    setRecovering(true);
    setRecoveryStatus('');
    try {
      await validateRecovery(item, { allowOffline: true });
      const latest = await readCheckpoint(view.slot, item);
      const claimed = await claimCheckpoint(latest, item, token, true);
      if (claimed.claim?.token !== token) throw new StaleCheckpointError();
      setView(claimed);
      setLostClaim(false);
      setParent(null);
      replaceIfUnchanged(epoch, claimed.head, true);
    } catch {
      setRecoveryStatus('Could not take ownership. Try again.');
    } finally {
      setRecovering(false);
    }
  }

  async function openDraft(choice: DraftChoice, fromDevice: boolean): Promise<boolean> {
    if (!writable || !token) return false;
    const epoch = input.current.epoch;
    setRecovering(true);
    setRecoveryStatus('');
    try {
      await validateRecovery(item, { allowOffline: fromDevice });
      await verifyCheckpoint(view, token);
      if (fromDevice) {
        const selected = await readCheckpoint(choice.slot ?? [key, choice.source], item);
        // Named slots are opened in place; only sibling slots can be activated into the base slot.
        if (choice.slot !== undefined || selected.claim || view.slot !== key) {
          if (selected.head?.source !== choice.source || selected.head.generation !== choice.generation) {
            throw new StaleCheckpointError();
          }
          const claimed = await claimCheckpoint(selected, item, token, false, view);
          if (claimed.claim?.token !== token || claimed.head?.generation !== choice.generation) {
            throw new StaleCheckpointError();
          }
          setView(claimed);
          replaceIfUnchanged(epoch, claimed.head, true);
        } else {
          const switched = await activateArchivedCheckpoint(key, view, token, item, choice);
          setView(switched);
          replaceIfUnchanged(epoch, switched.head, true);
        }
        setParent(null);
      } else {
        const checkpoint: Checkpoint = await receiveJson(`/api/checkpoints/${choice.source}/${choice.generation}`);
        if (![1, 3].includes(checkpoint.schemaVersion) || checkpoint.itemId !== item.id || checkpoint.itemVersion !== item.revision ||
            checkpoint.source !== choice.source || checkpoint.generation !== choice.generation) {
          throw new Error('Draft does not match');
        }
        await verifyCheckpoint(view, token);
        replaceIfUnchanged(epoch, checkpoint, false);
        setParent(choice);
      }
      return true;
    } catch {
      setRecoveryStatus('Could not open that draft.');
      return false;
    } finally {
      setRecovering(false);
    }
  }

  const canOpen = writable && !operating && !unsaved;

  // D-05 (b): discarding is deliberate, confirmed, and needs a current session of this account, so only the
  // owner of the work can do it. The page then reloads from what remains.
  async function discard() {
    if (!token || !writable) return;
    setRecovering(true);
    setRecoveryStatus('');
    try {
      await validateRecovery(item);
      await verifyCheckpoint(view, token);
      await discardLocalWork(key, view, token);
      location.reload();
    } catch {
      setRecoveryStatus('Could not discard. Your work is still saved on this device.');
      setRecovering(false);
    }
  }

  return (
    <main>
      {selectedItem && !hosted && <nav aria-label="Count sheet"><a href={sheetLink(item.stocktake)}>Back to count sheet</a></nav>}
      <h1>{countTitle}</h1>
      {/* H5-02 Q8: a device with no record of this account says what that means, without naming anything as lost.
        Find drafts lists the drafts the server holds for this account; nothing is invented or sent. */}
      <ArrivalNote />
      {hosted && <p className="lead">Count what is on the shelf and record it. Your entry saves as you type, also offline, and appears on your other devices.</p>}
      {empty && !hosted && <p role="status" aria-label="Device storage">This device has no saved work for this account. If browser data was
        cleared, drafts never synced and recordings never sent from this device are gone. Find drafts lists the drafts synced
        to the server.</p>}
      <p>{item.shelf}</p>
      {item.lease.qualified === 'online' && <p aria-label="Device mode">{onlineOnlyNotice}</p>}
      {item.count?.status === 'returned' && item.count.returnReason &&
        <p aria-label="Return reason">Returned: {item.count.returnReason} · count revision {item.count.revision}</p>}
      {item.count?.signInRequired && <p role="alert">Sign in again to record. Recording after Return needs a fresh sign-in.</p>}
      <section aria-labelledby="item">
        <h2 id="item">{item.item}</h2>
        <p>{hosted ? <>Expected: <b>{item.expected_quantity}</b> · Pack size: <b>{item.frozen_pack_size}</b> per carton</> : <>Expected quantity {item.expected_quantity} · {item.frozen_pack_size} units per carton</>}</p>
        <label htmlFor="calculator-mode">{hosted ? 'How do you want to count?' : 'Calculator mode'}</label>
        <select id="calculator-mode" disabled={recovering || !editable} value={draft.mode} onChange={event => change('mode', event.target.value as Mode)}>
          <option value="cartons">Cartons and loose units</option>
          <option value="units">Loose units only</option>
        </select>
        <div className="operands">
          {draft.mode === 'cartons' && <label>Cartons
            <input ref={cartonsInput} readOnly={!editable} disabled={recovering} inputMode="numeric" maxLength={128} value={draft.cartons}
              onChange={event => change('cartons', event.target.value)}
              onFocus={event => rememberFocus('cartons', event.currentTarget)}
              onBlur={event => rememberFocus('cartons', event.currentTarget)} />
          </label>}
          <label>Loose units
            <input ref={looseInput} readOnly={!editable} disabled={recovering} inputMode="numeric" maxLength={128} value={draft.loose}
              onChange={event => change('loose', event.target.value)}
              onFocus={event => rememberFocus('loose', event.currentTarget)}
              onBlur={event => rememberFocus('loose', event.currentTarget)} />
          </label>
        </div>
        <label>Variance reason
          <input readOnly={!editable} disabled={recovering} maxLength={512} aria-describedby="reason-hint" value={draft.reason ?? ''}
            onChange={event => change('reason', event.target.value)} />
        </label>
        <p id="reason-hint">{hosted ? 'Required when your quantity differs from the expected one. ' : ''}Explain a difference from the expected quantity. It is saved with this draft and sent with Record Count.</p>
        <dl>
          <div><dt>Preview</dt><dd><output aria-label="Preview">{preview(draft.mode, draft.cartons, draft.loose, item.frozen_pack_size)}</output></dd></div>
          <div><dt>Official quantity</dt><dd aria-label="Official quantity">{item.official_quantity}</dd></div>
        </dl>
        {!staleHead && local && staleDrafts.length > 0 && (
          <button type="button" aria-expanded={showEarlier} onClick={() => setShowEarlier(shown => !shown)}>
            {showEarlier ? 'Hide' : 'Show'} drafts from earlier revisions ({staleDrafts.length})</button>
        )}
        {(stale || (!local && staleDrafts.length > 0) || (showEarlier && staleDrafts.length > 0)) && (
          <section aria-label={stale || !local ? 'Changed since viewed' : 'Drafts from earlier revisions'}>
            <p role="status">{stale || !local ? 'Changed since viewed. ' : ''}The official quantity is now {item.official_quantity ?? 'blank'} at
              revision {item.revision}. Compare before recording.</p>
            <ul aria-label="Earlier drafts">
              {staleInput && !unsaved && <li>
                The open draft from revision {input.current.revision}: {describeDraft(draft)} · preview {preview(draft.mode, draft.cartons, draft.loose, item.frozen_pack_size) ?? 'blank'}
                <button type="button" disabled={!writable || operating}
                  onClick={() => continueReviewed(draft)}>Continue the open draft at revision {item.revision}</button>
              </li>}
              {stale && unsaved && <li>
                Your unsaved input: {describeDraft(draft)} · preview {preview(draft.mode, draft.cartons, draft.loose, item.frozen_pack_size) ?? 'blank'}
                <button type="button" disabled={!writable || operating}
                  onClick={() => continueReviewed(draft)}>Continue my unsaved input at revision {item.revision}</button>
              </li>}
              {staleHead && sentHead && local && <li>Your recording from revision {local.itemVersion} was already sent.
                It keeps its original base.</li>}
              {(staleHead && local ? (sentHead ? [] : [local]) : staleDrafts).map(stale => (
                <li key={stale.source + stale.generation}>
                  Your draft from revision {stale.itemVersion}: {describeDraft(stale)} · preview {preview(stale.mode, stale.cartons, stale.loose, item.frozen_pack_size) ?? 'blank'}
                  <button type="button" disabled={!writable || operating || unsaved}
                    onClick={() => continueReviewed(stale)}>Continue this draft at revision {item.revision}</button>
                </li>
              ))}
            </ul>
            {staleHead && <button type="button" disabled={!writable || operating || unsaved}
              onClick={() => continueReviewed(null)}>Start from the current official quantity</button>}
            {unsaved && <p role="status" aria-label="Unsaved input">{staleHead
              ? 'Your unsaved input is kept. Continue it, or compare first; other choices stay disabled while it is unsaved.'
              : 'Save your current input before continuing an earlier draft.'}</p>}
          </section>
        )}
        {reviewStatus && <p role="status" aria-label="Draft review">{reviewStatus}</p>}
        <Recording item={item} storageKey={key} view={view} draft={{...draft,focus:focus.current}} token={token} writable={writable}
          stale={stale} onChanged={refreshItem}
          parent={parent} onConfirmed={confirmRecording}
          headers={recoveryHeaders} read={receiveJson} auto={hosted} inputEpoch={() => input.current.epoch} blocked={saving || syncing || recovering || Boolean(item.count?.signInRequired)}
          onBusy={setRecordingBusy} onQueued={(next, epoch, from)=>{
            if (viewRef.current !== from) { setRecoveryStatus('Record Count was queued from the draft you had open before.'); return; }
            setView(next);
            setLocal(next.head);
            setParent(null);
            setRemoteStatus('');
            setStatus('');
            applyInput(unconfirmed(input.current));
            if (epoch !== input.current.epoch) return;
            void (next.head ? isRecoverable(key, item, next.head) : Promise.resolve(false)).catch(() => false)
              .then(reachable => acknowledgeSaved(epoch, reachable, next.head?.itemVersion ?? item.revision));
          }}/>
        {!writable && <p role="status" className={hosted ? 'viewonly' : undefined}>{hosted ? viewOnlyText(lineEditor.readOnly ? lineEditor.holder : deviceName())
          : 'This draft is read-only in this tab.'}</p>}
        {!writable && token && (
          <div>
            <button type="button" disabled={operating || unsaved}
              onClick={hosted ? takeLine : takeOver}>Take ownership</button>
            {!hosted && <button type="button" disabled={operating} onClick={() => save(true)}>Save as a separate draft</button>}
          </div>
        )}
        {!hosted && <button type="button" disabled={!editable || operating}
          onClick={() => save()}>Save draft on this device</button>}
        <p role="status" aria-label="Device save">{status}</p>
        {!hosted && <button type="button" disabled={!writable || !local || !status.startsWith('Saved') || operating} onClick={sync}>
          Sync saved draft
        </button>}
        <p role="status" aria-label="Device sync">{remoteStatus}</p>
        <button type="button" disabled={operating} onClick={findDrafts}>Find drafts</button>
        {choices && (
          <ul aria-label="Drafts">
            {choices.local.map(choice => (
              <li key={choice.source}><button type="button" disabled={!canOpen} onClick={() => openDraft(choice, true)}>
                Open local draft {choice.source.slice(0, 8)} · save {choice.generation}
              </button></li>
            ))}
            {choices.remote.map(choice => (
              <li key={choice.source}><button type="button" disabled={!canOpen} onClick={() => openDraft(choice, false)}>
                Open synced draft {choice.source.slice(0, 8)} · save {choice.generation}
              </button></li>
            ))}
            {!choices.local.length && !choices.remote.length && !choices.incompatible && !recoveryStatus &&
              <li>No drafts available.</li>}
          </ul>
        )}
        {choices?.incompatible && <p role="status">Some drafts need a compatible version or could not be read. They are still saved on this device.</p>}
        {choices && !canOpen && !recovering && <p>Save your current draft before opening another.</p>}
        {recoveryStatus && <p role="status" aria-label="Draft recovery">{recoveryStatus}</p>}
        {writable && token && !confirmDiscard && <button type="button" disabled={operating}
          onClick={() => setConfirmDiscard(true)}>Discard work saved on this device</button>}
        {writable && token && confirmDiscard && <section role="alertdialog" aria-labelledby="discard-title" aria-describedby="discard-text">
          <h3 id="discard-title">Discard work saved on this device?</h3>
          <p id="discard-text">This device holds the only copy of your drafts for {item.item} that were not synced and of
            recordings that were not sent. Discarding them cannot be undone. Work already synced or recorded stays on the server.</p>
          {discardWork && <p aria-label="Discard summary">{describeLineWork(discardWork)}</p>}
          <button type="button" disabled={operating} onClick={() => void discard()}>Discard permanently</button>
          <button type="button" disabled={operating} onClick={() => setConfirmDiscard(false)}>Keep my work</button>
        </section>}
      </section>
    </main>
  );
}

// H4 My Counts and Setup live on their own routes; the item editor stays the default.
// Hosted: the line editor and the conflict screen sit in the same shell as every other screen (Framed renders
// the page alone where the server has no /api/me, as on the H-phase server).
createRoot(document.getElementById('root')!).render(isSignedOutPage() ? <SignedOut /> : isCountsRoute(location.hash) ? <CountsApp />
  : <Framed active={new URLSearchParams(location.search).has('item') ? 'dashboard' : 'conflicts'}><App /></Framed>);
// The choice above is made once per load, so moving between My Counts and the item editor reloads the page.
const startedOnCounts = isCountsRoute(location.hash);
addEventListener('hashchange', () => { if (isCountsRoute(location.hash) !== startedOnCounts) location.reload(); });

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/shell-worker.js', { updateViaCache: 'none' }).then(registration => {
    // Hosted server: a new version takes over at once instead of waiting for every open tab to close (phones keep
    // tabs alive in the background), and My Counts reloads into it. The item editor picks it up at its next load.
    if (!hostedDevice()) return;
    const activate = (worker: ServiceWorker | null) => worker?.postMessage('skip-waiting');
    activate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => { if (worker.state === 'installed' && navigator.serviceWorker.controller) activate(worker); });
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!reloaded && isCountsRoute(location.hash)) { reloaded = true; location.reload(); }
    });
  }).catch(error => console.warn('Offline shell could not be installed.', error));
}
