import { reportCsv, type FinalReport } from './report-csv';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { beginLease, lockWork, lockedMessage, onlineOnly, onlineOnlyNotice, requireLease, sample, type Grant } from './lease';
import { contextKey, decodeContext, defaults, encodeContext, type Filter, type SheetContext, type Sort } from './navigation';
import { adoptScope, signOut, SignInAgain, SignOutButton } from './session';
import { hostedDevice, Profile, Shell, useMe, type Role as AccountRole } from './shell';
import { isNetworkError, offlineNote, recall, recallLive, remember } from './offline';
import { ArrivalNote, autoResume, finishWorkspace, SyncedDrafts, useWorkspace, type WorkspaceEntry } from './workspace';

// H4 My Counts and Setup. Setup commands need connectivity. A command whose reply was lost stays
// recorded on this device under its original ID until its outcome is known, and no other setup
// command starts meanwhile, so a retry can never create a second effect.
type Summary = { countId: string; name: string; status: string; revision: number; roles: string[]; lines: number; counted: number; mine: number };
type Home = { scope: string; coordinator: boolean; counts: Summary[] };
type CatalogEntry = { id: string; name: string; shelf: string | null; packSize: number; onHand: number };
type Line = { itemId: string; item: string; shelf: string; expected: number; packSize: number; official: number | null;
  variance: number | null; reason: string | null; conflict: { id: string; version: number } | null; mine: boolean; assignees?: string[] };
type Blocker = { itemId: string | null; item: string | null; kind: 'empty' | 'missing' | 'unexplained' | 'conflict' };
type Action = 'submit' | 'return' | 'approve';
type Detail = { countId: string; name: string; status: string; revision: number; returnReason: string | null; lines: Line[];
  blockers: Blocker[]; actions: Action[]; signInRequired: boolean };
type Pending = { label: string; url: string; body: { operationId: string } & Record<string, unknown>; countId: string };
type Route = { view: 'home' } | { view: 'setup' } | { view: 'assign'; countId: string } | { view: 'sheet'; countId: string }
  | { view: 'report'; countId: string } | { view: 'reports' } | { view: 'profile' };

export const isCountsRoute = (hash: string) => /^#\/(counts|setup|reports|profile)(\/|$)/.test(hash);
// Production pilot: what each screen is called when another device resumes it.
const screenLabel: Record<Route['view'], string> = { home: 'Viewing My Counts', setup: 'Setting up a count',
  assign: 'Assigning lines and delegations', sheet: 'Working on a count sheet', report: 'Reading a final report',
  reports: 'Viewing reports', profile: 'Viewing your profile' };
// A resumed count-sheet entry also carries the sheet's view (filter, sort, line), kept in the sheet's own storage.
function takeSheetView(scope: string, entry: WorkspaceEntry) {
  if (!entry.key.startsWith('sheet:')) return;
  const countId = entry.key.slice('sheet:'.length);
  const { filter, sort, anchor } = entry.state as Partial<SheetContext>;
  localStorage.setItem(contextKey(scope, countId), encodeContext({ ...defaults(countId),
    ...(filter ? { filter } : {}), ...(sort ? { sort } : {}), anchor: typeof anchor === 'string' ? anchor : null }));
}

function route(hash: string): Route {
  const assign = /^#\/setup\/(.+)$/.exec(hash);
  if (assign) return { view: 'assign', countId: decodeURIComponent(assign[1]) };
  const report = /^#\/counts\/(.+)\/report$/.exec(hash);
  if (report) return { view: 'report', countId: decodeURIComponent(report[1]) };
  const sheet = /^#\/counts\/(.+)$/.exec(hash);
  if (sheet) return { view: 'sheet', countId: decodeURIComponent(sheet[1]) };
  if (hash.startsWith('#/reports')) return { view: 'reports' };
  if (hash.startsWith('#/profile')) return { view: 'profile' };
  return hash.startsWith('#/setup') ? { view: 'setup' } : { view: 'home' };
}
const statusName: Record<string, string> = { open: 'Open', submitted: 'Submitted', returned: 'Returned', approved: 'Approved' };
const pendingKey = (scope: string) => 'spectov-h4-pending:' + scope;
const readPending = (scope: string): Pending | undefined => {
  const value = localStorage.getItem(pendingKey(scope));
  return value ? JSON.parse(value) : undefined;
};
// Transition refusals settled with a receipt (lifecycle.ts decides them).
const refusals: Record<string, string> = {
  'stale-revision': 'the count changed after you viewed it. Review it again.',
  'illegal-transition': 'the count is no longer in a state that allows this.',
  blocked: 'the count is not ready to submit.',
  'reason-required': 'a return needs a reason.',
  'count-approved': 'the count is approved, so its delegations no longer change.',
};
const unknownMessage = (label: string) => `${label}: the outcome is unknown. Check its outcome before retrying.`;

// Hosted: the screens' reads (not grants or commands) are kept on this device, so they open offline too.
const keptRead = (url: string) => /^\/api\/counts(\/[^/?]+(\/report)?)?$/.test(url) && !url.endsWith('/grant');
async function readJson(url: string) {
  const response = await fetch(url, { cache: 'no-store' }).catch(error => {
    const kept = keptRead(url) && isNetworkError(error) ? recall<unknown>(url) : null;
    if (!kept) throw error;
    return null;
  });
  requireLease();
  if (!response) return recall<unknown>(url)!.body;
  if (response.status === 401) { lockWork(); throw new Error(lockedMessage); }
  if (!response.ok) throw Object.assign(new Error('Unavailable'), { status: response.status });
  const body = await response.json();
  if (keptRead(url)) remember(url, body);
  return body;
}

// I2: only the newest load of an effect may update the screen. A reply that arrives after the effect was
// replaced (a newer reload, another count) is dropped, so older data never overwrites newer data.
function loadLatest<T>(url: string, apply: (value: T) => void, fail: (cause: unknown) => void) {
  let live = true;
  readJson(url).then(value => { if (live) apply(value); }, cause => { if (live) fail(cause); });
  return () => { live = false; };
}

export function CountsApp() {
  const [hash, setHash] = useState(location.hash);
  const [home, setHome] = useState<Home>();
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  // Every settled command reloads the open screen, even when its message reads the same as the last one.
  const [settled, setSettled] = useState(0);
  const [pending, setPending] = useState<Pending>();
  const [busy, setBusy] = useState(false);
  const me = useMe();
  // When this page opened from what the device last saw (offline); cleared once the server answers again.
  const [offline, setOffline] = useState<number>();
  useEffect(() => {
    if (offline === undefined) return;
    const back = () => { if (navigator.onLine) location.reload(); };
    addEventListener('online', back);
    return () => removeEventListener('online', back);
  }, [offline]);

  useEffect(() => {
    const start = sample();
    let live = true;
    const locked = () => { if (live) { setHome(undefined); setError(lockedMessage); } };
    const changed = () => setHash(location.hash);
    // H5-01: leaving the page (including into the back-forward cache) locks it, as the editor does.
    const end = () => { live = false; lockWork(); setHome(undefined); setError(lockedMessage); };
    window.addEventListener('pagehide', end);
    document.addEventListener('freeze', end);
    window.addEventListener('hashchange', changed);
    // Hosted shell: a header link starts a fresh page, so the last command's status line goes.
    const navigated = () => setMessage('');
    window.addEventListener('inventory-nav', navigated);
    const timer = window.setInterval(() => { try { requireLease(); } catch { /* locked */ } }, 500);
    fetch('/api/counts', { cache: 'no-store' }).then(async response => {
      if (!live) return;
      if (response.status === 401) { setError(lockedMessage); return; }
      if (!response.ok) { setError('My Counts is unavailable.'); return; }
      const body: Home & { lease: Grant } = await response.json();
      remember('/api/counts', body);
      const { lease, ...next } = body;
      beginLease(start, lease, locked);
      if (!adoptScope(next.scope, lease.issued)) return;
      setHome(next);
      setPending(readPending(next.scope));
    }).catch(() => {
      if (!live) return;
      // Hosted: offline, open from what this device last saw while its 24-hour lease lasts.
      const kept = recallLive<Home & { lease: Grant }>('/api/counts');
      if (!kept) { setError('My Counts needs a connection.'); return; }
      const { lease, offlineSince, ...next } = kept;
      try { beginLease(sample(), lease, locked); } catch { return; }
      if (!adoptScope(next.scope, lease.issued)) return;
      setOffline(offlineSince);
      setHome(next);
      setPending(readPending(next.scope));
    });
    return () => {
      live = false; clearInterval(timer); window.removeEventListener('hashchange', changed); window.removeEventListener('inventory-nav', navigated);
      window.removeEventListener('pagehide', end); document.removeEventListener('freeze', end);
    };
  }, []);

  // Production pilot: open on another device where this user left off, and track the screen itself.
  useEffect(() => {
    if (!home) return;
    // Hosted (owner request, December 5, 2026): sign-in always opens the role's dashboard; work from another
    // device is still there under its own screen, it just does not take over the first page after signing in.
    const params = new URLSearchParams(location.search);
    if (params.has('signed-in')) {
      params.delete('signed-in');
      history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
      return;
    }
    void autoResume(home.scope, route(location.hash).view === 'home', entry => takeSheetView(home.scope, entry));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home?.scope]);
  useWorkspace({ scope: home?.scope ?? '', lock: false, key: 'screen', label: screenLabel[route(hash).view], route: '/' + (hash || '#/counts'),
    state: { hash }, restore: () => undefined, empty: value => route(String(value.hash)).view === 'home' });

  // Production pilot: the Dashboard and Reports stay current: they reload on arrival and every 15 seconds while shown.
  const overview = home?.coordinator === true && ['home', 'reports'].includes(route(hash).view);
  useEffect(() => {
    if (!overview) return;
    void refresh().catch(() => undefined);
    const timer = window.setInterval(() => { if (navigator.onLine) void refresh().catch(() => undefined); }, 15000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview, hash]);

  async function refresh() {
    const { lease: _lease, ...next } = await readJson('/api/counts');
    if (home && next.scope !== home.scope) { lockWork(); return; }
    setHome(next);
  }
  // Hosted: when the shell announces a new task, the dashboard and the open screen show it at once.
  useEffect(() => {
    if (!home) return;
    const arrived = () => { void refresh().catch(() => undefined); setSettled(value => value + 1); };
    window.addEventListener('inventory-tasks', arrived);
    return () => window.removeEventListener('inventory-tasks', arrived);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home]);

  // Apply a command reply. Only a reply that proves the outcome clears the stored command.
  async function settle(command: Pending, status: number, outcome: any): Promise<boolean> {
    requireLease();
    const done = () => { localStorage.removeItem(pendingKey(home!.scope)); setPending(undefined); };
    if (status === 200) { done(); setSettled(value => value + 1); setMessage(`${command.label}: done.`); await refresh().catch(() => undefined); return true; }
    if (status === 401) { lockWork(); return false; }
    if (status === 403) { setMessage(`${command.label}: not authorized now. Its earlier outcome, if any, is unknown.`); return false; }
    if (status === 404 && outcome?.disposition === 'unknown') {
      setMessage(`No receipt was found. ${unknownMessage(command.label)}`); return false;
    }
    if (status === 410) { done(); setMessage(`${command.label}: the command expired and was not carried out.`); return false; }
    if (status === 409 && outcome?.disposition === 'payload-mismatch') {
      done(); setMessage(`${command.label}: refused because this command ID was already used for different details.`); return false;
    }
    if (status === 409 && outcome?.disposition === 'closed') {
      done(); setMessage(`${command.label}: refused because the count is no longer open.`); return false;
    }
    if (status === 409 && refusals[outcome?.disposition]) {
      done(); setMessage(`${command.label}: refused because ${refusals[outcome.disposition]} Nothing was changed.`); return false;
    }
    if (status === 409 || status === 400 || status === 404 || status === 422) {
      done(); setMessage(`${command.label}: refused. Nothing was changed.`); return false;
    }
    setMessage(unknownMessage(command.label));
    return false;
  }

  async function dispatch(command: Pending) {
    requireLease();
    let response: Response;
    try {
      response = await fetch(command.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command.body) });
    } catch { requireLease(); setMessage(unknownMessage(command.label)); return false; }
    return settle(command, response.status, await response.json().catch(() => undefined));
  }

  async function perform(work: () => Promise<void>) {
    if (busy || !home) return;
    setBusy(true);
    try { await navigator.locks.request('spectov-setup-' + home.scope, work); }
    catch (cause) { setMessage((cause as Error).message === lockedMessage ? lockedMessage : 'The action could not be completed.'); }
    finally { setBusy(false); }
  }

  // Start a new command only when no earlier command on this device is still unknown.
  function start(label: string, countId: string, url: string, details: Record<string, unknown>, after?: () => void) {
    void perform(async () => {
      const waiting = readPending(home!.scope);
      if (waiting) { setPending(waiting); setMessage(unknownMessage(waiting.label)); return; }
      const { grant } = await readJson(`/api/counts/${encodeURIComponent(countId)}/grant`);
      const command: Pending = { label, url, countId, body: { ...details, grant, operationId: grant.signature + '.' + crypto.randomUUID() } };
      requireLease();
      localStorage.setItem(pendingKey(home!.scope), JSON.stringify(command));
      setPending(command);
      if (await dispatch(command)) after?.();
    });
  }
  const retry = () => void perform(async () => {
    const waiting = readPending(home!.scope);
    if (waiting) await dispatch(waiting); else setPending(undefined);
  });
  const check = () => void perform(async () => {
    const waiting = readPending(home!.scope);
    if (!waiting) { setPending(undefined); return; }
    const response = await fetch('/api/count-commands/' + encodeURIComponent(waiting.body.operationId), { cache: 'no-store' });
    const outcome = await response.json().catch(() => undefined);
    const succeeded = response.ok && ['created', 'assigned', 'unassigned', 'submitted', 'returned', 'approved', 'delegated', 'withdrawn'].includes(outcome?.disposition);
    await settle(waiting, response.ok ? (succeeded ? 200 : 409) : response.status, outcome);
  });

  // Production pilot: a way back to sign-in from the lock. The shell worker serves '/' from its cache,
  // so only /login reaches the identity provider. It sits outside the alert, whose text is unchanged.
  if (error) return <><main role="alert">{error}{onlineOnly() && <p aria-label="Device mode">{onlineOnlyNotice}</p>}</main>
    {error === lockedMessage && <SignInAgain />}</>;
  if (!home) return <main role="status">Loading My Counts…</main>;
  const current = route(hash);
  const section = current.view === 'setup' || current.view === 'assign' && hostedDevice() ? 'setup' : current.view === 'reports' || current.view === 'report' ? 'reports'
    : current.view === 'profile' ? 'profile' : 'dashboard';
  // Hosted: the account role chooses the home and the navigation. Elsewhere (no /api/me) the H-phase layout stays.
  const role: AccountRole | undefined = me ? (home.coordinator ? 'coordinator' : me.role)
    : me === undefined && hostedDevice() ? (home.coordinator ? 'coordinator' : 'counter') : undefined;
  const links: [string, string, string][] = home.coordinator ? sections : [['dashboard', '#/counts', 'My Counts']];
  const frame = (body: ReactNode) => role
    ? <div className="protected-editor"><Shell me={me} role={role} active={section}>{body}</Shell></div>
    : <div className="protected-editor shell">
    <header className="topbar"><a className="brand" href="#/counts">InventoryStocks<small>Stock counts</small></a>
      <span className="who">{home.coordinator ? 'Coordinator' : 'Team member'}</span></header>
    <div className="layout"><aside className="sidebar"><nav aria-label="Counts">{links.map(([id, href, label], index) => <span key={id}>
      {home.coordinator && groupTitle[index] && <span className="group">{groupTitle[index]}</span>}
      <a href={href} className={id === section ? 'active' : undefined} aria-current={id === section ? 'page' : undefined}>{label}</a></span>)}</nav></aside>
    <div className="content"><main>{body}</main><footer>InventoryStocks · Your work saves on this device and follows you to your other devices automatically.</footer>
  </div></div></div>;
  const homeView = role === 'counter' ? <CounterHome home={home} /> : role === 'reviewer' ? <ReviewerHome home={home} />
    : role === 'resolver' ? <ResolverHome home={home} /> : home.coordinator ? <Dashboard home={home} /> : <MyCounts home={home} />;
  return frame(<>
    {offline !== undefined && <p role="note" aria-label="Offline">{offlineNote(offline)}</p>}
    <ArrivalNote />
    <p role="status" aria-label="Setup status">{message}</p>
    {pending && <section aria-label="Unconfirmed command">
      <p>{pending.label} has not been confirmed.</p>
      <button disabled={busy} onClick={check}>Check outcome</button> <button disabled={busy} onClick={retry}>Retry with the same command</button>
    </section>}
    {current.view === 'home' && homeView}
    {current.view === 'profile' && <Profile me={me} signOut={<button type="button" onClick={() => void signOut().catch(() => undefined)}>Sign out of this browser</button>} />}
    {current.view === 'reports' && <Reports home={home} />}
    {current.view === 'setup' && home.coordinator && hostedDevice() && <CountsList counts={home.counts} />}
    {current.view === 'setup' && (home.coordinator ? <Setup scope={home.scope} busy={busy || Boolean(pending)} create={(name, items) => {
      const countId = crypto.randomUUID();
      start('Create count', countId, '/api/counts', { countId, name, items }, () => { location.hash = '#/setup/' + countId; });
    }} /> : <p role="alert">Only a Coordinator can set up counts.</p>)}
    {current.view === 'report' && <Report key={current.countId} countId={current.countId} />}
    {/* One instance per count, so no state or pending load carries from one count to another. */}
    {current.view === 'sheet' && <Sheet key={current.countId} countId={current.countId} scope={home.scope} busy={busy || Boolean(pending)} reloadKey={message + settled}
      act={(label, kind, details) => start(label, current.countId, `/api/counts/${encodeURIComponent(current.countId)}/${kind}`, details)} />}
    {current.view === 'assign' && <Assign key={current.countId} countId={current.countId} scope={home.scope} busy={busy || Boolean(pending)} reloadKey={message + settled}
      people={home.coordinator} assign={(pairs) => start('Assign counters', current.countId, `/api/counts/${encodeURIComponent(current.countId)}/assignments`, { assignments: pairs })}
      unassign={home.coordinator && hostedDevice() ? (itemId, userId) => start(`Remove ${userId}`, current.countId,
        `/api/counts/${encodeURIComponent(current.countId)}/assignments`, { assignments: [{ itemId, userId }], remove: true }) : undefined} />}
    {current.view === 'assign' && home.coordinator && <Delegations key={'delegations:' + current.countId} countId={current.countId} scope={home.scope}
      busy={busy || Boolean(pending)} people reloadKey={message + settled} change={(role, userId, enabled) => start(
        `${enabled ? 'Delegate' : 'Withdraw'} ${roleName[role].toLowerCase()} ${userId}`, current.countId,
        `/api/counts/${encodeURIComponent(current.countId)}/delegations`, { role, userId, enabled })} />}
    <SignOutButton />
  </>);
}

// Production pilot: the Coordinator's sections, shared with the server-rendered pages.
const sections: [string, string, string][] = [['dashboard', '#/counts', 'Dashboard'], ['setup', '#/setup', 'Set up a count'],
  ['reports', '#/reports', 'Reports'], ['people', '/admin/invites', 'People'], ['catalog', '/admin/catalog', 'Catalog']];
const groupTitle: Record<number, string> = { 0: 'Work', 3: 'Manage' };
// Hosted: a compact, accessible "Know more" help popover on every role's Overview.
const Guide = ({ title, steps }: { title: string; steps: ReactNode[] }) => hostedDevice()
  ? <details className="guide-help">
      <summary aria-label="Know more">
        <span className="guide-info-icon" aria-hidden="true">i</span><span>Know more</span>
      </summary>
      <div className="guide-popover" role="region" aria-label={title}>
        <h2>{title}</h2>
        <p className="guide-intro">The stocktake journey, from setup to the final report:</p>
        <ol className="steps">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        <div className="guide-note">
          <b>Important to know</b>
          <p><b>Drafts vs. records:</b> Typing is saved as a draft. Only <b>Record Count</b> creates an official count observation.</p>
          <p><b>Save and resume:</b> Work is saved on this device and syncs to your account when connected. Sign in with the same Google account on another device to continue.</p>
          <p><b>Working offline:</b> Counting can continue for up to 24 hours under a valid offline lease; queued Record Count actions send when you reconnect. Catalog/setup, assignments, conflict decisions, and review/approval need an internet connection. After the lease expires or access changes, sign in again before protected work resumes.</p>
        </div>
      </div>
    </details>
  : null;
const percent = (part: number, whole: number) => whole ? Math.round(100 * part / whole) : 0;
const Progress = ({ done, total }: { done: number; total: number }) => <span className="progress">
  <span className="bar"><span style={{ width: percent(done, total) + '%' }} /></span>{done} of {total} counted</span>;
const Badge = ({ status }: { status: string }) => <span className={'badge ' + status}>{statusName[status] ?? status}</span>;

// The Coordinator's home: what is happening across every count, what needs attention, and each count's actions.
function Dashboard({ home }: { home: Home }) {
  const by = (status: string) => home.counts.filter(count => count.status === status);
  const lines = home.counts.reduce((sum, count) => sum + count.lines, 0);
  const counted = home.counts.reduce((sum, count) => sum + count.counted, 0);
  const attention = [
    ...by('submitted').map(count => ({ count, text: 'is waiting for a Reviewer to approve it.' })),
    ...by('returned').map(count => ({ count, text: 'was returned and needs corrections.' })),
    ...by('open').filter(count => count.lines && count.counted < count.lines)
      .map(count => ({ count, text: `has ${count.lines - count.counted} line${count.lines - count.counted === 1 ? '' : 's'} left to count.` })),
  ];
  const tile = (label: string, value: number | string, tone: string) => <div className={'tile ' + tone}><span>{label}</span><b>{value}</b></div>;
  return <section aria-labelledby="my-counts" className="page"><h1 id="my-counts">{hostedDevice() ? 'Overview' : 'Dashboard'}</h1>
    {hostedDevice() && <p className="lead">Everything happening across your stock counts, and what needs you next. <a href="/?conflicts">Review delegated conflicts</a></p>}
    <Guide title="How a stock count works" steps={[
      <><b>Build the Catalog</b> under <a href="/admin/catalog">Catalog</a>: add each item's name, shelf, pack size and expected quantity.</>,
      <><b>Invite your team</b> under <a href="/admin/invites">People</a>. Give teammates the Counter, Reviewer or Conflict resolver role.</>,
      <><b>Create a count</b> under <a href="#/setup">Counts</a> and select the catalog items. Their names, shelves, pack sizes and expected quantities become that count's fixed baseline.</>,
      <><b>Assign the work</b>: give each line to a Counter, then choose the Reviewer and Conflict resolver for that count.</>,
      <><b>Record the shelf quantities</b>: Counters use the pack-size calculator, add a reason when the actual quantity differs, and press <b>Record Count</b>.</>,
      <><b>Settle disagreements</b>: if two observations differ, the delegated Conflict resolver compares them and chooses one. Both original observations remain in the history.</>,
      <><b>Submit and review</b>: once every line is recorded and conflicts are settled, a Counter submits. The Reviewer approves it or returns it with a reason for correction.</>,
      <><b>Finish with the report</b>: approval closes the count and creates its final report. Download the CSV from <a href="#/reports">Reports</a>.</>]} />
    <div className="tiles">{tile('Open counts', by('open').length + by('returned').length, 'open')}
      {tile('Waiting for review', by('submitted').length, 'submitted')}{tile('Approved', by('approved').length, 'approved')}
      {tile('Lines counted', `${percent(counted, lines)}%`, 'lines')}</div>
    <SyncedDrafts />
    <div className="card"><h2>Needs attention</h2>{attention.length ? <ul className="attention">{attention.slice(0, 6).map(({ count, text }) =>
      <li key={count.countId}><a href={'#/counts/' + encodeURIComponent(count.countId)}>{count.name}</a> {text}</li>)}
      {attention.length > 6 && <li className="muted">and {attention.length - 6} more in the table below.</li>}</ul>
      : <p className="muted">Nothing needs you right now. You're all caught up.</p>}</div>
    <div className="card"><h2>All counts</h2>
    {home.counts.length ? <table><thead><tr><th scope="col">Count</th><th scope="col">Status</th><th scope="col">Progress</th><th scope="col">Actions</th></tr></thead>
      <tbody>{home.counts.map(count => <tr key={count.countId}>
        <th scope="row"><a href={'#/counts/' + encodeURIComponent(count.countId)}>{count.name}</a></th>
        <td><Badge status={count.status} /></td><td><Progress done={count.counted} total={count.lines} /></td>
        <td className="actions"><a className="button-link" href={'#/setup/' + encodeURIComponent(count.countId)} aria-label={'Assign ' + count.name}>{hostedDevice() ? 'Manage' : 'Assign people'}</a>
          {count.status === 'approved' && <a className="button-link" href={'#/counts/' + encodeURIComponent(count.countId) + '/report'}>Report</a>}</td></tr>)}</tbody></table>
      : <p>No counts yet. {hostedDevice() ? <>Add items in <a href="/admin/catalog">Catalog</a>, invite your team in <a href="/admin/invites">People</a>, then <a href="#/setup">set up a count</a>.</> : <>Start with <b>Counts</b> in the header.</>}</p>}</div>
  </section>;
}

// Role homes (owner decision, December 5, 2026, third). Each explains what the role does and lists only its work.
const sheetHref = (count: Summary) => '#/counts/' + encodeURIComponent(count.countId);
const Tile = ({ label, value, tone }: { label: string; value: number | string; tone: string }) =>
  <div className={'tile ' + tone}><span>{label}</span><b>{value}</b></div>;
function CountList({ counts, action, empty, detail }: { counts: Summary[]; action: string; empty: string; detail: (count: Summary) => ReactNode }) {
  return counts.length ? <ul className="attention">{counts.map(count => <li key={count.countId}>
    <b>{count.name}</b> <Badge status={count.status} /> {detail(count)} <a className="button-link" href={sheetHref(count)}>{action}</a></li>)}</ul>
    : <p className="muted">{empty}</p>;
}

function CounterHome({ home }: { home: Home }) {
  const mine = home.counts.filter(count => count.roles.includes('counter'));
  const returned = mine.filter(count => count.status === 'returned');
  const open = mine.filter(count => count.status === 'open');
  const done = mine.filter(count => count.status === 'submitted' || count.status === 'approved');
  const lines = mine.reduce((sum, count) => sum + count.mine, 0);
  const progress = (count: Summary) => <><Progress done={count.counted} total={count.lines} /> · {count.mine} line{count.mine === 1 ? '' : 's'} yours</>;
  return <section aria-labelledby="my-counts" className="page"><h1 id="my-counts">Overview</h1>
    <p className="lead">The lines you have been asked to count, and where each count stands.</p>
    <Guide title="How counting works" steps={[
      <><b>Open a count assigned to you</b> and choose one of your lines. Your Coordinator controls which counts and lines appear here.</>,
      <><b>Count what is on the shelf</b> using cartons and loose units. The calculator uses the item's pack size to work out the total.</>,
      <><b>Explain a difference</b>: when your quantity does not match the expected quantity, enter a short reason before recording.</>,
      <><b>Press Record Count</b> to create the official observation. Your draft saves while you type, but a draft alone is not an official count.</>,
      <><b>Finish and submit</b> after all required lines are recorded and any disagreements are settled. If two counters disagree, the Conflict resolver chooses between the preserved observations.</>,
      <><b>Respond to review</b>: the Reviewer approves the count or returns it with a note. If it is returned, correct the requested work and submit the new revision.</>]} />
    <div className="tiles"><Tile label="Lines assigned to you" value={lines} tone="lines" /><Tile label="Counts to do" value={open.length} tone="open" />
      <Tile label="Sent back" value={returned.length} tone="submitted" /><Tile label="Submitted" value={done.length} tone="approved" /></div>
    <SyncedDrafts />
    <div className="card"><h2>Sent back to you</h2><CountList counts={returned} action="Fix and resend" empty="Nothing has been sent back."
      detail={count => <>{progress(count)}</>} /></div>
    <div className="card"><h2>To count</h2><CountList counts={open} action="Start counting" empty="No counts are waiting for you. New work will pop up here."
      detail={count => <>{progress(count)}</>} /></div>
    <div className="card"><h2>Submitted</h2><CountList counts={done} action="View" empty="You have not submitted a count yet."
      detail={count => <span className="muted">{count.status === 'approved' ? 'approved' : 'waiting for review'}</span>} /></div>
  </section>;
}

function ReviewerHome({ home }: { home: Home }) {
  const mine = home.counts.filter(count => count.roles.includes('reviewer'));
  const queue = mine.filter(count => count.status === 'submitted');
  const waiting = mine.filter(count => count.status === 'open' || count.status === 'returned');
  const history = mine.filter(count => count.status === 'approved');
  return <section aria-labelledby="my-counts" className="page"><h1 id="my-counts">Overview</h1>
    <p className="lead">Counts waiting for your approval, and the ones you have already approved.</p>
    <Guide title="How reviewing works" steps={[
      <><b>Open a count waiting for your review</b>. It appears here after a Counter submits it.</>,
      <><b>Check the frozen baseline and observations</b>. Use <b>Show → Differences only</b> to focus on mismatches, and read the Counter's reason for each difference.</>,
      <><b>Approve the revision</b> when it is correct. Approval closes the count and creates an immutable final report.</>,
      <><b>Return it for correction</b> when something needs fixing. Add a clear reason; the Counter can correct the work and submit a new revision for review.</>]} />
    <div className="tiles"><Tile label="Waiting for review" value={queue.length} tone="submitted" /><Tile label="Still being counted" value={waiting.length} tone="open" />
      <Tile label="Approved" value={history.length} tone="approved" /></div>
    <div className="card"><h2>Waiting for your review</h2><CountList counts={queue} action="Review" empty="Nothing is waiting for your review."
      detail={count => <Progress done={count.counted} total={count.lines} />} /></div>
    <div className="card"><h2>Still being counted</h2><CountList counts={waiting} action="View" empty="None."
      detail={count => <Progress done={count.counted} total={count.lines} />} /></div>
    <div className="card"><h2>Approved by you</h2>{history.length ? <ul className="attention">{history.map(count => <li key={count.countId}>
      <b>{count.name}</b> <Badge status={count.status} /> <a className="button-link" href={sheetHref(count) + '/report'}>Final report</a></li>)}</ul>
      : <p className="muted">You have not approved a count yet.</p>}</div>
  </section>;
}

type OpenConflict = { id: string; itemId: string; countId: string; countName?: string; shelf: string; item: string };
function ResolverHome({ home }: { home: Home }) {
  const [conflicts, setConflicts] = useState<OpenConflict[]>();
  const [counts, setCounts] = useState(0);
  // The server answers 403 while no open count names this person as its conflict resolver.
  const [unnamed, setUnnamed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/review', { cache: 'no-store' }).then(async response => {
      const value = response.ok ? await response.json() : { counts: [], conflicts: [] };
      if (live) { setConflicts(value.conflicts ?? []); setCounts((value.counts ?? []).length); setUnnamed(response.status === 403); }
    }, () => { if (live) setConflicts([]); });
    return () => { live = false; };
  }, []);
  const groups = new Map<string, OpenConflict[]>();
  for (const conflict of conflicts ?? []) {
    const name = conflict.countName ?? home.counts.find(count => count.countId === conflict.countId)?.name ?? 'A count';
    groups.set(name, [...(groups.get(name) ?? []), conflict]);
  }
  return <section aria-labelledby="my-counts" className="page"><h1 id="my-counts">Overview</h1>
    <p className="lead">Lines where two counters disagree, waiting for you to settle them.</p>
    <Guide title="How settling a disagreement works" steps={[
      <><b>Open a disagreement</b> assigned to you. It appears when two Counters record different quantities for the same item and shelf.</>,
      <><b>Compare both observations</b>, including the quantities, reasons and who recorded them.</>,
      <><b>Choose the correct observation</b> against the current conflict. This is an explicit decision; neither original observation is silently overwritten.</>,
      <><b>Unblock the count</b>: the Counter can submit only after every disagreement in that count has been settled.</>]} />
    <div className="tiles"><Tile label="Open conflicts" value={conflicts?.length ?? '…'} tone="submitted" />
      <Tile label="Counts you resolve for" value={counts} tone="open" /></div>
    <div className="card"><h2>Disagreements to settle</h2>{!conflicts ? <p role="status">Loading conflicts…</p> : groups.size ? [...groups].map(([name, list]) =>
      <div key={name}><h2>{name}</h2><ul className="attention">{list.map(conflict => <li key={conflict.id}>
        {conflict.item} <span className="muted">· shelf {conflict.shelf}</span></li>)}</ul></div>)
      : unnamed ? <p>No open count has you as its conflict resolver yet. Your Coordinator chooses the conflict resolver for each
        count under <b>Assign people</b>; its conflicts appear here once you are chosen.</p>
      : <p className="muted">No open conflicts. You will see them here when counters disagree.</p>}
      {conflicts && conflicts.length > 0 && <p><a className="button-link" href="/?conflicts">Settle disagreements</a></p>}</div>
  </section>;
}

// Reports: every count's progress and outcome in one place, with the final report of each approved count.
function Reports({ home }: { home: Home }) {
  const approved = home.counts.filter(count => count.status === 'approved').length;
  return <section aria-labelledby="reports" className="page"><h1 id="reports">Reports</h1>
    <p className="lead">{approved} of {home.counts.length} count{home.counts.length === 1 ? '' : 's'} approved. Approved counts have a final
      report you can download as a spreadsheet (CSV); the others show how far counting has got.</p>
    <div className="card">{home.counts.length ? <table><thead><tr><th scope="col">Count</th><th scope="col">Status</th>
      <th scope="col">Progress</th><th scope="col">Report</th></tr></thead>
      <tbody>{home.counts.map(count => <tr key={count.countId}><th scope="row">{count.name}</th><td><Badge status={count.status} /></td>
        <td><Progress done={count.counted} total={count.lines} /></td>
        <td>{count.status === 'approved'
          ? <a className="button-link" href={'#/counts/' + encodeURIComponent(count.countId) + '/report'}>Final report: {count.name}</a>
          : <a href={'#/counts/' + encodeURIComponent(count.countId)}>Live count sheet</a>}</td></tr>)}</tbody></table>
      : <p>No counts yet.</p>}</div>
  </section>;
}

// The people a Coordinator can give work to, for the assign screen's pickers. Empty where the server has none.
// The account role (hosted server) decides who appears in each picker: counters for lines, Reviewers and
// conflict resolvers for delegations. People without a role (H-phase server) appear everywhere.
type Person = { userId: string; email: string | null; roles: string[]; role?: AccountRole };
const withRole = (people: Person[], role: AccountRole) => people.filter(person => !person.role || person.role === role);
function usePeople(enabled: boolean) {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetch('/api/people', { cache: 'no-store' }).then(response => response.ok ? response.json() : { people: [] })
      .then(value => { if (live && Array.isArray(value?.people)) setPeople(value.people); }, () => undefined);
    return () => { live = false; };
  }, [enabled]);
  return people;
}
const PeopleList = ({ id, people }: { id: string; people: Person[] }) => <datalist id={id}>{people.map(person =>
  <option key={person.userId} value={person.userId}>{person.email ?? ''}</option>)}</datalist>;
// "Give a task" on the People page opens here with ?person=<id>; take it once and drop it from the address.
function chosenPerson() {
  const person = new URLSearchParams(location.search).get('person') ?? '';
  if (person) history.replaceState(null, '', location.pathname + location.hash);
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(person) ? person : '';
}
let handedPerson: string | undefined;
const takePerson = () => (handedPerson ??= chosenPerson());

function MyCounts({ home }: { home: Home }) {
  // Production pilot: what this person should do next, by role. Its links are named by the action alone, so a
  // search for a count's link by name still finds only the table's link.
  const sheet = (count: Summary) => '#/counts/' + encodeURIComponent(count.countId);
  const work = [
    ...home.counts.filter(count => count.roles.includes('reviewer') && count.status === 'submitted')
      .map(count => ({ count, label: 'Review', text: 'is submitted and waiting for your approval or return.' })),
    ...home.counts.filter(count => count.roles.includes('counter') && count.status === 'returned')
      .map(count => ({ count, label: 'Correct', text: 'was returned to you for corrections.' })),
    ...home.counts.filter(count => count.roles.includes('counter') && count.status === 'open' && count.mine > 0)
      .map(count => ({ count, label: 'Continue counting',
        text: count.counted < count.lines ? `has ${count.lines - count.counted} of ${count.lines} lines still to count.` : 'is fully counted and can be submitted.' })),
  ];
  return <section aria-labelledby="my-counts" className="page"><h1 id="my-counts">My Counts</h1>
    {home.counts.length > 0 && <div className="card"><h2>Your work</h2>{work.length
      ? <ul className="attention">{work.map(({ count, label, text }) => <li key={label + count.countId}>
          <b>{count.name}</b> {text} <a className="button-link" href={sheet(count)}>{label}</a></li>)}</ul>
      : <p className="muted">Nothing is waiting for you right now.</p>}</div>}
    <SyncedDrafts />
    {home.counts.length ? <div className="card"><table><thead><tr><th scope="col">Count</th><th scope="col">Status</th><th scope="col">Progress</th><th scope="col">Your role</th></tr></thead>
      <tbody>{home.counts.map(count => <tr key={count.countId}>
        <th scope="row"><a href={'#/counts/' + encodeURIComponent(count.countId)}>{count.name}</a>
          {home.coordinator && <> · <a href={'#/setup/' + encodeURIComponent(count.countId)} aria-label={'Assign ' + count.name}>Assign</a></>}</th>
        <td>{statusName[count.status] ?? count.status}</td>
        <td>{count.roles.includes('counter') ? `${count.mine} lines assigned to you; ${count.counted} of ${count.lines} counted` : `${count.counted} of ${count.lines} counted`}</td>
        <td>{count.roles.join(', ')}</td></tr>)}</tbody></table></div>
      : <p>No counts are assigned to you.</p>}
  </section>;
}

// Hosted (owner request, December 5, 2026): Counts lists every count with a way to edit its assignments and
// delegations, above the form that creates a new one.
function CountsList({ counts }: { counts: Summary[] }) {
  return <section aria-labelledby="all-counts" className="page"><h1 id="all-counts">Counts</h1>
    <p className="lead">Every stock count you have set up. Open one to change who counts, reviews or settles it, or create a new one below.</p>
    <div className="card"><h2>Your counts</h2>{counts.length ? <table>
      <thead><tr><th scope="col">Count</th><th scope="col">Status</th><th scope="col">Progress</th><th scope="col">Actions</th></tr></thead>
      <tbody>{counts.map(count => <tr key={count.countId}><th scope="row">{count.name}</th><td><Badge status={count.status} /></td>
        <td>{count.counted} of {count.lines} counted</td>
        <td className="actions"><a className="button-link" href={'#/setup/' + encodeURIComponent(count.countId)}>Manage people</a>{' '}
          <a href={'#/counts/' + encodeURIComponent(count.countId)}>View results</a></td></tr>)}</tbody></table>
      : <p className="muted">No counts yet. Create the first one below.</p>}</div>
  </section>;
}

function Setup({ scope, busy, create }: { scope: string; busy: boolean; create: (name: string, items: string[]) => void }) {
  const [catalog, setCatalog] = useState<CatalogEntry[]>();
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [failure, setFailure] = useState('');
  const workspace = useWorkspace({ scope, key: 'setup', route: '/#/setup', state: { name, chosen },
    label: `Setting up count "${name.trim() || 'untitled'}" with ${chosen.length} item${chosen.length === 1 ? '' : 's'} chosen`,
    restore: value => { setName(String(value.name ?? '')); setChosen(Array.isArray(value.chosen) ? value.chosen.map(String) : []); },
    empty: value => !value.name && !(value.chosen as string[]).length });
  useEffect(() => loadLatest<{ catalog: CatalogEntry[] }>('/api/setup', value => setCatalog(value.catalog), () => setFailure('The catalog is unavailable.')), []);
  if (failure) return <p role="alert">{failure}</p>;
  if (!catalog) return <p role="status">Loading catalog…</p>;
  const valid = name.trim() !== '' && chosen.length > 0;
  return <section aria-labelledby="setup" className={hostedDevice() ? 'card' : undefined}>
    {hostedDevice() ? <h2 id="setup">Create a new count</h2> : <h1 id="setup">Set up a count</h1>}
    {workspace.panel}
    <label>Count name<input value={name} maxLength={80} onChange={event => setName(event.target.value)} /></label>
    <fieldset><legend>Catalog items</legend>{catalog.map(entry => <label key={entry.id}>
      <input type="checkbox" checked={chosen.includes(entry.id)} onChange={event =>
        setChosen(previous => event.target.checked ? [...previous, entry.id] : previous.filter(id => id !== entry.id))} />
      {`${entry.name} (pack ${entry.packSize}, on hand ${entry.onHand})`}</label>)}</fieldset>
    <button disabled={busy || !valid} onClick={() => { finishWorkspace(scope, 'setup'); create(name, chosen); }}>Create count</button>
  </section>;
}

function Assign({ countId, scope, busy, reloadKey, assign, unassign, people: pick = false }: { countId: string; scope: string; busy: boolean; reloadKey: string;
  assign: (pairs: { itemId: string; userId: string }[]) => void; unassign?: (itemId: string, userId: string) => void; people?: boolean }) {
  const [detail, setDetail] = useState<Detail>();
  const [failure, setFailure] = useState('');
  const [counter, setCounter] = useState(() => pick ? takePerson() : '');
  const people = usePeople(pick);
  const [chosen, setChosen] = useState<string[]>([]);
  const workspace = useWorkspace({ scope, key: 'assign:' + countId, route: '/#/setup/' + encodeURIComponent(countId),
    state: { counter, chosen }, label: `Assigning ${chosen.length} line${chosen.length === 1 ? '' : 's'}${counter ? ' to ' + counter : ''} in "${detail?.name ?? 'a count'}"`,
    restore: value => { setCounter(String(value.counter ?? '')); setChosen(Array.isArray(value.chosen) ? value.chosen.map(String) : []); },
    empty: value => !value.counter && !(value.chosen as string[]).length });
  // Reload after every settled command so the table shows what the server committed.
  useEffect(() => {
    return loadLatest('/api/counts/' + encodeURIComponent(countId), setDetail, () => setFailure('This count is unavailable to you.'));
  }, [countId, reloadKey]);
  if (failure) return <p role="alert">{failure}</p>;
  if (!detail) return <p role="status">Loading count…</p>;
  const valid = /^[a-z0-9][a-z0-9-]{0,63}$/.test(counter) && chosen.length > 0;
  const hosted = hostedDevice();
  return <section aria-labelledby="assign"><h1 id="assign">{detail.name}</h1>
    <p>Status: <Badge status={detail.status} /></p>
    {pick && !hosted && <p className="muted">Step 1: tick the lines and choose who counts them. Step 2: below, choose a Reviewer to approve the count
      and a conflict resolver for disagreements.</p>}
    {hosted && <><h2 className="step"><span>1</span>Choose who counts each line</h2>
      <p className="muted">Tick one or more lines, type or pick a counter, then press <b>Assign</b>. A line can have more than one counter;
        remove someone with ✕. Quantities already recorded are kept.</p></>}
    {workspace.panel}
    <table><caption>{hosted ? 'Lines in this count' : 'Frozen baseline'}</caption>
      <thead><tr><th scope="col">Assign</th><th scope="col">Item</th><th scope="col">Shelf</th><th scope="col">Expected</th><th scope="col">Pack size</th><th scope="col">Assigned to</th></tr></thead>
      <tbody>{detail.lines.map(line => <tr key={line.itemId}>
        <td><input type="checkbox" aria-label={'Assign ' + line.item} checked={chosen.includes(line.itemId)} onChange={event =>
          setChosen(previous => event.target.checked ? [...previous, line.itemId] : previous.filter(id => id !== line.itemId))} /></td>
        <th scope="row">{line.item}</th><td>{line.shelf}</td><td>{line.expected}</td><td>{line.packSize}</td>
        <td>{!line.assignees?.length ? 'Nobody' : unassign ? <span className="assignees">{line.assignees.map(userId =>
          <span key={userId} className="assignee">{userId} <button type="button" className="link" disabled={busy}
            aria-label={`Remove ${userId} from ${line.item}`} title="Remove from this line"
            onClick={() => unassign(line.itemId, userId)}>✕</button></span>)}</span> : line.assignees.join(', ')}</td></tr>)}</tbody></table>
    {pick && <p><button type="button" className="secondary" onClick={() => setChosen(detail.lines.map(line => line.itemId))}>Select all lines</button></p>}
    <label>{hosted ? 'Counter (user ID)' : 'Counter'}<input value={counter} list={pick ? 'people-counter' : undefined} onChange={event => setCounter(event.target.value.trim())} /></label>
    {pick && <PeopleList id="people-counter" people={withRole(people, 'counter')} />}
    <button disabled={busy || !valid} onClick={() => { finishWorkspace(scope, 'assign:' + countId); assign(chosen.map(itemId => ({ itemId, userId: counter }))); }}>Assign</button>
  </section>;
}

// H5 decision 2: a Coordinator delegates and withdraws Reviewers and conflict resolvers for one count. The
// server decides every change at commit and keeps its full history; this view only shows what it committed.
type Role = 'reviewer' | 'resolver';
const roleName: Record<Role, string> = { reviewer: 'Reviewer', resolver: 'Conflict resolver' };
type DelegationState = { countId: string; status: string; delegations: { role: Role; userId: string; enabled: boolean }[];
  history: { role: Role; userId: string; enabled: boolean; source: string; changedBy: string; at: string }[] };

function Delegations({ countId, scope, busy, reloadKey, change, people: pick = false }: { countId: string; scope: string; busy: boolean; reloadKey: string;
  change: (role: Role, userId: string, enabled: boolean) => void; people?: boolean }) {
  const people = usePeople(pick);
  const [state, setState] = useState<DelegationState>();
  const [failure, setFailure] = useState('');
  const [role, setRole] = useState<Role>('reviewer');
  const [person, setPerson] = useState('');
  const workspace = useWorkspace({ scope, key: 'delegate:' + countId, route: '/#/setup/' + encodeURIComponent(countId),
    state: { role, person }, label: `Delegating ${roleName[role].toLowerCase()} ${person || '(no one yet)'}`,
    restore: value => { setRole(value.role === 'resolver' ? 'resolver' : 'reviewer'); setPerson(String(value.person ?? '')); },
    empty: value => !value.person });
  useEffect(() => {
    return loadLatest('/api/counts/' + encodeURIComponent(countId) + '/delegations', setState,
      () => setFailure('Delegations are unavailable to you.'));
  }, [countId, reloadKey]);
  if (failure) return <p role="alert">{failure}</p>;
  if (!state) return <p role="status">Loading delegations…</p>;
  const closed = state.status === 'approved';
  const valid = /^[a-z0-9][a-z0-9-]{0,63}$/.test(person);
  const hosted = hostedDevice();
  return <section aria-labelledby="delegations">{hosted
    ? <><h2 id="delegations" className="step"><span>2</span>Choose who checks the count</h2>
      <p className="muted">The <b>Reviewer</b> approves the finished count or sends it back. The <b>conflict resolver</b> settles lines where two
        counters disagree. Each can be changed at any time until the count is approved.</p></>
    : <h2 id="delegations">Delegations</h2>}
    {closed && <p>This count is approved, so its delegations no longer change.</p>}
    <table><caption>{hosted ? 'Chosen now' : 'Current delegations'}</caption>
      <thead><tr><th scope="col">Role</th><th scope="col">Person</th><th scope="col">State</th><th scope="col">Action</th></tr></thead>
      <tbody>{state.delegations.length ? state.delegations.map(entry => <tr key={entry.role + ':' + entry.userId}>
        <th scope="row">{roleName[entry.role]}</th><td>{entry.userId}</td><td>{entry.enabled ? (hosted ? 'Active' : 'Delegated') : (hosted ? 'Removed' : 'Withdrawn')}</td>
        <td>{entry.enabled && !closed && <button disabled={busy} aria-label={`Withdraw ${roleName[entry.role].toLowerCase()} ${entry.userId}`}
          onClick={() => change(entry.role, entry.userId, false)}>Withdraw</button>}</td></tr>)
        : <tr><td colSpan={4}>{hosted ? 'No one chosen yet.' : 'Nobody is delegated.'}</td></tr>}</tbody></table>
    {!closed && workspace.panel}
    {!closed && <fieldset><legend>{hosted ? 'Add a Reviewer or conflict resolver' : 'Delegate'}</legend>
      <label>Role<select value={role} onChange={event => setRole(event.target.value as Role)}>
        <option value="reviewer">Reviewer</option><option value="resolver">Conflict resolver</option></select></label>
      <label>{hosted ? 'Person (user ID)' : 'Person'}<input value={person} list={pick ? 'people-delegate' : undefined} onChange={event => setPerson(event.target.value.trim())} /></label>
      {pick && <PeopleList id="people-delegate" people={people.filter(person => person.role === role || person.role === 'coordinator' || !person.role)} />}
      <button disabled={busy || !valid} onClick={() => { finishWorkspace(scope, 'delegate:' + countId); change(role, person, true); }}>{hosted ? 'Add' : 'Delegate'}</button></fieldset>}
    {hosted ? <details className="history"><summary>Change history</summary>{historyTable()}</details>
      : <table><caption>Delegation history</caption>{historyBody()}</table>}
  </section>;
  function historyTable() { return <table>{historyBody()}</table>; }
  function historyBody() { return <>
      <thead><tr><th scope="col">Role</th><th scope="col">Person</th><th scope="col">Change</th><th scope="col">By</th><th scope="col">Source</th><th scope="col">At (UTC)</th></tr></thead>
      <tbody>{state!.history.map((entry, index) => <tr key={index}><th scope="row">{roleName[entry.role]}</th><td>{entry.userId}</td>
        <td>{entry.enabled ? 'Delegated' : 'Withdrawn'}</td><td>{entry.changedBy}</td><td>{entry.source}</td><td>{entry.at}</td></tr>)}</tbody></>; }
}

// The count sheet. Readiness covers the whole count; a counter sees and counts its own lines.
const blockerText: Record<Blocker['kind'], string> = {
  empty: 'The count has no lines.', missing: 'not counted', unexplained: 'variance needs a reason', conflict: 'open conflict' };
const filters: Record<Filter, (line: Line) => boolean> = {
  all: () => true,
  uncounted: line => line.official === null,
  discrepancies: line => line.variance !== null && line.variance !== 0,
  conflicts: line => line.conflict !== null,
};
const sorts: Record<Sort, (a: Line, b: Line) => number> = {
  shelf: (a, b) => a.shelf.localeCompare(b.shelf) || a.item.localeCompare(b.item) || a.itemId.localeCompare(b.itemId),
  item: (a, b) => a.item.localeCompare(b.item) || a.itemId.localeCompare(b.itemId),
  variance: (a, b) => Math.abs(b.variance ?? -1) - Math.abs(a.variance ?? -1) || sorts.shelf(a, b),
};
const signed = (value: number) => value < 0 ? '−' + -value : value > 0 ? '+' + value : '0';
function lineState(line: Line) {
  if (line.conflict) return 'Open conflict';
  if (line.official === null) return 'Not counted';
  if (line.variance === 0) return 'Matches';
  return line.reason?.trim() ? 'Variance explained' : 'Variance needs a reason';
}

const actionLabel: Record<Action, string> = { submit: 'Submit count', return: 'Return count', approve: 'Approve count' };

function Sheet({ countId, scope, busy, reloadKey, act }: { countId: string; scope: string; busy: boolean; reloadKey: string;
  act: (label: string, kind: Action, details: Record<string, unknown>) => void }) {
  const key = contextKey(scope, countId);
  // Restore the saved view first; restoring only reads (I8).
  const [{ context: restored, writable }] = useState(() => decodeContext(localStorage.getItem(key), countId));
  const [detail, setDetail] = useState<Detail>();
  const [failure, setFailure] = useState('');
  const [context, setContext] = useState<SheetContext>(restored ?? defaults(countId));
  const [notice, setNotice] = useState('');
  const [returnReason, setReturnReason] = useState('');
  const anchorRow = useRef<HTMLTableRowElement>(null);
  const workspace = useWorkspace({ scope, lock: false, key: 'sheet:' + countId, route: '/#/counts/' + encodeURIComponent(countId),
    state: { returnReason, filter: context.filter, sort: context.sort, anchor: context.anchor },
    label: returnReason ? `Writing a return reason for "${detail?.name ?? 'a count'}"` : `Working on the count sheet "${detail?.name ?? 'a count'}"`,
    restore: value => { setReturnReason(String(value.returnReason ?? '')); },
    empty: value => !value.returnReason && value.filter === 'all' && value.sort === 'shelf' && !value.anchor });
  const update = (change: Partial<SheetContext>) => setContext(previous => {
    const next = { ...previous, ...change };
    if (writable) localStorage.setItem(key, encodeContext(next));
    return next;
  });
  useEffect(() => {
    return loadLatest('/api/counts/' + encodeURIComponent(countId), setDetail, () => setFailure('This count is unavailable to you.'));
  }, [countId, reloadKey]);
  // Return to the anchored line once, or explain why it cannot be shown.
  const [anchored, setAnchored] = useState(false);
  useLayoutEffect(() => {
    if (!detail || anchored) return;
    setAnchored(true);
    if (!restored?.anchor) return;
    if (!anchorRow.current) { setNotice('The line you were on is not shown in this view.'); return; }
    anchorRow.current.scrollIntoView({ block: 'center' });
    (anchorRow.current.querySelector('a') ?? anchorRow.current.querySelector('th'))?.focus();
  }, [detail, anchored, restored]);
  if (failure) return <p role="alert">{failure}</p>;
  if (!detail) return <p role="status">Loading count sheet…</p>;
  const { filter, sort } = context;
  const setFilter = (value: Filter) => update({ filter: value });
  const setSort = (value: Sort) => update({ sort: value });
  const counting = (detail.status === 'open' || detail.status === 'returned') && !detail.signInRequired;
  // Every transition names the revision shown here, so a count that changed meanwhile is refused (I4).
  const transition = (kind: Action, details: Record<string, unknown> = {}) => act(actionLabel[kind], kind, { revision: detail.revision, ...details });
  const shown = detail.lines.filter(filters[filter]).sort(sorts[sort]);
  return <section aria-labelledby="sheet"><h1 id="sheet">{detail.name}</h1>
    <p>Status: <Badge status={detail.status} /></p>
    {workspace.panel}
    {detail.status === 'returned' && detail.returnReason && <p aria-label="Return reason">Returned: {detail.returnReason}</p>}
    {detail.status === 'approved' && <p><a href={'#/counts/' + encodeURIComponent(countId) + '/report'}>Open final report</a></p>}
    {detail.signInRequired && <p role="alert">Sign in again to record. Recording after Return needs a fresh sign-in.</p>}
    <p role="status" aria-label="Sheet position">{notice}</p>
    <section aria-label="Submission readiness">{detail.blockers.length
      ? <><p>{hostedDevice() ? 'Not ready to submit yet. Still to do:' : 'Not ready to submit.'}</p><ul>{detail.blockers.map(blocker => <li key={blocker.kind + (blocker.itemId ?? '')}>
          {blocker.item ? blocker.item + ': ' + blockerText[blocker.kind] : blockerText[blocker.kind]}</li>)}</ul></>
      : <p>{hostedDevice() ? 'Every line is recorded. Ready to submit.' : 'Ready to submit.'}</p>}</section>
    {detail.actions.length > 0 && <section aria-label="Review">
      {detail.actions.includes('submit') && <button disabled={busy || detail.blockers.length > 0 ||
        !(detail.status === 'open' || detail.status === 'returned')} onClick={() => transition('submit')}>Submit count</button>}
      {detail.actions.includes('approve') && <button disabled={busy || detail.status !== 'submitted'}
        onClick={() => transition('approve')}>Approve count</button>}
      {detail.actions.includes('return') && <>
        <label>Return reason<textarea value={returnReason} maxLength={512} disabled={detail.status !== 'submitted'}
          onChange={event => setReturnReason(event.target.value)} /></label>
        <button disabled={busy || detail.status !== 'submitted' || returnReason.trim() === ''}
          onClick={() => transition('return', { reason: returnReason })}>Return count</button></>}
    </section>}
    <label>Show<select value={filter} onChange={event => setFilter(event.target.value as Filter)}>
      <option value="all">All lines</option><option value="uncounted">Not counted</option>
      <option value="discrepancies">{hostedDevice() ? 'Differences only' : 'Discrepancies'}</option><option value="conflicts">Open conflicts</option></select></label>
    <label>Sort by<select value={sort} onChange={event => setSort(event.target.value as Sort)}>
      <option value="shelf">Shelf</option><option value="item">Item</option><option value="variance">Largest variance</option></select></label>
    <table><caption>{shown.length} of {detail.lines.length} lines</caption>
      <thead><tr><th scope="col">Item</th><th scope="col">Shelf</th><th scope="col">Expected</th><th scope="col">Official</th>
        <th scope="col">Variance</th><th scope="col">Reason</th><th scope="col">State</th><th scope="col">Action</th></tr></thead>
      <tbody>{shown.map(line => <tr key={line.itemId} ref={line.itemId === restored?.anchor ? anchorRow : undefined}>
        <th scope="row" tabIndex={-1}>{line.item}</th><td>{line.shelf}</td><td>{line.expected}</td><td>{line.official ?? '—'}</td>
        <td>{line.variance === null ? '—' : signed(line.variance)}</td><td>{line.reason ?? ''}</td><td>{lineState(line)}</td>
        <td>{line.mine && counting && <a href={'/?item=' + encodeURIComponent(line.itemId)}
          onClick={() => update({ anchor: line.itemId })}>{'Count ' + line.item}</a>}</td></tr>)}</tbody></table>
  </section>;
}

// The immutable final report of an approved count, with its audit trail. It only reads.

function downloadCsv(report: FinalReport) {
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + reportCsv(report, statusName)], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url,
    download: (report.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'count') + '-final-report.csv' });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function Report({ countId }: { countId: string }) {
  const [report, setReport] = useState<FinalReport>();
  const [failure, setFailure] = useState('');
  useEffect(() => {
    return loadLatest('/api/counts/' + encodeURIComponent(countId) + '/report', setReport, cause =>
      setFailure((cause as { status?: number }).status === 409 ? 'This count is not approved yet, so it has no final report.' : 'This report is unavailable to you.'));
  }, [countId]);
  if (failure) return <p role="alert">{failure}</p>;
  if (!report) return <p role="status">Loading final report…</p>;
  return <section aria-labelledby="report"><h1 id="report">Final report: {report.name}</h1>
    <p>Approved at count revision {report.revision}. This report cannot be changed.</p>
    <p><a href={'#/counts/' + encodeURIComponent(countId)}>Back to count sheet</a></p>
    <p><button onClick={() => downloadCsv(report)}>Download CSV</button></p>
    <table><caption>Approved lines</caption>
      <thead><tr><th scope="col">Item</th><th scope="col">Shelf</th><th scope="col">Expected</th><th scope="col">Official</th>
        <th scope="col">Variance</th><th scope="col">Reason</th><th scope="col">Recorded by</th></tr></thead>
      <tbody>{report.lines.map(line => <tr key={line.itemId}><th scope="row">{line.item}</th><td>{line.shelf}</td><td>{line.expected}</td>
        <td>{line.official ?? '—'}</td><td>{line.variance === null ? '—' : signed(line.variance)}</td><td>{line.reason ?? ''}</td>
        <td>{line.recordedBy ?? ''}</td></tr>)}</tbody></table>
    <table><caption>Audit</caption>
      <thead><tr><th scope="col">Action</th><th scope="col">By</th><th scope="col">Change</th><th scope="col">Revision</th><th scope="col">Reason</th><th scope="col">At (UTC)</th></tr></thead>
      <tbody>{report.audit.map(entry => <tr key={entry.revision}><th scope="row">{entry.kind}</th><td>{entry.actor}</td>
        <td>{(statusName[entry.from] ?? entry.from) + ' → ' + (statusName[entry.to] ?? entry.to)}</td><td>{entry.revision}</td>
        <td>{entry.reason ?? ''}</td><td>{entry.at}</td></tr>)}</tbody></table>
  </section>;
}
