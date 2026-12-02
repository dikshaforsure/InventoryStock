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
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Checkpoint write aborted'));
  });
}

export async function readCheckpoint(key: string): Promise<Checkpoint | undefined> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(key);
    await transactionDone(transaction);
    if (request.result && request.result.schemaVersion !== 1) {
      throw new Error('A compatible client is required');
    }
    return request.result && { ...request.result, parent: request.result.parent ?? null };
  } finally {
    database.close();
  }
}

export async function writeCheckpoint(
  key: string, itemId: string, itemVersion: number, draft: Draft, forkFrom: CheckpointRef | null,
): Promise<Checkpoint> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const read = store.get(key);
    let saved: Checkpoint;
    read.onsuccess = () => {
      if (read.result && read.result.schemaVersion !== 1) {
        transaction.abort();
        return;
      }
      const previous = read.result as Checkpoint | undefined;
      if (forkFrom && previous) store.put(previous, [key, previous.source]);
      saved = {
        ...draft, itemId, itemVersion, schemaVersion: 1,
        source: forkFrom ? crypto.randomUUID() : previous?.source ?? crypto.randomUUID(),
        generation: forkFrom ? 1 : (previous?.generation ?? 0) + 1,
        parent: forkFrom ?? previous?.parent ?? null,
      };
      store.put(saved, key);
    };
    await transactionDone(transaction);
    return saved!;
  } finally {
    database.close();
  }
}

export async function readArchivedCheckpoints(key: string): Promise<CheckpointRef[]> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readonly');
    const range = IDBKeyRange.bound([key, ''], [key, '\uffff']);
    const read = transaction.objectStore(storeName).getAll(range);
    await transactionDone(transaction);
    return read.result.map(({ source, generation }) => ({ source, generation }));
  } finally {
    database.close();
  }
}

export async function activateArchivedCheckpoint(key: string, source: string): Promise<Checkpoint> {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const archivedKey = [key, source];
    const previous = store.get(key);
    const pick = store.get(archivedKey);
    pick.onsuccess = () => {
      if (pick.result?.schemaVersion !== 1 || (previous.result && previous.result.schemaVersion !== 1)) {
        transaction.abort();
        return;
      }
      if (previous.result) store.put(previous.result, [key, previous.result.source]);
      store.put(pick.result, key);
      store.delete(archivedKey);
    };
    await transactionDone(transaction);
    return { ...pick.result, parent: pick.result.parent ?? null };
  } finally {
    database.close();
  }
}
