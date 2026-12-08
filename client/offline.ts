import type { Grant } from './lease';

// Hosted (owner request, December 5, 2026): a signed-in device keeps working offline for up to 24 hours after it
// last reached the server, also across reloads and page changes. The last server answer of each screen is kept on
// this device; offline, the screen opens from it with the same lease, whose remaining time keeps counting down by
// this device's clock. A clock set back, a lease that ran out, sign-out or another account ends it.
const prefix = 'spectov-offline-v2:';
export const readBrowserContext = () => document.cookie.match(/(?:^|;\s*)__Host-spectov-context=([a-f0-9]{64})(?:;|$)/)?.[1];
export const browserContext = typeof document === 'undefined' ? undefined : readBrowserContext();
const lockedKey = 'spectov-offline-locked:' + browserContext;
const current = () => browserContext && browserContext === readBrowserContext() && !localStorage.getItem(lockedKey);
const keyFor = (path: string) => prefix + browserContext + ':' + path;
type Kept<T> = { at: number; body: T };
import { hostedDevice as hosted } from './hosted';

export function remember(path: string, body: unknown) {
  if (!hosted() || !current()) return;
  try { localStorage.setItem(keyFor(path), JSON.stringify({ at: Date.now(), body })); } catch { /* storage full */ }
}
export function recall<T>(path: string): Kept<T> | null {
  if (!hosted() || !current()) return null;
  try {
    const entry = JSON.parse(localStorage.getItem(keyFor(path)) ?? 'null');
    const age = Date.now() - entry?.at;
    return age >= 0 && age < 86400000 ? entry : null;
  } catch { return null; }
}
export function forgetAll() {
  try {
    if (!browserContext) return;
    localStorage.setItem(lockedKey, '1');
    for (const key of Object.keys(localStorage)) if (key.startsWith(prefix + browserContext + ':')) localStorage.removeItem(key);
  } catch { /* storage unavailable */ }
}

// The kept lease, moved on by the time that passed on this device since the server issued it.
export function offlineLease(lease: Grant | undefined, at: number): Grant | null {
  const now = Date.now();
  if (!lease || !Number.isSafeInteger(at) || now < at) return null;
  const serverNow = lease.serverNow + (now - at);
  return serverNow < lease.expires - 1000 ? { ...lease, serverNow } : null;
}

// A kept answer whose lease (its own, or the one given) is still live, with that lease moved on.
export function recallLive<T extends { lease?: Grant }>(path: string, lease?: Grant): (T & { lease: Grant; offlineSince: number }) | null {
  const kept = recall<T>(path);
  if (!kept) return null;
  const live = offlineLease(kept.body.lease ?? lease, kept.at);
  return live ? { ...kept.body, lease: live, offlineSince: kept.at } : null;
}

export const isNetworkError = (error: unknown) => error instanceof TypeError;
export const offlineNote = (at: number) =>
  `You are offline. Showing what this device last saw at ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}; your work saves here and syncs when you reconnect.`;
