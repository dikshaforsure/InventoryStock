import { browserContext } from './offline';
import { useEffect, useRef, useState } from 'react';
import { hostedDevice } from './hosted';
import { useEditor, viewOnlyText } from './editor';

// Production pilot: automatic cross-device resume for screens other than the item editor (owner decision,
// December 5, 2026: "automatic, not a button"). A screen's workflow stage and unsaved inputs are captured on
// this device as they change (offline too), synced to the account automatically shortly after each change
// and on reconnecting, and reopened automatically on the user's other device with a note saying where they
// were. When two devices changed the same work while apart, the user chooses which version to keep.
// The item editor's protected drafts and recordings keep their accepted explicit rules.
// Active only where the server offers /api/workspace, so the H-phase test server is unchanged.
export type WorkspaceEntry = { key: string; label: string; route: string; state: Record<string, unknown>; device: string;
  version: number; syncedAt: string };
type Local = { state: Record<string, unknown>; baseVersion: number | null; label: string; route: string; savedAt: string;
  synced: boolean; offline?: boolean };

let available: Promise<WorkspaceEntry[] | null> | undefined;
export function serverEntries(fresh = false): Promise<WorkspaceEntry[] | null> {
  if (!available || fresh) {
    available = fetch('/api/workspace', { cache: 'no-store' }).then(async response => {
      if (!response.ok || !/json/.test(response.headers.get('content-type') ?? '')) return null;
      const body = await response.json();
      return Array.isArray(body?.entries) ? body.entries as WorkspaceEntry[] : null;
    }).catch(() => null);
  }
  return available;
}

// A readable name for this browser, with a short random tag so two browsers on one machine differ.
export function deviceName(): string {
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /iPad/.test(ua) ? 'iPad'
    : /iPhone/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari' : 'browser';
  let tag = localStorage.getItem('spectov-device-tag');
  if (!tag) { tag = Math.random().toString(36).slice(2, 6); localStorage.setItem('spectov-device-tag', tag); }
  return `${os} · ${browser} (${tag})`;
}

const localKey = (scope: string, key: string) => 'spectov-workspace:' + scope + ':' + key;
const readLocal = (scope: string, key: string): Local | null => {
  try { return JSON.parse(localStorage.getItem(localKey(scope, key)) ?? 'null'); } catch { return null; }
};
const writeLocal = (scope: string, key: string, local: Local) => localStorage.setItem(localKey(scope, key), JSON.stringify(local));
export const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const arrivalKey = 'spectov-workspace-arrival:' + browserContext;

// A finished workflow is cleared on this device and from the account.
export function finishWorkspace(scope: string, key: string) {
  localStorage.removeItem(localKey(scope, key));
  void fetch('/api/workspace?key=' + encodeURIComponent(key), { method: 'DELETE' }).catch(() => undefined);
}

// On opening SpectoV: work another device synced since this device last saw it is brought here (unless
// this device has newer unsynced changes of its own), and the most recent screen opens with a note.
// `prepare` lets a screen with its own storage (the count sheet's view) take its part of an entry.
export async function autoResume(scope: string, atHome: boolean, prepare: (entry: WorkspaceEntry) => void): Promise<boolean> {
  if (!atHome) return false;
  const entries = await serverEntries(true);
  if (!entries) return false;
  const me = deviceName();
  const fresh = entries.filter(entry => entry.device !== me &&
    localStorage.getItem('spectov-resumed:' + scope + ':' + entry.key) !== String(entry.version) &&
    Date.now() - Date.parse(entry.syncedAt) < 7 * 86_400_000);
  let latest: WorkspaceEntry | undefined;
  for (const entry of fresh) {
    const here = readLocal(scope, entry.key);
    if (here && !here.synced && Date.parse(here.savedAt) > Date.parse(entry.syncedAt)) continue;
    writeLocal(scope, entry.key, { state: entry.state, baseVersion: entry.version, label: entry.label, route: entry.route,
      savedAt: entry.syncedAt, synced: true });
    localStorage.setItem('spectov-resumed:' + scope + ':' + entry.key, String(entry.version));
    prepare(entry);
    latest ??= entry;
  }
  if (!latest) return false;
  // Name the work by the most specific entry on that screen (a form rather than the screen itself).
  const named = fresh.find(entry => entry.route === latest!.route && entry.key !== 'screen') ?? latest;
  sessionStorage.setItem(arrivalKey, JSON.stringify({ label: named.label, device: latest.device, at: latest.syncedAt }));
  const target = new URL(latest.route, location.origin);
  const here = new URL(location.href);
  if (target.pathname === here.pathname && target.search === here.search && target.hash && target.hash !== here.hash) {
    // Another screen within My Counts: the note on screen picks it up now. From the editor or review page the
    // switch reloads the page, which reads the note as it loads.
    if (/^#\/(counts|setup)/.test(here.hash)) dispatchEvent(new Event('spectov-arrival'));
    location.hash = target.hash;
  } else if (target.href === here.href) {
    location.reload();
  } else {
    location.assign(target.href);
  }
  return true;
}

// The note shown once after an automatic resume.
type Arrival = { label: string; device: string; at: string };
const takeArrival = (): Arrival | null => {
  const value = JSON.parse(sessionStorage.getItem(arrivalKey) ?? 'null');
  sessionStorage.removeItem(arrivalKey);
  return value;
};
export function ArrivalNote() {
  const [arrival, setArrival] = useState<Arrival | null>(takeArrival);
  useEffect(() => {
    const changed = () => { const next = takeArrival(); if (next) setArrival(next); };
    addEventListener('spectov-arrival', changed);
    return () => removeEventListener('spectov-arrival', changed);
  }, []);
  if (!arrival) return null;
  return <p role="note" aria-label="Resumed from another device" className="arrival">
    You were {arrival.label.charAt(0).toLowerCase() + arrival.label.slice(1)} on {arrival.device} at {when(arrival.at)}.
    Your unsaved changes are restored here.</p>;
}

// Capture, automatic sync and restore for one screen. `state` is the screen's current unsaved state;
// `restore` puts a saved state back. Returns a small status panel (nothing where the feature is off).
export function useWorkspace<T extends Record<string, unknown>>(options: { scope: string; key: string; label: string; route: string;
  state: T; restore: (state: T) => void; empty: (state: T) => boolean; lock?: boolean }) {
  const { scope, key, label, route, state, restore, empty, lock = true } = options;
  const [enabled, setEnabled] = useState(false);
  // December 6, 2026: one editor at a time. Another tab or device holding this screen makes it view-only here:
  // nothing is saved or synced from here, the screen follows the editor's synced work every few seconds, and
  // every control except "Take ownership" is inert.
  // Work changed offline and not yet synced takes the screen back on reconnecting (December 6, 2026, fourth decision).
  const offlineWork = () => { const here = readLocal(scope, key); return Boolean(here && !here.synced && here.offline); };
  const editor = useEditor(enabled && lock && scope ? 'ws:' + key : undefined, offlineWork);
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;
  const panelRef = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [conflict, setConflict] = useState<WorkspaceEntry>();
  const base = useRef<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const hadWork = useRef(false);

  async function sync(force = false) {
    const local = readLocal(scope, key);
    if (!local || local.synced || !navigator.onLine) return;
    try {
      const response = await fetch('/api/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, label: local.label, route: local.route, state: local.state, device: deviceName(),
          baseVersion: base.current, force }) });
      if (response.status === 409) { setConflict((await response.json()).current); return; }
      if (!response.ok) { setStatus('Saved on this device. Will sync when possible.'); return; }
      const saved: WorkspaceEntry = await response.json();
      base.current = saved.version;
      const now = readLocal(scope, key);
      if (now && now.savedAt === local.savedAt) writeLocal(scope, key, { ...now, baseVersion: saved.version, synced: true });
      localStorage.setItem('spectov-resumed:' + scope + ':' + key, String(saved.version));
      setStatus(`Saved on this device and synced to your account at ${when(saved.syncedAt)}.`);
    } catch {
      setStatus('Offline: saved on this device. It will sync when you reconnect.');
    }
  }

  useEffect(() => {
    if (!scope) return;
    let live = true;
    void serverEntries().then(entries => {
      if (!live || entries === null) return;
      setEnabled(true);
      const saved = readLocal(scope, key);
      const remote = entries.find(entry => entry.key === key);
      if (saved && !empty(saved.state as T)) {
        base.current = saved.baseVersion;
        restore(saved.state as T);
        setNote(`Unsaved work restored (last change ${when(saved.savedAt)}).`);
        // Work changed here while another device synced a different version: the user chooses.
        if (!saved.synced && remote && remote.version !== saved.baseVersion) setConflict(remote);
      } else {
        base.current = remote?.version ?? null;
      }
      setReady(true);
    });
    const reconnect = () => void sync();
    const offline = () => setStatus('Offline: saved on this device. It will sync when you reconnect.');
    addEventListener('online', reconnect);
    addEventListener('offline', offline);
    return () => { live = false; removeEventListener('online', reconnect); removeEventListener('offline', offline); clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, key]);

  // Capture every change on this device, then sync automatically a moment after typing stops.
  const serialized = JSON.stringify(state);
  useEffect(() => {
    if (!ready || editorRef.current.mode !== 'editor') return;
    if (empty(state)) {
      localStorage.removeItem(localKey(scope, key));
      // Nothing unfinished here any more: the synced copy goes too, so no device resumes stale work.
      if (hadWork.current && base.current !== null && navigator.onLine) {
        hadWork.current = false;
        base.current = null;
        void fetch('/api/workspace?key=' + encodeURIComponent(key), { method: 'DELETE' }).catch(() => undefined);
      }
      setStatus('');
      return;
    }
    hadWork.current = true;
    const offline = !navigator.onLine || Boolean(readLocal(scope, key)?.offline && !readLocal(scope, key)?.synced);
    writeLocal(scope, key, { state, baseVersion: base.current, label, route, savedAt: new Date().toISOString(), synced: false, offline });
    if (conflict) return;
    setStatus(navigator.onLine ? 'Saving…' : 'Offline: saved on this device. It will sync when you reconnect.');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void sync(), 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, serialized, label, route]);

  // View-only: follow what the editor syncs.
  useEffect(() => {
    if (!editor.readOnly || !ready) return;
    let live = true;
    const follow = async () => {
      if (!navigator.onLine || document.visibilityState !== 'visible' || offlineWork()) return;
      const entries = await serverEntries(true);
      if (!live || !entries) return;
      const remote = entries.find(entry => entry.key === key);
      if (remote && remote.version !== base.current) {
        base.current = remote.version;
        writeLocal(scope, key, { state: remote.state, baseVersion: remote.version, label: remote.label, route: remote.route,
          savedAt: remote.syncedAt, synced: true });
        restoreRef.current(remote.state as T);
        setStatus(`Showing the latest from ${remote.device}, synced ${when(remote.syncedAt)}.`);
      } else if (!remote && base.current !== null) {
        base.current = null;
        localStorage.removeItem(localKey(scope, key));
        restoreRef.current({} as T);
        setStatus('');
      }
    };
    void follow();
    const timer = window.setInterval(() => void follow(), 4000);
    document.addEventListener('visibilitychange', follow);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', follow); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.readOnly, ready, scope, key]);
  // View-only: everything on this screen beside the panel is inert (kept up to date as the screen re-renders).
  useEffect(() => {
    const parent = panelRef.current?.parentElement;
    if (!editor.readOnly || !parent) return;
    const apply = () => { for (const child of parent.children) if (child !== panelRef.current) child.setAttribute('inert', ''); };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(parent, { childList: true });
    return () => { watch.disconnect(); for (const child of parent.children) child.removeAttribute('inert'); };
  }, [editor.readOnly]);

  function keepMine() { setConflict(undefined); void sync(true); }
  function useTheirs(entry: WorkspaceEntry) {
    base.current = entry.version;
    writeLocal(scope, key, { state: entry.state, baseVersion: entry.version, label: entry.label, route: entry.route,
      savedAt: entry.syncedAt, synced: true });
    restore(entry.state as T);
    setConflict(undefined);
    setStatus(`Using the version from ${entry.device}, ${when(entry.syncedAt)}.`);
  }

  const panel = enabled ? <section aria-label="Cross-device state" className="workspace" ref={panelRef}>
    {editor.readOnly && <div className="viewonly" role="status"><p>{viewOnlyText(editor.holder)}</p>
      <button type="button" onClick={() => void editor.take()}>Take ownership</button></div>}
    {note && !editor.readOnly && <p role="note" aria-label="Restored work">{note}</p>}
    {conflict && <div role="alert" aria-label="Workspace conflict">
      <p>This work was changed on two devices. {conflict.device} synced a different version at {when(conflict.syncedAt)}.
        Choose which to keep:</p>
      <button onClick={keepMine}>Keep this device's version</button>{' '}
      <button onClick={() => useTheirs(conflict)}>Use {conflict.device}'s version</button>
    </div>}
    {status && <p role="status" aria-label="Sync status">{status}</p>}
  </section> : null;
  return { panel, enabled, readOnly: editor.readOnly };
}

type Head = { itemId: string };
// Counter drafts synced from another device, listed on My Counts (the editor's own rules then apply).
export function SyncedDrafts() {
  const [drafts, setDrafts] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void serverEntries().then(entries => {
      if (!live || entries === null) return;
      void fetch('/api/checkpoints', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).then((heads: Head[]) => {
        if (live && Array.isArray(heads)) setDrafts([...new Set(heads.map(head => head.itemId))]);
      }).catch(() => undefined);
    });
    return () => { live = false; };
  }, []);
  if (!drafts.length) return null;
  return <section aria-label="Synced count drafts" className="resume"><h2>Your synced count drafts</h2>
    <ul>{drafts.map(itemId => <li key={itemId}>{itemId.split('/').pop()} ·{' '}
      <a href={'/?item=' + encodeURIComponent(itemId)}>Continue counting</a></li>)}</ul></section>;
}

// Counts set up in the app are stored under their ID: show the count's name when it can be read.
const countIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function useCountName(stocktake: string) {
  const [name, setName] = useState(stocktake);
  useEffect(() => {
    if (!countIdPattern.test(stocktake) || !navigator.onLine) return;
    let live = true;
    fetch('/api/counts/' + encodeURIComponent(stocktake), { cache: 'no-store' })
      .then(response => response.ok ? response.json() : undefined)
      .then(detail => { if (live && typeof detail?.name === 'string' && detail.name) setName(detail.name); }, () => undefined);
    return () => { live = false; };
  }, [stocktake]);
  return name;
}


// Owner decision, December 5, 2026 (second): on the hosted server, counter drafts save on the device as they are
// typed, sync to the account by themselves whenever online, and queued recordings send by themselves after
// reconnecting. The hosted server is the one that answers /api/workspace; once seen, this device remembers it,
// so the automatic behaviour also holds after an offline reload. The H-phase test server keeps explicit buttons.
const hostedKey = 'spectov-hosted';
export function useHosted() {
  const [hosted, setHosted] = useState(hostedDevice);
  useEffect(() => {
    let live = true;
    void serverEntries().then(entries => {
      if (entries === null) return;
      localStorage.setItem(hostedKey, '1');
      if (live) setHosted(true);
    });
    return () => { live = false; };
  }, []);
  return hosted;
}

// The counter's line: after its draft synced, tell the account which draft is the latest, so the user's other
// device opens it by itself. The checkpoint itself is the record; this only points at it.
export function announceLine(itemId: string, label: string, state: { source: string; generation: number }) {
  void fetch('/api/workspace', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key: 'line:' + itemId, label, route: '/?item=' + encodeURIComponent(itemId), state,
      device: deviceName(), baseVersion: null, force: true }) }).catch(() => undefined);
}
