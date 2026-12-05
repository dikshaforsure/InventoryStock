import { useEffect, useState } from 'react';
import { lockWork } from './lease';

// H5-01: the account scope of this page, sign-out and the end of a session in other tabs.
// - A page adopts the scope of its first authenticated reply and names it on every later /api request
//   (x-spectov-scope). The server refuses any other identity, so a page left from a previous account or
//   tenant reaches nothing under the new one (I-H5-3, decision 5).
// - Sign-out (decision 4, D-05 a) locks this page at once, keeps local work on the device, and is kept
//   on the device until the server confirms it, so a lost reply is sent again with the same command ID.
// - Every page of the same scope ends as soon as one starts to sign out, before the server is reached,
//   so a sign-out that cannot be delivered still locks every tab (review B-1 of 5b2f4e4). The page is
//   replaced, so its memory and its history entry are gone (Back shows nothing of it).
// - Only the server's confirmation settles a pending sign-out (review S-2). The grant names the session
//   it belongs to, so after a new sign-in the pending sign-out ends that earlier session, never the new
//   one (review S-1).
export const signedOutPath = '/?signed-out';
export const isSignedOutPage = () => new URLSearchParams(location.search).has('signed-out');
type SessionGrant = { issued: number; signature: string; session: string };
type PendingSignOut = { scope: string; grant: SessionGrant; operationId: string };
const pendingPrefix = 'spectov-h5-sign-out:';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('spectov-session') : undefined;

let expected: string | undefined;

// 'ending': a page of the scope has started to sign out; 'ended': the server confirmed it.
channel?.addEventListener('message', event => {
  const kind = event.data?.kind;
  if ((kind === 'ending' || kind === 'ended') && expected !== undefined && event.data.scope === expected) leave();
});

function leave() {
  expected = undefined;
  lockWork();
  location.replace(signedOutPath);
}

// Name the adopted scope on every same-origin /api request. Requests made before a scope is known
// (the first load) carry none.
const send = window.fetch.bind(window);
// The caller's input is passed on unchanged; only the headers of init are extended.
window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (expected === undefined) return send(input, init);
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return send(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set('x-spectov-scope', expected);
  return send(input, { ...init, headers });
};

// Returns false when the page must not continue: another scope than the one it adopted, or a sign-out of
// this scope that the server has not confirmed yet (it is sent again now).
export function adoptScope(scope: string): boolean {
  if (expected !== undefined && expected !== scope) { lockWork(); return false; }
  expected = scope;
  const pending = readPending(scope);
  if (pending) { lockWork(); void resume(pending); return false; }
  return true;
}

function readPending(scope: string): PendingSignOut | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(pendingPrefix + scope) ?? 'null');
    return value && value.scope === scope ? value : undefined;
  } catch { return undefined; }
}

// A page that loads with a pending sign-out of its scope. If the browser now presents a later session
// of the same account, that session sends it: it ends the earlier session, and this page then reloads
// under the later one. Otherwise it is this session's own sign-out and the page ends.
async function resume(pending: PendingSignOut) {
  const current = await fetch('/api/session/grant', { cache: 'no-store' })
    .then(async response => response.ok ? (await response.json()).grant?.session as string : undefined, () => undefined);
  if (current === undefined || current === pending.grant.session) {
    channel?.postMessage({ kind: 'ending', scope: pending.scope });
    await deliver(pending);
    return;
  }
  if (await attempt(pending) === 'settled') location.reload();
  else location.replace(signedOutPath);
}

// One attempt. Only a reply of the server settles it: 200 is its receipt (signed out now, earlier, or
// already ended), 410 says the command can no longer be sent. Any other reply, 401 included (it can come
// from another account's or another session's check), keeps it for the next attempt.
async function attempt(pending: PendingSignOut): Promise<'settled' | 'expired' | 'unconfirmed'> {
  let response: Response;
  try {
    response = await send('/api/session/sign-out', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-spectov-scope': pending.scope },
      body: JSON.stringify({ grant: pending.grant, operationId: pending.operationId }),
    });
  } catch { return 'unconfirmed'; }
  if (response.status === 200) { localStorage.removeItem(pendingPrefix + pending.scope); return 'settled'; }
  if (response.status === 410) { localStorage.removeItem(pendingPrefix + pending.scope); return 'expired'; }
  return 'unconfirmed';
}

async function deliver(pending: PendingSignOut): Promise<boolean> {
  const result = await attempt(pending);
  if (result === 'settled') channel?.postMessage({ kind: 'ended', scope: pending.scope });
  if (!isSignedOutPage()) location.replace(signedOutPath);
  return result === 'settled';
}

export async function signOut() {
  const scope = expected;
  if (scope === undefined) return;
  let pending = readPending(scope);
  if (!pending) {
    const response = await fetch('/api/session/grant', { cache: 'no-store' });
    if (response.status === 401) { channel?.postMessage({ kind: 'ending', scope }); leave(); return; }
    if (!response.ok) throw new Error('Sign-out is unavailable');
    const { grant } = await response.json();
    pending = { scope, grant, operationId: grant.signature + '.' + crypto.randomUUID() };
    localStorage.setItem(pendingPrefix + scope, JSON.stringify(pending));
  }
  // Every page of the scope locks and ends now, before the server is reached (review B-1).
  lockWork();
  channel?.postMessage({ kind: 'ending', scope });
  await deliver(pending);
}

export function SignOutButton() {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  return <nav aria-label="Session">
    <button type="button" disabled={state === 'busy'} onClick={() => {
      setState('busy');
      signOut().then(() => setState('idle'), () => setState('failed'));
    }}>Sign out</button>
    {state === 'failed' && <span role="alert"> Sign-out could not start. Check the connection and try again.</span>}
  </nav>;
}

// The page shown after sign-out. It reads no account data. A sign-out not yet confirmed by the server is
// sent again from here; only the server's reply settles it.
export function SignedOut() {
  const [unconfirmed, setUnconfirmed] = useState(false);
  useEffect(() => {
    const waiting = Object.keys(localStorage).filter(key => key.startsWith(pendingPrefix))
      .map(key => readPending(key.slice(pendingPrefix.length))).filter(Boolean) as PendingSignOut[];
    void Promise.all(waiting.map(deliver)).then(results => setUnconfirmed(results.some(done => !done)));
  }, []);
  return <main aria-labelledby="signed-out">
    <h1 id="signed-out">You are signed out</h1>
    <p>Work saved on this device stays here, locked. It opens again only after the same account signs in and passes the current checks.</p>
    {unconfirmed && <p role="status">The server has not confirmed the sign-out yet. Open this page while connected to send it again.</p>}
    <p><a href="/login">Sign in again</a></p>
  </main>;
}
