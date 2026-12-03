export const maximumLease = 24 * 60 * 60 * 1000;
export const lockedMessage = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';

export type Sample = { ticks: number; wall: number };
export type Grant = { issued: number; serverNow: number; expires: number; qualified: boolean };

// The server duration starts no later than request dispatch. Neither local clock can renew it.
// A large unobserved gap or clock disagreement ends continuity early.
export function liveBudget(start: Sample, grant: Grant) {
  const duration = grant.expires - grant.issued;
  const deadline = start.ticks + (grant.expires - grant.serverNow) - 1000;
  let last = start;
  let live = grant.qualified === true && Number.isSafeInteger(grant.issued) &&
    Number.isSafeInteger(grant.serverNow) && grant.serverNow >= grant.issued &&
    Number.isSafeInteger(grant.expires) && duration > 0 && duration <= maximumLease;
  return (now: Sample) => {
    const elapsed = now.ticks - start.ticks;
    live = live && now.ticks >= last.ticks && now.ticks - last.ticks <= 5000 &&
      now.wall >= last.wall && Math.abs(now.wall - start.wall - elapsed) <= 1000 &&
      now.ticks < deadline;
    last = now;
    return live;
  };
}

export const sample = (): Sample => ({ ticks: performance.now(), wall: Date.now() });
let valid: ReturnType<typeof liveBudget> | undefined;
let onLock: (() => void) | undefined;

const writes = new Set<IDBTransaction>();
export function guardWrite(transaction: IDBTransaction) {
  writes.add(transaction);
  const finished = () => writes.delete(transaction);
  transaction.addEventListener('abort', finished, { once: true });
  transaction.addEventListener('complete', finished, { once: true });
}

export function abortPending(transaction: IDBTransaction) {
  try { transaction.abort(); } catch (error) {
    if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
  }
}

export function lockWork() {
  valid = undefined;
  const callback = onLock;
  onLock = undefined;
  callback?.();
  for (const transaction of writes) {
    abortPending(transaction);
  }
}

export function beginLease(start: Sample, grant: Grant, locked: () => void) {
  onLock = locked;
  valid = liveBudget(start, grant);
  requireLease();
}

export function requireLease() {
  if (valid?.(sample())) return;
  lockWork();
  throw new Error(lockedMessage);
}
