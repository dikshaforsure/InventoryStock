import { browserContext, readBrowserContext, forgetAll } from './offline';
import { useEffect, useState } from 'react';
import { holdRecovery, lockWork } from './lease';
import { hostedDevice, toWelcome } from './hosted';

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
// - H5-02 Q6: a sign-out made offline cannot fetch its grant. It locks every tab of the account at once and
//   is held on the device with the sign-in time of its session (the identity the server's sameSession()
//   compares). Connected again, it is sent only while the browser still presents that same sign-in; a
//   later sign-in of the account unlocks instead and is never ended by it. Unlocking always needs that
//   fresh sign-in.
export const signedOutPath = '/?signed-out';
export const isSignedOutPage = () => new URLSearchParams(location.search).has('signed-out');
type SessionGrant = { issued: number; signature: string; session: string };
type SentSignOut = { scope: string; grant: SessionGrant; operationId: string };
type HeldSignOut = { scope: string; held: number };
type PendingSignOut = SentSignOut | HeldSignOut;
const isHeld = (pending: PendingSignOut): pending is HeldSignOut => 'held' in pending;
const pendingPrefix = 'spectov-h5-sign-out:';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('spectov-session') : undefined;

let expected: string | undefined;
// The sign-in time of this page's session, from the lease of its first authenticated reply.
let signedInAt: number | undefined;

// 'ending': a page of the scope has started to sign out; 'ended': the server confirmed it. Each names the
// sign-in it ends (issued). H5-02 R-1: a page leaves for a sign-out of its own sign-in or of a later one of
// the same account (which the browser now presents for it too), never for an earlier session's sign-out.
channel?.addEventListener('message', event => {
  const { kind, scope, issued } = event.data ?? {};
  if ((kind === 'ending' || kind === 'ended') && expected !== undefined && scope === expected &&
    (signedInAt === undefined || !Number.isSafeInteger(issued) || issued >= signedInAt)) leave();
});
const announce = (kind: 'ending' | 'ended', pending: PendingSignOut) =>
  channel?.postMessage({ kind, scope: pending.scope, issued: isHeld(pending) ? pending.held : pending.grant.issued });

function leave() {
  expected = undefined;
  lockWork();
  location.replace(signedOutPath);
}

// Name the adopted scope on every same-origin /api request. Requests made before a scope is known
// (the first load) carry none.
const send = window.fetch.bind(window);
// The caller's input is passed on unchanged; only the headers of init are extended.
const lockedContext = "Session changed";
const contextChanged = () => hostedDevice() && browserContext !== readBrowserContext();
function checkContext() {
  if (!contextChanged()) return;
  document.documentElement.hidden = true;
  holdRecovery();
  lockWork();
  if (browserContext) location.replace('/welcome');
  else location.reload(); // first authenticated response upgraded a legacy session
}
if (hostedDevice()) {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith('spectov-offline:') || (browserContext && key.startsWith('spectov-offline-v2:') &&
        !key.startsWith('spectov-offline-v2:' + browserContext + ':'))) localStorage.removeItem(key);
  }
  addEventListener('storage', checkContext);
  addEventListener('pageshow', checkContext);
  addEventListener('focus', checkContext);
  setInterval(checkContext, 1000);
  if (browserContext) localStorage.setItem('spectov-active-context', browserContext);
}
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return send(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (contextChanged()) { checkContext(); throw new Error(lockedContext); }
  if (expected !== undefined) headers.set('x-spectov-scope', expected);
  if (browserContext) headers.set('x-spectov-context', browserContext);
  const response = await send(input, { ...init, headers });
  if (contextChanged()) { checkContext(); throw new Error(lockedContext); }
  if (response.status === 401 && browserContext) forgetAll();
  if (response.status === 403) {
    const body = await response.clone().json().catch(() => undefined);
    if (body?.code === 'ACCOUNT_DISABLED') {
      holdRecovery();
      lockWork();
      location.replace('/account-disabled');
    }
  }
  return response;
};

// Returns false when the page must not continue: another scope than the one it adopted, or a sign-out of
// this scope that the server has not confirmed yet (it is sent again now).
export function adoptScope(scope: string, issued: number): boolean {
  if (expected !== undefined && expected !== scope) { lockWork(); return false; }
  expected = scope;
  signedInAt = issued;
  const pending = readPending(scope);
  if (!pending) return true;
  // Q6: the account signed in again after an offline sign-out. That fresh sign-in unlocks; the held
  // sign-out names the earlier sign-in only, so it is never sent under this one.
  if (isHeld(pending) && pending.held !== issued) { localStorage.removeItem(pendingPrefix + scope); return true; }
  lockWork(); void resume(pending); return false;
}

function readPending(scope: string): PendingSignOut | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(pendingPrefix + scope) ?? 'null');
    if (!value || value.scope !== scope) return undefined;
    if ('held' in value) return Number.isSafeInteger(value.held) ? { scope, held: value.held } : undefined;
    return value;
  } catch { return undefined; }
}

// A page that loads with a pending sign-out of its scope. If it is this page's own sign-in (a held one
// always is, see adoptScope), every page of the scope ends and it is sent. If the browser now presents a
// later sign-in of the same account, that session sends it: it ends the earlier session, and this page then
// reloads under the later one. H5-02 R-1: only a sign-out of this page's own sign-in ends the other pages,
// so a later session's tabs never end because an earlier session's sign-out is still pending.
async function resume(pending: PendingSignOut) {
  if (isHeld(pending) || pending.grant.issued === signedInAt) {
    announce('ending', pending);
    await settle(pending);
    return;
  }
  if (await attempt(pending) === 'settled') location.reload();
  else location.replace(signedOutPath);
}

// Q6: a held sign-out becomes sendable only while the browser presents the very sign-in it was made in.
// The grant is fetched for its scope (the server refuses another account) and must carry that sign-in time.
async function promote(held: HeldSignOut): Promise<SentSignOut | undefined> {
  const response = await send('/api/session/grant', { cache: 'no-store', headers: { 'x-spectov-scope': held.scope } })
    .catch(() => undefined);
  if (!response?.ok) return undefined;
  const grant: SessionGrant | undefined = (await response.json().catch(() => undefined))?.grant;
  if (!grant || grant.issued !== held.held) return undefined;
  const now = readPending(held.scope);
  if (!now || !isHeld(now)) return now;
  if (now.held !== held.held) return undefined;
  const sent = { scope: held.scope, grant, operationId: grant.signature + '.' + crypto.randomUUID() };
  localStorage.setItem(pendingPrefix + held.scope, JSON.stringify(sent));
  return sent;
}

async function settle(pending: PendingSignOut): Promise<boolean> {
  const sent = isHeld(pending) ? await promote(pending) : pending;
  if (sent) return deliver(sent);
  if (!isSignedOutPage()) location.replace(signedOutPath);
  return false;
}

// One attempt. Only a reply of the server settles it: 200 is its receipt (signed out now, earlier, or
// already ended), 410 says the command can no longer be sent. Any other reply, 401 included (it can come
// from another account's or another session's check), keeps it for the next attempt.
async function attempt(pending: SentSignOut): Promise<'settled' | 'expired' | 'unconfirmed'> {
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

async function deliver(pending: SentSignOut): Promise<boolean> {
  const result = await attempt(pending);
  if (result === 'settled') announce('ended', pending);
  if (!isSignedOutPage()) location.replace(signedOutPath);
  return result === 'settled';
}

export async function signOut() {
  const scope = expected;
  if (scope === undefined) return;
  // Hosted: a locked page must not reopen itself while this sign-out is under way.
  holdRecovery();
  // What this device kept for opening screens offline goes with the session; drafts stay, locked (D-05).
  forgetAll();
  let pending = readPending(scope);
  if (!pending) {
    const response = await fetch('/api/session/grant', { cache: 'no-store' }).catch(error => {
      // Q6: offline (the request could not be made). Held on the device without a grant.
      if (!(error instanceof TypeError) || signedInAt === undefined) throw error;
      return undefined;
    });
    if (response?.status === 401) { channel?.postMessage({ kind: 'ending', scope, issued: signedInAt }); leave(); return; }
    if (response && !response.ok) throw new Error('Sign-out is unavailable');
    if (response) {
      const { grant } = await response.json();
      pending = { scope, grant, operationId: grant.signature + '.' + crypto.randomUUID() };
    } else pending = { scope, held: signedInAt! };
    localStorage.setItem(pendingPrefix + scope, JSON.stringify(pending));
  }
  // Every page of the scope locks and ends now, before the server is reached (review B-1).
  lockWork();
  announce('ending', pending);
  await settle(pending);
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
const waitingSignOuts = () => Object.keys(localStorage).filter(key => key.startsWith(pendingPrefix))
  .map(key => readPending(key.slice(pendingPrefix.length))).filter(Boolean) as PendingSignOut[];

// The sign-in link under a locked page. Hosted and online: the page goes to the welcome page by itself, but
// not while a sign-out is still on its way: the session is live until the server confirms it, and the sign-out
// moves the page on by itself.
export function SignInAgain() {
  const hosted = hostedDevice();
  useEffect(() => {
    if (!hosted) return;
    const go = () => { if (!waitingSignOuts().length) void toWelcome(); };
    go();
    addEventListener('online', go);
    addEventListener('storage', go);
    return () => { removeEventListener('online', go); removeEventListener('storage', go); };
  }, [hosted]);
  return <p><a href={hosted ? '/welcome' : '/login'}>Sign in</a></p>;
}

export function SignedOut() {
  const [held, setHeld] = useState(() => waitingSignOuts().some(isHeld));
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [settled, setSettled] = useState(false);
  const hosted = hostedDevice();
  useEffect(() => {
    let running = false;
    const run = () => {
      if (running) return;
      running = true;
      void Promise.all(waitingSignOuts().map(settle)).finally(() => {
        running = false;
        const left = waitingSignOuts();
        setHeld(left.some(isHeld));
        setUnconfirmed(left.some(pending => !isHeld(pending)));
        setSettled(true);
      });
    };
    run();
    // Q6: a held sign-out is sent as soon as the device is connected again.
    window.addEventListener('online', run);
    return () => window.removeEventListener('online', run);
  }, []);
  // Hosted (owner request, December 6, 2026): "Signing you out", then on to the welcome page once the server has
  // confirmed. A sign-out that could not reach the server keeps this page and says so.
  const done = settled && !held && !unconfirmed;
  useEffect(() => {
    if (!hosted || !done) return;
    const timer = window.setTimeout(() => location.replace('/welcome'), 1600);
    return () => clearTimeout(timer);
  }, [hosted, done]);
  if (hosted) return <main className="farewell" aria-labelledby="signed-out">
    <div className="farewell-card">
      <div className={'farewell-mark' + (done ? ' done' : '')} aria-hidden="true"><span /></div>
      <h1 id="signed-out">{done ? 'You are signed out' : held || unconfirmed ? 'Signed out on this device' : 'Signing you out…'}</h1>
      <p role="status">{done ? 'Taking you to the sign-in page…'
        : held ? 'You are offline, so the server will be told when this device connects again. Your saved work stays locked here.'
        : unconfirmed ? 'The server has not confirmed yet. Keep this page open while connected and it will try again.'
        : 'Ending your session and locking the work saved on this device.'}</p>
      <p className="farewell-note">Work saved on this device stays here, locked, until the same account signs in again.</p>
      <a className="farewell-link" href="/welcome">Go to sign in</a>
    </div>
  </main>;
  return <main aria-labelledby="signed-out">
    <h1 id="signed-out">You are signed out</h1>
    <p>Work saved on this device stays here, locked. It opens again only after the same account signs in and passes the current checks.</p>
    {held && <p role="status">Locked on this device. The server has not been told yet. It is told when this device is
      connected again, unless the account signs in again first.</p>}
    {/* H5-02 R-4: a sign-out of another account on this device waits for that account. */}
    {unconfirmed && <p role="status">The server has not confirmed the sign-out yet. Open this page while connected to send
      it again. A sign-out made by another account on this device is sent when that account signs in here again.</p>}
    <p><a href="/login">Sign in again</a></p>
  </main>;
}
