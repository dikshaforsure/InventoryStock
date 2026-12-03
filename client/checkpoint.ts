export type Mode = 'cartons' | 'units';
export type Focus = { field: 'cartons' | 'loose'; start: number; end: number };
export type Draft = { mode: Mode; cartons: string; loose: string; focus: Focus | null };
export type CheckpointRef = { source: string; generation: number };
export type Checkpoint = Draft & CheckpointRef & {
  schemaVersion: 1;
  itemId: string;
  itemVersion: number;
  parent: CheckpointRef | null;
};

const databaseName = 'spectov-checkpoints';
const storeName = 'heads';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      const database = request.result;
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
  return schemaVersion === 1 && value.itemId === itemId && isPositiveInteger(itemVersion) &&
    (mode === 'cartons' || mode === 'units') && isOperand(cartons) && isOperand(loose) &&
    isFocus(focus, mode, cartons, loose) &&
    (parent == null || (isCheckpointRef(parent) && parent.source !== value.source));
}

function updateCheckpoint(transaction: IDBTransaction, update: () => void) {
  try {
    update();
  } catch {
    transaction.abort();
  }
}

export async function readCheckpoint(key: string, itemId: string): Promise<Checkpoint | undefined> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(key);
    await transactionDone(transaction);
    const value: unknown = request.result;
    if (value === undefined) return undefined;
    if (isRecord(value) && 'schemaVersion' in value && value.schemaVersion !== 1) {
      throw new IncompatibleCheckpointError();
    }
    if (!isCheckpoint(value, itemId)) throw new Error('Invalid stored checkpoint');
    return { ...value, parent: value.parent ?? null };
  } finally {
    database.close();
  }
}

export async function writeCheckpoint(
  key: string, itemId: string, itemVersion: number, draft: Draft, forkFrom: CheckpointRef | null,
): Promise<Checkpoint> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore(storeName);
    const read = store.get(key);
    let saved: Checkpoint;
    read.onsuccess = () => updateCheckpoint(transaction, () => {
      if (read.result !== undefined && !isCheckpoint(read.result, itemId)) {
        transaction.abort();
        return;
      }
      const previous = read.result as Checkpoint | undefined;
      saved = {
        ...draft, itemId, itemVersion, schemaVersion: 1,
        source: forkFrom ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
        generation: forkFrom ? 1 : (previous?.generation ?? 0) + 1,
        parent: forkFrom ?? previous?.parent ?? null,
      };
      if (!isCheckpoint(saved, itemId)) {
        transaction.abort();
        return;
      }
      if (forkFrom && previous) store.add(previous, [key, previous.source]);
      store.put(saved, key);
    });
    await transactionDone(transaction);
    return saved!;
  } finally {
    database.close();
  }
}

export async function readArchivedCheckpoints(key: string, itemId: string): Promise<{
  choices: CheckpointRef[];
  incompatible: boolean;
}> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const range = IDBKeyRange.bound([key, ''], [key, '\uffff']);
    const store = transaction.objectStore(storeName);
    const keys = store.getAllKeys(range);
    const read = store.getAll(range);
    await transactionDone(transaction);
    const choices: CheckpointRef[] = [];
    read.result.forEach((value: unknown, index) => {
      const storedKey = keys.result[index];
      if (Array.isArray(storedKey) && storedKey.length === 2 && storedKey[0] === key &&
          isCheckpoint(value, itemId) && value.source === storedKey[1]) {
        choices.push({ source: value.source, generation: value.generation });
      }
    });
    return { choices, incompatible: choices.length !== read.result.length };
  } finally {
    database.close();
  }
}

export async function activateArchivedCheckpoint(
  key: string, itemId: string, choice: CheckpointRef,
): Promise<Checkpoint> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore(storeName);
    const archivedKey = [key, choice.source];
    const previous = store.get(key);
    const pick = store.get(archivedKey);
    pick.onsuccess = () => updateCheckpoint(transaction, () => {
      if (!isCheckpoint(pick.result, itemId) || pick.result.source !== choice.source ||
          pick.result.generation !== choice.generation ||
          (previous.result !== undefined && !isCheckpoint(previous.result, itemId))) {
        transaction.abort();
        return;
      }
      if (previous.result) store.add(previous.result, [key, previous.result.source]);
      store.put(pick.result, key);
      store.delete(archivedKey);
    });
    await transactionDone(transaction);
    return { ...pick.result, parent: pick.result.parent ?? null };
  } finally {
    database.close();
  }
}
