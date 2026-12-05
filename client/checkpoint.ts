import { abortPending, guardWrite, requireLease } from './lease';
import { isReplaceableResolution, isSettled, mergeOutcome } from './outcome-state';
import { isKnownVersion, validVersionFields, withSchema, type SchemaVersion } from '../server/checkpoint-schema';

export type Mode = 'cartons' | 'units';
export type Focus = { field: 'cartons' | 'loose'; start: number; end: number };
// H4: reason is the partial variance reason; stored only when not blank (schema version 4).
export type Draft = { mode: Mode; cartons: string; loose: string; focus: Focus | null; reason?: string };
export type CheckpointRef = { source: string; generation: number };
type ItemRevision = { id: string; revision: number };
export type Checkpoint = Draft & CheckpointRef & {
  schemaVersion: SchemaVersion;
  operations?: string[];
  itemId: string;
  itemVersion: number;
  parent: CheckpointRef | null;
};

const databaseName = 'spectov-checkpoints';
const storeName = 'heads';
const claimStore = 'claims';

type Claim = { token: string; epoch: number };
export type CheckpointSlot = string | [string, string];
export type CheckpointView = {
  slot: CheckpointSlot;
  head?: Checkpoint;
  claim?: Claim;
};

export class StaleCheckpointError extends Error {
  constructor() {
    super('This draft changed in another tab.');
  }
}

function openDatabase(): Promise<IDBDatabase> {
  requireLease();
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 2);
    let blocked = false;
    request.onupgradeneeded = event => {
      const upgrade = request.transaction!;
      try {
        requireLease();
        if (blocked) throw new Error('Upgrade was abandoned');
        guardWrite(upgrade);
      } catch {
        abortPending(upgrade);
        return;
      }
      if (event.oldVersion === 0) request.result.createObjectStore(storeName);
      request.result.createObjectStore(claimStore);
    };
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close older InventoryStocks tabs and try again'));
    };
    request.onsuccess = () => {
      const database = request.result;
      try { requireLease(); } catch (error) {
        database.close();
        reject(error);
        return;
      }
      if (blocked) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
    // H5-02 slice 4: a database written by a newer client is left as it is; the user is asked to update.
    request.onerror = () => reject(request.error?.name === 'VersionError' ? new IncompatibleCheckpointError() : request.error);
  });
}

// H5-02 Q8: whether this device holds any record of this account (drafts, the outbox, cached views). Read only.
// Keys are [scope, item] as text, a revision slot [that key, revision] as text, or an array whose first element is a slot key.
function keyScope(key: IDBValidKey, depth = 0): string | undefined {
  if (depth > 3) return undefined;
  if (Array.isArray(key)) return key.length ? keyScope(key[0], depth + 1) : undefined;
  if (typeof key !== 'string') return undefined;
  try {
    const parsed = JSON.parse(key);
    if (!Array.isArray(parsed) || typeof parsed[0] !== 'string') return undefined;
    return parsed.length === 2 && typeof parsed[1] === 'string' && parsed[0].startsWith('[') && !parsed[0].startsWith('["[')
      ? parsed[0] : keyScope(parsed[0], depth + 1);
  } catch { return undefined; }
}
export async function hasLocalWork(scope: string) {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const keys = transaction.objectStore(storeName).getAllKeys();
    await transactionDone(transaction);
    requireLease();
    return keys.result.some(key => keyScope(key) === scope);
  } finally { database.close(); }
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Checkpoint write aborted'));
  });
}

export class IncompatibleCheckpointError extends Error {
  constructor() {
    super('Update InventoryStocks to a compatible version to open this draft. It is still saved on this device.');
  }
}

class StaleItemRevisionError extends IncompatibleCheckpointError {}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isCheckpointRef(value: unknown): value is Record<string, unknown> & CheckpointRef {
  return isRecord(value) && typeof value.source === 'string' && uuid.test(value.source) &&
    isPositiveInteger(value.generation);
}

function isOperand(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128;
}

function isFocus(value: unknown, mode: Mode, cartons: string, loose: string): boolean {
  if (value === null) return true;
  if (!isRecord(value)) return false;
  const { field, start, end } = value;
  const operand = field === 'loose' ? loose : field === 'cartons' && mode === 'cartons' ? cartons : null;
  return operand !== null && typeof start === 'number' && typeof end === 'number' &&
    Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end <= operand.length;
}

function isCheckpoint(value: unknown, itemId: string): value is Checkpoint {
  if (!isRecord(value) || !isCheckpointRef(value)) return false;
  const { schemaVersion, itemVersion, mode, cartons, loose, focus, parent } = value;
  const operations = value.operations;
  return validVersionFields({ schemaVersion, operations, reason: value.reason }) &&
    value.itemId === itemId && isPositiveInteger(itemVersion) &&
    (mode === 'cartons' || mode === 'units') && isOperand(cartons) && isOperand(loose) &&
    isFocus(focus, mode, cartons, loose) &&
    (parent == null || (isCheckpointRef(parent) && parent.source !== value.source));
}

function publicationLock(slot: CheckpointSlot) {
  return 'spectov-publication-' + (Array.isArray(slot) ? slot[0] : slot);
}

function ownerLock(token: string) {
  return 'spectov-editor-' + token;
}

let editorToken: Promise<string | undefined> | undefined;

export function getEditorToken() {
  return editorToken ??= new Promise<string | undefined>(resolve => {
    if (!navigator.locks) {
      resolve(undefined);
      return;
    }
    const token = crypto.randomUUID();
    void navigator.locks.request(ownerLock(token), () => {
      resolve(token);
      // The browser releases this liveness signal when the document goes away.
      return new Promise<void>(() => {});
    }).catch(() => resolve(undefined));
  });
}

function equalHead(left: unknown, right: CheckpointRef | undefined) {
  return right ? isCheckpointRef(left) && left.source === right.source && left.generation === right.generation
    : left === undefined;
}

function equalClaim(left: unknown, right: Claim | undefined) {
  return right ? isRecord(left) && left.token === right.token && left.epoch === right.epoch
    : left === undefined;
}

function eligibleCheckpoint(value: unknown, item: ItemRevision): value is Checkpoint {
  return isCheckpoint(value, item.id) && value.itemVersion === item.revision;
}

function decodeSlot(slot: CheckpointSlot, item: ItemRevision, raw: unknown, claim: unknown): CheckpointView {
  if (isRecord(raw) && 'schemaVersion' in raw && !isKnownVersion(raw.schemaVersion)) {
    throw new IncompatibleCheckpointError();
  }
  let head: Checkpoint | undefined;
  if (raw !== undefined) {
    if (!isCheckpoint(raw, item.id) || (Array.isArray(slot) && raw.source !== slot[1])) {
      throw new Error('Invalid stored checkpoint');
    }
    if (raw.itemVersion !== item.revision) throw new StaleItemRevisionError();
    head = { ...raw, parent: raw.parent ?? null };
  }
  if (claim === undefined) return { slot, head };
  if (!isRecord(claim) || typeof claim.token !== 'string' || !uuid.test(claim.token) ||
      !isPositiveInteger(claim.epoch)) throw new Error('Invalid stored editor claim');
  return { slot, head, claim: { token: claim.token, epoch: claim.epoch } };
}

async function readSlot<S>(
  slot: IDBValidKey,
  mode: IDBTransactionMode,
  use: (head: unknown, claim: unknown, transaction: IDBTransaction) => S,
  origin?: { view: CheckpointView; token: string },
): Promise<S> {
  const database = await openDatabase();
  try {
    requireLease();
    const transaction = database.transaction([storeName, claimStore], mode,
      mode === 'readwrite' ? { durability: 'strict' } : undefined);
    if (mode === 'readwrite') guardWrite(transaction);
    const heads = transaction.objectStore(storeName);
    const claims = transaction.objectStore(claimStore);
    const originHead = origin && heads.get(origin.view.slot);
    const originClaim = origin && claims.get(origin.view.slot);
    const head = heads.get(slot);
    const claim = claims.get(slot);
    let result: S;
    let error: unknown;
    claim.onsuccess = () => {
      try {
        requireLease();
        if (origin) assertOwner(origin.view, origin.token, originHead!.result, originClaim!.result);
        result = use(head.result, claim.result, transaction);
      } catch (cause) {
        error = cause;
        abortPending(transaction);
      }
    };
    await transactionDone(transaction).catch(cause => { throw error ?? cause; });
    requireLease();
    return result!;
  } finally {
    database.close();
  }
}

export async function readCheckpoint(
  slot: CheckpointSlot, item: ItemRevision,
): Promise<CheckpointView> {
  return readSlot(slot, 'readonly', (head, claim) => decodeSlot(slot, item, head, claim));
}

async function readNamedRecovery(key: string, item: ItemRevision) {
  const revisionKey = JSON.stringify([key, item.revision]);
  const revisionView = await readCheckpoint(revisionKey, item);
  if (revisionView.head) return revisionView;
  try {
    // A current base draft wins over an empty revision slot, even a claimed one.
    const base = await readCheckpoint(key, item);
    return base.head || !revisionView.claim ? base : revisionView;
  } catch (error) {
    if (!(error instanceof StaleItemRevisionError)) throw error;
    return revisionView;
  }
}

// Every array key that starts with this item's key: siblings, archives and nested records.
export function itemArrayRange(key: string) { return IDBKeyRange.bound([key], [key + '\u0000'], false, true); }

// Revision-named slots are created when the base slot is stale, but a head in one can later
// advance to a newer revision (a confirmed recording, a reviewed continuation). Recovery must
// therefore also find a current head by content, not only by the slot's name.
export async function readRecoveryCheckpoint(key: string, item: ItemRevision) {
  const named = await readNamedRecovery(key, item);
  if (named.head) return named;
  const candidates = (await readStringSlots(key)).filter(({ slot, value }) =>
    slot !== key && slot !== named.slot && eligibleCheckpoint(value, item));
  if (!candidates.length) return named;
  // Prefer the most recently created revision slot, then the latest generation.
  candidates.sort((a, b) => b.revision - a.revision || (b.value as Checkpoint).generation - (a.value as Checkpoint).generation);
  return readCheckpoint(candidates[0].slot, item);
}

// The base slot and every revision-named slot of this item, with their heads.
async function readStringSlots(key: string): Promise<{ slot: string; revision: number; value: unknown }[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const prefix = '[' + JSON.stringify(key) + ',';
    const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
    const keys = store.getAllKeys(range), values = store.getAll(range), base = store.get(key);
    await transactionDone(transaction);
    requireLease();
    const found: { slot: string; revision: number; value: unknown }[] = [];
    if (base.result !== undefined) found.push({ slot: key, revision: 0, value: base.result });
    keys.result.forEach((slot, index) => {
      if (typeof slot !== 'string') return;
      try {
        const [owner, revision] = JSON.parse(slot);
        if (owner === key && isPositiveInteger(revision)) found.push({ slot, revision, value: values.result[index] });
      } catch { /* not a revision slot */ }
    });
    return found;
  } finally {
    database.close();
  }
}

export async function claimCheckpoint(
  view: CheckpointView, item: ItemRevision, token: string, takeOver = false, origin?: CheckpointView,
): Promise<CheckpointView> {
  if (view.claim && view.claim.token !== token && !takeOver) {
    const { held } = await navigator.locks.query();
    if (!held || held.some(lock => lock.name === ownerLock(view.claim!.token))) return view;
  }
  return navigator.locks.request(publicationLock(view.slot), () =>
    readSlot(view.slot, 'readwrite', (head, claim, transaction) => {
      const current = decodeSlot(view.slot, item, head, claim);
      if (!equalHead(head, view.head) || !equalClaim(claim, view.claim)) throw new StaleCheckpointError();
      if (current.claim?.token === token) return current;
      if (Array.isArray(view.slot) && !current.head) throw new StaleCheckpointError();
      const next = { token, epoch: (current.claim?.epoch ?? 0) + 1 };
      if (!isPositiveInteger(next.epoch)) throw new Error('Invalid editor epoch');
      transaction.objectStore(claimStore).put(next, view.slot);
      return { ...current, claim: next };
    }, origin && { view: origin, token }));
}

function assertOwner(view: CheckpointView, token: string, head: unknown, claim: unknown) {
  if (view.claim?.token !== token || !equalClaim(claim, view.claim) || !equalHead(head, view.head)) {
    throw new StaleCheckpointError();
  }
}

export async function verifyCheckpoint(view: CheckpointView, token: string) {
  return readSlot(view.slot, 'readonly', (head, claim) => assertOwner(view, token, head, claim));
}

// H5 D-05 (b): the signed-in user deliberately discards this account's local work for one line: every
// draft slot, archive, fork parent, queued command, resolution and cached state under its key, with their
// claims. Only the tab that owns the open draft may do it, in one transaction, so no other write of this
// line lands half-way. Server records are untouched.
export async function discardLocalWork(key: string, view: CheckpointView, token: string) {
  const prefix = '[' + JSON.stringify(key) + ',';
  const revisionSlots = IDBKeyRange.bound(prefix, prefix + '\uffff');
  return readSlot(view.slot, 'readwrite', (head, claim, transaction) => {
    assertOwner(view, token, head, claim);
    for (const name of [storeName, claimStore]) {
      const store = transaction.objectStore(name);
      store.delete(key);
      store.delete(revisionSlots);
      store.delete(itemArrayRange(key));
    }
  });
}

// H5-02 Q7, N-8: what this device holds for one line of this account, by kind, never by content. Drafts count
// one per draft line of descent (archived generations are part of it); commands are recordings and
// resolutions the server has not settled, and of those, the ones sent without an answer (outcome unknown).
export type LineWork = { drafts: number; unsettled: number; unknown: number };
function lineRanges(key: string) {
  const prefix = '[' + JSON.stringify(key) + ',';
  return [IDBKeyRange.only(key), IDBKeyRange.bound(prefix, prefix + '￿'), itemArrayRange(key)];
}
export async function readLineWork(key: string): Promise<LineWork> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const store = transaction.objectStore(storeName);
    const reads = lineRanges(key).map(range => ({ keys: store.getAllKeys(range), values: store.getAll(range) }));
    await transactionDone(transaction);
    requireLease();
    const sources = new Set<string>();
    const work = { drafts: 0, unsettled: 0, unknown: 0 };
    for (const { keys, values } of reads) keys.result.forEach((slot, index) => {
      const value = values.result[index] as Record<string, unknown> | undefined;
      const nested = Array.isArray(slot) && Array.isArray(slot[1]) ? slot[1] as unknown[] : undefined;
      const kind = nested?.[0] === 'command' ? 'record' : nested?.[0] === 'resolution' && nested.length === 3 ? 'resolution' : undefined;
      if (kind) {
        const disposition = String(value?.disposition);
        if (!isSettled(kind, disposition)) work.unsettled++;
        if (disposition === 'unknown') work.unknown++;
      } else if (!nested || typeof nested[0] === 'string' && nested.length === 2) {
        if (isRecord(value) && typeof value.source === 'string') sources.add(value.source);
      }
    });
    work.drafts = sources.size;
    return work;
  } finally { database.close(); }
}

// H5-02 Q7: discard one line's work of this account when the line can no longer be opened, so no editor claim
// can be taken. The caller proves a current session of the same account first. Every record under the line's
// key goes in one transaction, as in discardLocalWork; it is refused while any tab still holds a live claim.
export async function discardLine(key: string) {
  const live = new Set(((navigator.locks ? (await navigator.locks.query()).held : undefined) ?? []).map(lock => lock.name));
  return readSlot(key, 'readwrite', (_head, _claim, transaction) => {
    const claims = transaction.objectStore(claimStore).getAll(itemArrayRange(key));
    const named = transaction.objectStore(claimStore).getAll(IDBKeyRange.bound('[' + JSON.stringify(key) + ',', '[' + JSON.stringify(key) + ',￿'));
    const base = transaction.objectStore(claimStore).get(key);
    base.onsuccess = () => {
      const all = [...claims.result, ...named.result, base.result].filter(isRecord);
      if (all.some(claim => typeof claim.token === 'string' && live.has(ownerLock(claim.token)))) { abortPending(transaction); return; }
      for (const name of [storeName, claimStore]) {
        for (const range of lineRanges(key)) transaction.objectStore(name).delete(range);
      }
    };
  });
}

export type RecordGrant = { issued: number; signature: string };
export type PendingRecord = {
  operationId: string; grant: RecordGrant; itemId: string; baseRevision: number;
  mode: Mode; cartons: string; loose: string; reason: string | null;
};
type OutboxEntry = { command: PendingRecord; disposition: string };

// Nested keys keep pending commands outside the existing archive picker range.
function commandKey(key: string, id: string): IDBValidKey { return [key, ['command', id]]; }

export async function enqueueRecord(
  key: string, view: CheckpointView, token: string, command: PendingRecord, draft: Draft,
  forkFrom: CheckpointRef | null,
) {
  return readSlot(view.slot, 'readwrite', (head, claim, transaction) => {
    assertOwner(view, token, head, claim);
    const previous = view.head;
    // Earlier confirmed recordings have advanced the row revision. This generation
    // depends on its own recording and on the selected fork parent.
    const operations = [command.operationId];
    const next: Checkpoint = withSchema({
      ...draft, operations, itemId: command.itemId, itemVersion: command.baseRevision,
      source: forkFrom ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
      generation: forkFrom ? 1 : (previous?.generation ?? 0) + 1,
      parent: forkFrom ?? previous?.parent ?? null,
    }, 3);
    if (!isCheckpoint(next, command.itemId)) throw new Error('Invalid recording checkpoint');
    const store = transaction.objectStore(storeName);
    store.add({command, disposition:'queued'}, commandKey(key,command.operationId));
    if (forkFrom && Array.isArray(view.slot)) {
      const slot: CheckpointSlot = [key, next.source];
      const claim = {token, epoch:1};
      store.add(next,slot);
      transaction.objectStore(claimStore).add(claim,slot);
      return {slot,head:next,claim};
    }
    if (forkFrom && previous) store.add(previous,[key,previous.source]);
    store.put(next, view.slot);
    return { ...view, head: next };
  });
}

export async function listRecords(key: string): Promise<OutboxEntry[]> {
  const database = await openDatabase();
  try {
    const tx=database.transaction(storeName,'readonly');
    const range=IDBKeyRange.bound(commandKey(key,''),commandKey(key,'\uffff'));
    const request=tx.objectStore(storeName).getAll(range);
    await transactionDone(tx);
    requireLease();
    return request.result;
  } finally {database.close();}
}

export async function markRecord(key: string, view: CheckpointView, token: string, command: PendingRecord, disposition: string) {
  return readSlot(view.slot,'readwrite',(head,claim,tx)=>{
    assertOwner(view,token,head,claim);
    // The durable disposition after this write, which a stale list may not know.
    const written={disposition};
    const store=tx.objectStore(storeName), keyForCommand=commandKey(key,command.operationId);
    const old=store.get(keyForCommand);
    old.onsuccess=()=>{
      try {
        requireLease();
        if(!old.result || JSON.stringify(old.result.command)!==JSON.stringify(command)) throw new StaleCheckpointError();
        written.disposition=mergeOutcome('record',old.result.disposition,disposition);
        if(written.disposition!==old.result.disposition) store.put({command,disposition:written.disposition},keyForCommand);
      } catch {abortPending(tx);}
    };
    return written;
  });
}

export async function advanceRecordedCheckpoint(
  key: string, view: CheckpointView, token: string, command: PendingRecord, revision: number,
) {
  return readSlot(view.slot, 'readwrite', (head, claim, tx) => {
    assertOwner(view, token, head, claim);
    const previous = view.head;
    if (!previous || previous.operations?.length !== 1 ||
        previous.operations[0] !== command.operationId || previous.itemVersion !== command.baseRevision ||
        revision !== command.baseRevision + 1) return view;
    // Only the draft whose values were recorded becomes the recorded draft.
    if (previous.mode !== command.mode || previous.loose !== command.loose ||
        (previous.mode === 'units' ? '' : previous.cartons) !== command.cartons ||
        (previous.reason?.trim() || null) !== command.reason) return view;
    const store = tx.objectStore(storeName);
    const archived = parentKey(key, previous);
    const existing = store.get(archived);
    existing.onsuccess = () => {
      try {
        requireLease();
        if (!existing.result) store.add(previous, archived);
        else if (JSON.stringify(existing.result) !== JSON.stringify(previous)) abortPending(tx);
      } catch { abortPending(tx); }
    };
    const next = {...previous, itemVersion:revision, generation:previous.generation + 1};
    store.put(next, view.slot);
    return {...view, head:next};
  });
}

export type ConflictRef = {id:string;version:number};
type SharedRow = {itemId:string;revision:number;quantity:number|null;conflict?:ConflictRef|null};
// session: the sign-in time of the session that wrote this view (H5-02 Q2). A view without it is from an earlier client.
type SharedView = {cursor:number;visibility:string;rows:SharedRow[];session?:number};
export async function cachedCount(key:string):Promise<SharedView|undefined> {
  return readSlot([key,['shared']], 'readonly', value=>value as SharedView|undefined);
}
export async function applyCount(key:string, prior:SharedView|undefined, next:SharedView) {
  return readSlot([key,['shared']], 'readwrite',(previous,_claim,tx)=>{
    const current = previous as SharedView|undefined;
    if (current?.cursor!==prior?.cursor || current?.visibility!==prior?.visibility) throw new StaleCheckpointError();
    tx.objectStore(storeName).put(next,[key,['shared']]);
  });
}

export type Resolution = { operationId:string;grant:RecordGrant;version:number;selected:string };
export type ResolutionEntry = { conflictId:string;command:Resolution;disposition:string;superseded?:boolean };
function resolutionKey(key:string,id:string,version:number):IDBValidKey { return [key,['resolution',id,version]]; }
function isResolutionEntry(value:unknown):value is ResolutionEntry {
  if(!isRecord(value) || typeof value.conflictId!=='string' || !uuid.test(value.conflictId) ||
      typeof value.disposition!=='string' || !isRecord(value.command)) return false;
  const {operationId,grant,version,selected}=value.command;
  return typeof operationId==='string' && /^[a-f0-9]{64}\.[a-f0-9-]{36}$/.test(operationId) &&
    isRecord(grant) && Number.isSafeInteger(grant.issued) && typeof grant.signature==='string' &&
    isPositiveInteger(version) && typeof selected==='string' && /^[1-9]\d{0,18}$/.test(selected);
}
// The intent is durable before dispatch. One conflict version keeps one operation identity:
// a second choice for the same version returns the stored intent instead of a new command.
export async function stageResolution(key:string, view:CheckpointView|undefined, token:string|undefined, id:string, command:Resolution) {
  const slot=resolutionKey(key,id,command.version);
  return readSlot(slot,'readwrite',(stored,_claim,tx)=>{
    const store=tx.objectStore(storeName);
    const entry:ResolutionEntry={conflictId:id,command,disposition:'staged'};
    if(stored!==undefined) {
      if(!isResolutionEntry(stored) || stored.conflictId!==id) throw new Error('Invalid stored resolution');
      if(!isReplaceableResolution(stored.disposition) || stored.command.grant.issued>=command.grant.issued) return stored;
      // Keep the refused attempt as history beside the new intent.
      store.add({...stored,superseded:true},[key,['resolution',id,command.version,'attempt',stored.command.operationId]]);
      store.put(entry,slot);
      return entry;
    }
    store.add(entry,slot);
    return entry;
  },view && token ? {view,token} : undefined);
}

export async function listResolutions(key:string):Promise<ResolutionEntry[]> {
  const database=await openDatabase();
  try {
    const tx=database.transaction(storeName,'readonly');
    const request=tx.objectStore(storeName).getAll(IDBKeyRange.bound([key,['resolution']],[key,['resolution',[]]]));
    await transactionDone(tx);
    requireLease();
    return request.result.filter(isResolutionEntry);
  } finally {database.close();}
}

// An editor passes its owned view. A Reviewer has no draft to own and serializes by lock instead.
export async function markResolution(key:string,view:CheckpointView|undefined,token:string|undefined,entry:ResolutionEntry,disposition:string) {
  const slot=resolutionKey(key,entry.conflictId,entry.command.version);
  return readSlot(slot,'readwrite',(stored,_claim,tx)=>{
    if(!isResolutionEntry(stored) || JSON.stringify(stored.command)!==JSON.stringify(entry.command)) throw new StaleCheckpointError();
    const merged=mergeOutcome('resolution',stored.disposition,disposition);
    if(merged===stored.disposition) return stored;
    const next={...stored,disposition:merged};
    tx.objectStore(storeName).put(next,slot);
    return next;
  },view && token ? {view,token} : undefined);
}

export async function readStaleDrafts(key:string,item:ItemRevision):Promise<Checkpoint[]> {
  const database=await openDatabase();
  try {
    const tx=database.transaction(storeName,'readonly');
    const store=tx.objectStore(storeName);
    // Only this item's slots: the plain key, its per-revision keys and its array-keyed slots.
    const revisionPrefix='['+JSON.stringify(key)+',';
    const reads=[store.getAll(key),store.getAll(IDBKeyRange.bound(revisionPrefix,revisionPrefix+'\uffff')),
      store.getAll(IDBKeyRange.bound([key],[key,[]]))];
    await transactionDone(tx);
    requireLease();
    return reads.flatMap(read=>read.result).filter((value):value is Checkpoint=>
      isCheckpoint(value,item.id) && value.itemVersion<item.revision);
  } finally {database.close();}
}

// D-02: the explicitly continued draft becomes the head of the current revision slot, which is
// what recovery opens after a reload. If that slot already holds a current draft, or another
// open editor holds it, the continuation becomes a new sibling draft instead. Nothing is replaced.
export async function advanceReviewedDraft(
  key:string,view:CheckpointView,token:string,item:ItemRevision,draft:Draft,liveTokens:string[]=[],
):Promise<CheckpointView> {
  const target=JSON.stringify([key,item.revision]);
  return readSlot(view.slot,'readwrite',(head,claim,tx)=>{
    assertOwner(view,token,head,claim);
    const next:Checkpoint=withSchema({...draft,source:crypto.randomUUID(),generation:1,
      itemId:item.id,itemVersion:item.revision,parent:null},1);
    if(!isCheckpoint(next,item.id))throw new Error('Invalid reviewed draft');
    const heads=tx.objectStore(storeName), claims=tx.objectStore(claimStore);
    const result:CheckpointView={slot:target,head:next,claim:{token,epoch:1}};
    const sibling=()=>{
      const slot:CheckpointSlot=[key,next.source];
      heads.add(next,slot);
      claims.add({token,epoch:1},slot);
      result.slot=slot; result.claim={token,epoch:1};
    };
    // At most one current draft lives in the base and revision-named slots, so recovery by
    // content stays unambiguous. Any other continuation is a sibling, listed by Find drafts.
    const prefix='['+JSON.stringify(key)+',';
    const named=heads.getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')), base=heads.get(key);
    // Sibling and archived drafts too: every array-keyed slot of this item.
    const siblings=heads.getAll(itemArrayRange(key));
    const existing=heads.get(target), owner=claims.get(target);
    owner.onsuccess=()=>{
      try {
        requireLease();
        const held=owner.result as Claim|undefined;
        const stored=[...named.result,base.result,existing.result];
        // A draft newer than this tab's revision, in any slot, means its view is outdated: write nothing.
        if([...stored,...siblings.result].some(value=>isRecord(value) && value.itemId===item.id &&
            typeof value.itemVersion==='number' && value.itemVersion>item.revision)) {
          abortPending(tx); return;
        }
        // Never write over an occupied slot, whatever its revision or whether its editor is open.
        const current=stored.some(value=>eligibleCheckpoint(value,item));
        if(current || existing.result!==undefined || held && held.token!==token && liveTokens.includes(held.token)) {
          sibling(); return;
        }
        if(view.slot===target){ heads.put(next,target); result.claim=view.claim; return; }
        const taken={token,epoch:(held?.epoch??0)+1};
        heads.put(next,target);
        claims.put(taken,target);
        result.claim=taken;
      } catch { abortPending(tx); }
    };
    return result;
  });
}

export async function publishWithClaim<T>(
  view: CheckpointView, token: string, dispatch: () => Promise<T>,
): Promise<T> {
  const { inFlight } = await navigator.locks.request(publicationLock(view.slot), async () => {
    await verifyCheckpoint(view, token);
    // Block claim changes through dispatch. An already-sent request may finish after takeover.
    const inFlight = dispatch();
    // A rejected fetch can settle before the lock result reaches the caller.
    void inFlight.catch(() => {});
    return { inFlight };
  });
  return inFlight;
}

// Array-valued suffixes sort outside the archive picker’s string-key range.
function parentKey(key: string, parent: CheckpointRef): IDBValidKey {
  return [key, [parent.source, parent.generation]];
}

export async function readForkParent(key: string, item: ItemRevision, parent: CheckpointRef) {
  return readSlot(parentKey(key, parent), 'readonly', head =>
    eligibleCheckpoint(head, item) && equalHead(head, parent) ? head : undefined);
}

export async function writeCheckpoint(
  key: string, view: CheckpointView, token: string, itemId: string, itemVersion: number,
  draft: Draft, forkFrom: CheckpointRef | null, independent = false,
): Promise<CheckpointView> {
  return readSlot(view.slot, 'readwrite', (head, claim, transaction) => {
    // An independent fork only adds a new slot. Its parent is the snapshot the editor saw.
    if (!independent) assertOwner(view, token, head, claim);
    const item = { id: itemId, revision: itemVersion };
    const previous = independent ? view.head : decodeSlot(view.slot, item, head, claim).head;
    if (previous && !eligibleCheckpoint(previous, item)) throw new IncompatibleCheckpointError();

    const fork = independent || forkFrom !== null;
    const saved: Checkpoint = withSchema({
      ...draft, itemId, itemVersion,
      ...(previous?.operations ? { operations: previous.operations } : {}),
      source: fork ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
      generation: fork ? 1 : (previous?.generation ?? 0) + 1,
      parent: fork ? forkFrom ?? (previous ? { source: previous.source, generation: previous.generation } : null) : previous?.parent ?? null,
    }, previous?.schemaVersion ?? 1);
    if (!isCheckpoint(saved, itemId)) throw new Error('Invalid checkpoint');
    const store = transaction.objectStore(storeName);
    if (independent && !forkFrom && previous) {
      const keyForParent = parentKey(key, previous);
      const retained = store.get(keyForParent);
      retained.onsuccess = () => {
        try {
          requireLease();
          if (retained.result === undefined) store.add(previous, keyForParent);
          else if (!eligibleCheckpoint(retained.result, item) || !equalHead(retained.result, previous)) {
            abortPending(transaction);
          }
        } catch {
          abortPending(transaction);
        }
      };
    }
    if (independent || (fork && Array.isArray(view.slot))) {
      const slot: CheckpointSlot = [key, saved.source];
      const next = { token, epoch: 1 };
      store.add(saved, slot);
      transaction.objectStore(claimStore).add(next, slot);
      return { slot, head: saved, claim: next };
    }
    if (fork && previous) store.add(previous, [key, previous.source]);
    store.put(saved, view.slot);
    return { ...view, head: saved };
  });
}

export type DraftChoice = CheckpointRef & { slot?: CheckpointSlot };
export async function readArchivedCheckpoints(key: string, item: ItemRevision, openSlot?: CheckpointSlot): Promise<{
  choices: DraftChoice[];
  incompatible: boolean;
}> {
  const siblings = await readSiblingCheckpoints(key, item);
  // The open draft is not offered again, whether it is a sibling or a named slot.
  const openSibling = Array.isArray(openSlot) && openSlot[0] === key ? openSlot[1] : undefined;
  siblings.choices = siblings.choices.filter(choice => choice.source !== openSibling);
  // Current drafts in the base or revision-named slots are listed too, except the open one.
  const named = (await readStringSlots(key)).filter(({ slot, value }) => slot !== openSlot && eligibleCheckpoint(value, item))
    .map(({ slot, value }) => ({ source: (value as Checkpoint).source, generation: (value as Checkpoint).generation, slot }));
  return { choices: [...siblings.choices, ...named], incompatible: siblings.incompatible };
}

async function readSiblingCheckpoints(key: string, item: ItemRevision): Promise<{
  choices: DraftChoice[];
  incompatible: boolean;
}> {
  const database = await openDatabase();
  try {
    requireLease();
    const transaction = database.transaction(storeName, 'readonly');
    const range = IDBKeyRange.bound([key, ''], [key, '\uffff']);
    const store = transaction.objectStore(storeName);
    const keys = store.getAllKeys(range);
    const read = store.getAll(range);
    await transactionDone(transaction);
    requireLease();
    const choices: CheckpointRef[] = [];
    read.result.forEach((value: unknown, index) => {
      const storedKey = keys.result[index];
      if (Array.isArray(storedKey) && storedKey.length === 2 && storedKey[0] === key &&
          eligibleCheckpoint(value, item) && value.source === storedKey[1]) {
        choices.push({ source: value.source, generation: value.generation });
      }
    });
    return { choices, incompatible: choices.length !== read.result.length };
  } finally {
    database.close();
  }
}

// A local save is reported only if the saved head can be reopened: by recovery, or from the picker.
export async function isRecoverable(key: string, item: ItemRevision, head: CheckpointRef & { itemVersion?: number }) {
  // D-02: a draft saved at an earlier revision is reopened only through the comparison list.
  if (typeof head.itemVersion === 'number' && head.itemVersion < item.revision) {
    return (await readStaleDrafts(key, item)).some(draft => equalHead(draft, head));
  }
  const recovered = await readRecoveryCheckpoint(key, item);
  if (equalHead(recovered.head, head)) return true;
  const { choices } = await readArchivedCheckpoints(key, item);
  return choices.some(choice => equalHead(choice, head));
}

export async function activateArchivedCheckpoint(
  key: string, view: CheckpointView, token: string, item: ItemRevision, choice: CheckpointRef,
): Promise<CheckpointView> {
  if (Array.isArray(view.slot)) throw new StaleCheckpointError();
  const database = await openDatabase();
  try {
    requireLease();
    const transaction = database.transaction([storeName, claimStore], 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore(storeName);
    const claims = transaction.objectStore(claimStore);
    guardWrite(transaction);
    const archivedKey = [key, choice.source];
    const previous = store.get(key);
    const owner = claims.get(key);
    const archivedOwner = claims.get(archivedKey);
    const pick = store.get(archivedKey);
    pick.onsuccess = () => {
      try {
        requireLease();
        assertOwner(view, token, previous.result, owner.result);
        if (archivedOwner.result !== undefined || !eligibleCheckpoint(pick.result, item) ||
            !equalHead(pick.result, choice) ||
            (previous.result !== undefined && !eligibleCheckpoint(previous.result, item))) {
          throw new StaleCheckpointError();
        }
        if (previous.result) store.add(previous.result, [key, previous.result.source]);
        store.put(pick.result, key);
        store.delete(archivedKey);
      } catch {
        abortPending(transaction);
      }
    };
    await transactionDone(transaction);
    requireLease();
    return { ...view, head: { ...pick.result, parent: pick.result.parent ?? null } };
  } finally {
    database.close();
  }
}
