import { abortPending, guardWrite, requireLease } from './lease';

export type Mode = 'cartons' | 'units';
export type Focus = { field: 'cartons' | 'loose'; start: number; end: number };
export type Draft = { mode: Mode; cartons: string; loose: string; focus: Focus | null };
export type CheckpointRef = { source: string; generation: number };
type ItemRevision = { id: string; revision: number };
export type Checkpoint = Draft & CheckpointRef & {
  schemaVersion: 1 | 3;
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
      reject(new Error('Close older SpectoV tabs and try again'));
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
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Checkpoint write aborted'));
  });
}

export class IncompatibleCheckpointError extends Error {
  constructor() {
    super('Update SpectoV to a compatible version to open this draft. It is still saved on this device.');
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
  return (schemaVersion === 1 || schemaVersion === 3 && Array.isArray(operations) &&
    operations.length <= 32 && operations.every(operationId => typeof operationId === 'string' &&
      /^[a-f0-9]{64}\.[a-f0-9-]{36}$/.test(operationId))) &&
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
  if (isRecord(raw) && 'schemaVersion' in raw && raw.schemaVersion !== 1 && raw.schemaVersion !== 3) {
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

export async function readRecoveryCheckpoint(key: string, item: ItemRevision) {
  const revisionKey = JSON.stringify([key, item.revision]);
  const revisionView = await readCheckpoint(revisionKey, item);
  if (revisionView.head || revisionView.claim) return revisionView;
  try {
    return await readCheckpoint(key, item);
  } catch (error) {
    if (!(error instanceof StaleItemRevisionError)) throw error;
    return revisionView;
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
    const next: Checkpoint = {
      ...draft, schemaVersion: 3, operations, itemId: command.itemId, itemVersion: command.baseRevision,
      source: forkFrom ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
      generation: forkFrom ? 1 : (previous?.generation ?? 0) + 1,
      parent: forkFrom ?? previous?.parent ?? null,
    };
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
    const store=tx.objectStore(storeName), keyForCommand=commandKey(key,command.operationId);
    const old=store.get(keyForCommand);
    old.onsuccess=()=>{
      try {
        requireLease();
        if(!old.result || JSON.stringify(old.result.command)!==JSON.stringify(command)) throw new StaleCheckpointError();
        if(!['recorded','contested'].includes(old.result.disposition)) store.put({command,disposition},keyForCommand);
      } catch {abortPending(tx);}
    };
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
type SharedView = {cursor:number;visibility:string;rows:SharedRow[]};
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
export type ResolutionEntry = { conflictId:string;command:Resolution;disposition:string };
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
// The server refused these without executing them (a persisted closed receipt, or a deadline
// that is checked only after the receipt lookup), so a fresh grant may try again.
const replaceableResolution=['closed','expired-unconfirmed'];
export async function stageResolution(key:string, view:CheckpointView|undefined, token:string|undefined, id:string, command:Resolution) {
  const slot=resolutionKey(key,id,command.version);
  return readSlot(slot,'readwrite',(stored,_claim,tx)=>{
    const store=tx.objectStore(storeName);
    const entry:ResolutionEntry={conflictId:id,command,disposition:'staged'};
    if(stored!==undefined) {
      if(!isResolutionEntry(stored) || stored.conflictId!==id) throw new Error('Invalid stored resolution');
      if(!replaceableResolution.includes(stored.disposition) || stored.command.grant.issued>=command.grant.issued) return stored;
      // Keep the refused attempt as history beside the new intent.
      store.add(stored,[key,['resolution',id,command.version,'attempt',stored.command.operationId]]);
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

const settledResolution=['resolved','stale-conflict','payload-mismatch','closed'];
// An editor passes its owned view. A Reviewer has no draft to own and serializes by lock instead.
export async function markResolution(key:string,view:CheckpointView|undefined,token:string|undefined,entry:ResolutionEntry,disposition:string) {
  const slot=resolutionKey(key,entry.conflictId,entry.command.version);
  return readSlot(slot,'readwrite',(stored,_claim,tx)=>{
    if(!isResolutionEntry(stored) || JSON.stringify(stored.command)!==JSON.stringify(entry.command)) throw new StaleCheckpointError();
    // A settled server answer is final. Later lookups cannot downgrade it.
    if(settledResolution.includes(stored.disposition)) return stored;
    const next={...stored,disposition};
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
// what recovery opens after a reload. Earlier drafts stay untouched in their own slots.
export async function advanceReviewedDraft(
  key:string,view:CheckpointView,token:string,item:ItemRevision,draft:Draft,
):Promise<CheckpointView> {
  const target=JSON.stringify([key,item.revision]);
  return readSlot(view.slot,'readwrite',(head,claim,tx)=>{
    assertOwner(view,token,head,claim);
    const next:Checkpoint={...draft,source:crypto.randomUUID(),generation:1,schemaVersion:1,
      itemId:item.id,itemVersion:item.revision,parent:null};
    if(!isCheckpoint(next,item.id))throw new Error('Invalid reviewed draft');
    const heads=tx.objectStore(storeName), claims=tx.objectStore(claimStore);
    if(view.slot===target){
      // Same slot: it must not already hold a current draft.
      if(head!==undefined && eligibleCheckpoint(head,item)) throw new StaleCheckpointError();
      heads.put(next,target);
      return {slot:target,head:next,claim:view.claim};
    }
    const existing=heads.get(target), owner=claims.get(target);
    const taken={token,epoch:1};
    owner.onsuccess=()=>{
      try {
        requireLease();
        const held=owner.result as Claim|undefined;
        // Never take over a current draft or another editor's claim here.
        if(existing.result!==undefined || held && held.token!==token) { abortPending(tx); return; }
        taken.epoch=(held?.epoch??0)+1;
        heads.add(next,target);
        claims.put(taken,target);
      } catch { abortPending(tx); }
    };
    return {slot:target,head:next,claim:taken};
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
    const saved: Checkpoint = {
      ...draft, itemId, itemVersion, schemaVersion: previous?.schemaVersion ?? 1,
      ...(previous?.operations ? { operations: previous.operations } : {}),
      source: fork ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
      generation: fork ? 1 : (previous?.generation ?? 0) + 1,
      parent: fork ? forkFrom ?? (previous ? { source: previous.source, generation: previous.generation } : null) : previous?.parent ?? null,
    };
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

export async function readArchivedCheckpoints(key: string, item: ItemRevision): Promise<{
  choices: CheckpointRef[];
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
