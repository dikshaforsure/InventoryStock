/// <reference types="vite/client" />

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  activateArchivedCheckpoint, IncompatibleCheckpointError, readArchivedCheckpoints, readCheckpoint, writeCheckpoint,
  type Checkpoint, type CheckpointRef, type Draft, type Focus, type Mode,
} from './checkpoint';
import { preview } from './preview';
import './style.css';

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
};

function localKey(item: Item) {
  return JSON.stringify([item.scope, item.id]);
}

async function sendJson(url: string, method: string, data: unknown) {
  const response = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

async function receiveJson(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function App() {
  const [loaded, setLoaded] = useState<{ item: Item; checkpoint?: Checkpoint }>();
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/item')
      .catch(() => {
        setError('Connect to the internet to open the count sheet.');
        return null;
      })
      .then(response => {
        if (!response) return null;
        if (!response.ok) throw new Error('Item unavailable');
        return response.json() as Promise<Item>;
      })
      .then(async item => {
        if (!item) return;
        const checkpoint = await readCheckpoint(localKey(item), item.id);
        setLoaded({ item, checkpoint });
      })
      .catch(error => setError(error instanceof IncompatibleCheckpointError
        ? error.message : 'Could not load the count sheet or recover its draft.'));
  }, []);

  if (error) return <main role="alert">{error}</main>;
  if (!loaded) return <main role="status">Loading count sheet…</main>;
  return <Editor item={loaded.item} initial={loaded.checkpoint} />;
}

function Editor({ item, initial }: { item: Item; initial?: Checkpoint }) {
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
    local: CheckpointRef[]; remote: CheckpointRef[]; incompatible: boolean;
  }>();
  const [recoveryStatus, setRecoveryStatus] = useState('');
  const [recovering, setRecovering] = useState(false);
  const cartonsInput = useRef<HTMLInputElement>(null);
  const looseInput = useRef<HTMLInputElement>(null);
  const focus = useRef<Focus | null>(initial?.focus ?? null);
  const edit = useRef(0);

  useLayoutEffect(() => {
    const savedFocus = restoreFocus;
    if (!savedFocus) return;
    const input = savedFocus.field === 'cartons' ? cartonsInput.current : looseInput.current;
    input?.focus();
    input?.setSelectionRange(savedFocus.start, savedFocus.end);
  }, [restoreFocus]);

  function rememberFocus(field: Focus['field'], input: HTMLInputElement) {
    focus.current = { field, start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 };
  }

  function change<K extends 'mode' | 'cartons' | 'loose'>(field: K, value: Draft[K]) {
    if (field === 'mode' && value === 'units' && focus.current?.field === 'cartons') focus.current = null;
    edit.current += 1;
    setStatus('');
    setRemoteStatus('');
    setDraft(current => ({ ...current, [field]: value }));
  }

  async function save() {
    const revision = edit.current;
    setSaving(true);
    setStatus('');
    setRemoteStatus('');
    try {
      const checkpoint = await writeCheckpoint(localKey(item), item.id, item.revision, {
        ...draft, focus: focus.current,
      }, parent);
      setLocal(checkpoint);
      setParent(null);
      if (revision === edit.current) setStatus('Saved on this device');
    } catch {
      setStatus('Could not save on this device. Your inputs are still here.');
    } finally {
      setSaving(false);
    }
  }

  async function sync() {
    if (!local) return;
    const revision = edit.current;
    setSyncing(true);
    setRemoteStatus('');
    try {
      const { receipt } = await sendJson('/api/item-ack', 'POST', {
        itemId: local.itemId, itemVersion: local.itemVersion,
      });
      const acknowledged = await sendJson('/api/checkpoints', 'PUT', { checkpoint: local, receipt });
      if (acknowledged.source !== local.source || acknowledged.generation !== local.generation) {
        throw new Error('Checkpoint acknowledgment did not match');
      }
      if (revision === edit.current) setRemoteStatus('Synced and available on other devices');
    } catch {
      if (revision === edit.current) setRemoteStatus('Could not sync this draft. It is saved on this device.');
    } finally {
      setSyncing(false);
    }
  }

  async function findDrafts() {
    setRecovering(true);
    setRecoveryStatus('');
    try {
      const { choices: local, incompatible } = await readArchivedCheckpoints(localKey(item), item.id);
      try {
        const heads: (CheckpointRef & { itemId: string })[] = await receiveJson('/api/checkpoints');
        setChoices({ local, remote: heads.filter(head => head.itemId === item.id), incompatible });
      } catch {
        setChoices({ local, remote: [], incompatible });
        setRecoveryStatus('Could not load synced drafts.');
      }
    } catch {
      setRecoveryStatus('Could not load drafts from this device.');
    } finally {
      setRecovering(false);
    }
  }

  async function openDraft(choice: CheckpointRef, fromDevice: boolean) {
    setRecovering(true);
    setRecoveryStatus('');
    try {
      const checkpoint: Checkpoint = fromDevice
        ? await activateArchivedCheckpoint(localKey(item), item.id, choice)
        : await receiveJson(`/api/checkpoints/${choice.source}/${choice.generation}`);
      if (!fromDevice && (checkpoint.schemaVersion !== 1 || checkpoint.itemId !== item.id ||
          checkpoint.source !== choice.source || checkpoint.generation !== choice.generation)) {
        throw new Error('Draft does not match');
      }
      setDraft(checkpoint);
      setLocal(fromDevice ? checkpoint : undefined);
      setParent(fromDevice ? null : choice);
      focus.current = checkpoint.focus;
      setRestoreFocus(checkpoint.focus);
      edit.current = 0;
      setStatus(fromDevice ? 'Saved on this device' : '');
      setRemoteStatus('');
      setChoices(undefined);
    } catch {
      setRecoveryStatus('Could not open that draft.');
    } finally {
      setRecovering(false);
    }
  }

  const canOpen = !saving && !syncing && !recovering && (edit.current === 0 || status === 'Saved on this device');

  return (
    <main>
      <h1>{item.stocktake}</h1>
      <p>{item.shelf}</p>
      <section aria-labelledby="item">
        <h2 id="item">{item.item}</h2>
        <p>Expected quantity {item.expected_quantity} · {item.frozen_pack_size} units per carton</p>
        <label htmlFor="calculator-mode">Calculator mode</label>
        <select id="calculator-mode" disabled={recovering} value={draft.mode} onChange={event => change('mode', event.target.value as Mode)}>
          <option value="cartons">Cartons and loose units</option>
          <option value="units">Loose units only</option>
        </select>
        <div className="operands">
          {draft.mode === 'cartons' && <label>Cartons
            <input ref={cartonsInput} disabled={recovering} inputMode="numeric" maxLength={128} value={draft.cartons}
              onChange={event => change('cartons', event.target.value)}
              onFocus={event => rememberFocus('cartons', event.currentTarget)}
              onBlur={event => rememberFocus('cartons', event.currentTarget)} />
          </label>}
          <label>Loose units
            <input ref={looseInput} disabled={recovering} inputMode="numeric" maxLength={128} value={draft.loose}
              onChange={event => change('loose', event.target.value)}
              onFocus={event => rememberFocus('loose', event.currentTarget)}
              onBlur={event => rememberFocus('loose', event.currentTarget)} />
          </label>
        </div>
        <dl>
          <div><dt>Preview</dt><dd><output aria-label="Preview">{preview(draft.mode, draft.cartons, draft.loose, item.frozen_pack_size)}</output></dd></div>
          <div><dt>Official quantity</dt><dd aria-label="Official quantity">{item.official_quantity}</dd></div>
        </dl>
        <button type="button" disabled={saving || syncing || recovering} onClick={save}>Save draft on this device</button>
        <p role="status" aria-label="Device save">{status}</p>
        <button type="button" disabled={!local || !status.startsWith('Saved') || syncing || saving || recovering} onClick={sync}>
          Sync saved draft
        </button>
        <p role="status" aria-label="Device sync">{remoteStatus}</p>
        <button type="button" disabled={recovering || saving || syncing} onClick={findDrafts}>Find drafts</button>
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
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/shell-worker.js', { updateViaCache: 'none' })
    .catch(error => console.warn('Offline shell could not be installed.', error));
}
