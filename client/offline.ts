import type { Grant } from './lease';

// Hosted (owner request, December 5, 2026): a signed-in device keeps working offline for up to 24 hours after it
// last reached the server, also across reloads and page changes. The last server answer of each screen is kept on
// this device; offline, the screen opens from it with the same lease, whose remaining time keeps counting down by
// this device's clock. A clock set back, a lease that ran out, sign-out or another account ends it.
const prefix = 'spectov-offline:';
type Kept<T> = { at: number; body: T };
const hosted = () => { try { return localStorage.getItem('spectov-hosted') === '1'; } catch { return false; } };

export function remember(path: string, body: unknown) {
  if (!hosted()) return;
  try { localStorage.setItem(prefix + path, JSON.stringify({ at: Date.now(), body })); } catch { /* storage full */ }
}
export function recall<T>(path: string): Kept<T> | null {
  if (!hosted()) return null;
  try { return JSON.parse(localStorage.getItem(prefix + path) ?? 'null'); } catch { return null; }
}
export function forgetAll() {
  try { for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key); } catch { /* ignore */ }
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
