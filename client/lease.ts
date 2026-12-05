export const maximumLease = 24 * 60 * 60 * 1000;
export const lockedMessage = 'Protected work is locked. Saved work is retained. Connect and reauthenticate to restore eligible work.';

export type Sample = { ticks: number; wall: number };
// qualified: true for a device qualified for protected offline work; 'online' for an online-only device,
// whose lease is also live only while it is connected (pilot decision 2026-12-05).
export type Grant = { issued: number; serverNow: number; expires: number; qualified: boolean | 'online' };
const connected = () => typeof navigator === 'undefined' || navigator.onLine !== false;

// The server duration starts no later than request dispatch. Neither local clock can renew it.
// A large unobserved gap or clock disagreement ends continuity early.
export function liveBudget(start: Sample, grant: Grant, isConnected: () => boolean = connected) {
  const onlineOnly = grant.qualified === 'online';
  // The remaining offline window this server contact grants. Hosted, the lease is renewed on each contact, so
  // it is measured from serverNow; it is never longer than 24 hours (owner decision, December 5, 2026, third).
  const duration = Math.min(grant.expires - grant.issued, grant.expires - grant.serverNow);
  const remaining = grant.expires - grant.serverNow;
  const deadline = start.ticks + (grant.expires - grant.serverNow) - 1000;
  let last = start;
  let live = (grant.qualified === true || onlineOnly) && Number.isSafeInteger(grant.issued) &&
    Number.isSafeInteger(grant.serverNow) && grant.serverNow >= grant.issued &&
    Number.isSafeInteger(grant.expires) && duration > 0 && remaining <= maximumLease;
  return (now: Sample) => {
    const elapsed = now.ticks - start.ticks;
    live = live && (!onlineOnly || isConnected()) && now.ticks >= last.ticks && now.ticks - last.ticks <= 5000 &&
      now.wall >= last.wall && Math.abs(now.wall - start.wall - elapsed) <= 1000 &&
      now.ticks < deadline;
    last = now;
    return live;
  };
}

export const sample = (): Sample => ({ ticks: performance.now(), wall: Date.now() });
let valid: ReturnType<typeof liveBudget> | undefined;
let onLock: (() => void) | undefined;
let online = false;
let heartbeat: ReturnType<typeof setInterval> | undefined;
// True once this page holds an online-only lease; it stays true after the lock, for the notice.
export const onlineOnly = () => online;
export const onlineOnlyNotice = 'This device works online only. Protected work locks when the connection is lost; work saved on this device is kept.';
// An online-only device proves its connection every few seconds; a failed check locks, as going offline does.
const heartbeatMs = 5000;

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
  isLocked = true;
  if (typeof window !== 'undefined') setTimeout(recoverIfLive, 1000);
  clearInterval(heartbeat);
  heartbeat = undefined;
  const callback = onLock;
  onLock = undefined;
  callback?.();
  for (const transaction of writes) {
    abortPending(transaction);
  }
}

// Owner decision, December 5, 2026 (third), hosted server only. Background tabs, sleeping laptops and phones
// that freeze a page pause this page's timers, which the continuity check above reads as a gap and used to lock
// within minutes although the session was live. On the hosted server, while the device is online and the lease
// deadline (24 h from the last server contact) has not passed, such a lock is settled with the server instead:
// the live session is checked again and a fresh lease replaces the old one. A refusal, no connection or a passed
// deadline still locks and needs a fresh sign-in, as before; so does a server 401 or a displaced editor.
// Offline (owner request, December 5, 2026): the open page keeps working until the same deadline, measured by this
// device's clock; a clock set back ends it. Nothing is sent until the device is online again.
let deadlineWall = 0;
let lastWall = 0;
let lastGrant: Grant | undefined;
let renewing = false;
const hostedDevice = () => { try { return localStorage.getItem('spectov-hosted') === '1'; } catch { return false; } };
const insideLease = () => hostedDevice() && Date.now() < deadlineWall;

function continueOffline(): boolean {
  const now = Date.now();
  if (!lastGrant || now < lastWall || now >= deadlineWall) return false;
  const serverNow = lastGrant.expires - (deadlineWall + 1000 - now);
  valid = liveBudget(sample(), { ...lastGrant, serverNow });
  lastWall = now;
  return valid(sample());
}

function renew(): boolean {
  if (!valid || !insideLease()) return false;
  if (!connected()) return continueOffline();
  if (renewing) return true;
  renewing = true;
  const start = sample();
  fetch('/api/session/grant', { cache: 'no-store' })
    .then(response => response.ok ? response.json()
      // Hosted: a server that is restarting or briefly unavailable (5xx) is treated like no connection, not a refusal.
      : response.status >= 500 && hostedDevice() ? Promise.reject(new TypeError('unavailable'))
      : Promise.reject(new Error('refused')), error => {
      // The connection dropped meanwhile: continue offline inside the lease instead of locking.
      renewing = false;
      if (valid && !continueOffline()) lockWork();
      return Promise.reject(error);
    })
    .then(({ lease }: { lease: Grant }) => {
      renewing = false;
      if (!valid) return;
      valid = liveBudget(start, lease);
      lastGrant = lease;
      lastWall = Date.now();
      deadlineWall = Date.now() + (lease.expires - lease.serverNow) - 1000;
    }, error => {
      renewing = false;
      if (error?.message === 'unavailable') { if (valid && !continueOffline()) lockWork(); return; }
      if (!(error instanceof TypeError) && valid) lockWork();
    });
  return true;
}

// A page frozen or put in the back-forward cache locked itself on the way out (pagehide, freeze). On return,
// a hosted device inside its lease reloads: online the server checks the session again, offline the page opens
// from what this device last saw.
// Owner request (December 5, 2026, repeated): in the same browser the sign-in lasts the whole 7 days, whether the tab
// was minimised, frozen, discarded or closed. On the hosted server a locked page never waits for a sign-in on its own
// judgement: whenever it is locked and visible with a connection (on locking, on return to the tab, on focus, on
// reconnecting) it asks the server, and if the session cookie is still live it reopens. A signed-out, revoked or
// expired session answers 401 and the page stays locked. A sign-out in progress or pending holds this off, and a
// page reopens at most once every 15 seconds.
let isLocked = false;
let probing = false;
let held = false;
export const holdRecovery = () => { held = true; };
const signOutPending = () => { try { return Object.keys(localStorage).some(key => key.startsWith('spectov-h5-sign-out:')); } catch { return true; } };
function recoverIfLive() {
  if (!isLocked || held || probing || !hostedDevice() || !connected() || document.visibilityState !== 'visible' || signOutPending()) return;
  let last = 0;
  try { last = Number(sessionStorage.getItem('spectov-recovered') ?? 0); } catch { /* none */ }
  if (Date.now() - last < 15_000) return;
  probing = true;
  fetch('/api/session/grant', { cache: 'no-store' }).then(response => {
    if (!response.ok || held || signOutPending()) return;
    try { sessionStorage.setItem('spectov-recovered', String(Date.now())); } catch { /* reload anyway */ }
    location.reload();
  }, () => undefined).finally(() => { probing = false; });
}
if (typeof window !== 'undefined') {
  const reopen = () => { if (insideLease()) location.reload(); else recoverIfLive(); };
  window.addEventListener('pageshow', event => { if (event.persisted) reopen(); else recoverIfLive(); });
  document.addEventListener('resume', reopen);
  document.addEventListener('visibilitychange', recoverIfLive);
  window.addEventListener('focus', recoverIfLive);
  window.addEventListener('online', recoverIfLive);
}

export function beginLease(start: Sample, grant: Grant, locked: () => void) {
  onLock = locked;
  isLocked = false;
  valid = liveBudget(start, grant);
  lastGrant = grant;
  lastWall = Date.now();
  deadlineWall = Date.now() + (grant.expires - grant.serverNow) - 1000;
  online = grant.qualified === 'online';
  clearInterval(heartbeat);
  heartbeat = online ? setInterval(() => {
    fetch('/api/session/grant', { cache: 'no-store' })
      .then(response => { if (!response.ok) lockWork(); }, () => lockWork());
  }, heartbeatMs) : undefined;
  requireLease();
}

export function requireLease() {
  if (valid?.(sample()) || renewing && valid) return;
  if (renew()) return;
  lockWork();
  throw new Error(lockedMessage);
}
