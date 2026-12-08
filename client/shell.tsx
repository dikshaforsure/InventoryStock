import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppIcon } from './icon';
import { recall, remember } from './offline';
import { signOut } from './session';
import { hostedDevice } from './hosted';

// Production pilot (owner decision, December 5, 2026, third): one shell for every screen, with the navigation of
// the signed-in person's account role. The role only shapes the interface; the server still authorizes every action.
export type Role = 'counter' | 'reviewer' | 'resolver' | 'coordinator';
export type Me = { userId: string; tenantId: string; tenantName: string; email: string | null; role: Role; sessionDays: number; signedInAt: number;
  sessions: { signedInAt: number; current: boolean }[] };
export const roleLabel: Record<Role, string> = { counter: 'Counter', reviewer: 'Reviewer', resolver: 'Conflict resolver', coordinator: 'Coordinator' };
export const brand = 'InventoryStocks';

// The profile is read once per page load; only the hosted server answers /api/me.
let loading: Promise<Me | null> | undefined;
export function loadMe(): Promise<Me | null> {
  loading ??= fetch('/api/me', { cache: 'no-store' }).then(async response => {
    if (!response.ok) return null;
    const me = await response.json();
    remember('/api/me', me);
    return me;
  }, () => recall<Me>('/api/me')?.body ?? null);
  return loading;
}
export function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => { let live = true; void loadMe().then(value => { if (live) setMe(value); }); return () => { live = false; }; }, []);
  return me;
}
export { hostedDevice };

type Link = [id: string, href: string, label: string];
const nav: Record<Role, Link[]> = {
  coordinator: [['dashboard', '/#/counts', 'Overview'], ['setup', '/#/setup', 'Counts'], ['reports', '/#/reports', 'Reports'],
    ['people', '/admin/invites', 'People'], ['catalog', '/admin/catalog', 'Catalog'],
    ['danger', '/admin/delete-inventory', 'Danger zone']],
  counter: [['dashboard', '/#/counts', 'Overview']],
  reviewer: [['dashboard', '/#/counts', 'Overview']],
  // The conflict screen opens from Open conflicts, and only when there is something to resolve.
  resolver: [['dashboard', '/#/counts', 'Overview']],
};
const initials = (name: string) => (name.match(/[a-z0-9]+/gi) ?? ['?']).slice(0, 2).map(part => part[0]).join('').toUpperCase();

// The round profile button at the right of the header, with the person's details and sign-out in its menu.
function ProfileMenu({ me, role }: { me?: Me | null; role: Role }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [tenantName, setTenantName] = useState(me?.tenantName ?? me?.tenantId ?? '');
  useEffect(() => { setTenantName(me?.tenantName ?? me?.tenantId ?? ''); }, [me?.tenantName, me?.tenantId]);
  useEffect(() => { const changed = (event: Event) => setTenantName((event as CustomEvent<string>).detail);
    window.addEventListener('tenant-name-changed', changed); return () => window.removeEventListener('tenant-name-changed', changed); }, []);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  const name = me?.userId ?? 'You';
  return <div className="profile-menu" ref={box}>
    <button type="button" className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${name}`}
      onClick={() => setOpen(value => !value)}>{initials(name)}</button>
    {open && <div className="menu" role="menu">
      <div className="menu-head"><span className="avatar large" aria-hidden="true">{initials(name)}</span>
        <div><b>{name}</b><span>{me?.email ?? ''}</span></div></div>
      <dl className="menu-facts">
        <div><dt>Role</dt><dd><span className="role-chip">{roleLabel[role]}</span></dd></div>
        {me && <div><dt>Inventory</dt><dd>{tenantName || me.tenantId}</dd></div>}
        {me && <div><dt>Signed in</dt><dd>{new Date(me.signedInAt).toLocaleDateString()} · {me.sessionDays} days</dd></div>}
      </dl>
      <a role="menuitem" href="/#/profile" onClick={() => setOpen(false)}>Profile and sessions</a>
      {'Notification' in window && Notification.permission === 'default' && <button type="button" role="menuitem"
        onClick={() => { void Notification.requestPermission(); setOpen(false); }}>Turn on task notifications</button>}
      <button type="button" role="menuitem" className="menu-signout" disabled={leaving}
        onClick={() => { setLeaving(true); void signOut().catch(() => setLeaving(false)); }}>{leaving ? 'Signing out…' : 'Sign out'}</button>
    </div>}
  </div>;
}

// Owner request (December 5, 2026): a pop-up when a new task reaches this person. The shell checks the person's
// counts every 30 seconds and on returning to the tab, and compares with what this browser has already shown:
// lines assigned to a counter, a count returned to its counters, a count submitted to its Reviewer, and a new
// conflict for its conflict resolver. The first check on a browser only records what is there. When the tab is
// hidden and the browser allows it, a system notification is shown as well.
type Alert = { key: string; text: string; href: string };
type CountRow = { countId: string; name: string; status: string; revision: number; roles: string[]; mine: number };
type ConflictRow = { id: string; item: string; countName?: string };
async function currentTasks(role: Role): Promise<Map<string, Alert> | null> {
  const tasks = new Map<string, Alert>();
  const response = await fetch('/api/counts', { cache: 'no-store' }).catch(() => null);
  if (!response?.ok) return null;
  const { counts = [] }: { counts?: CountRow[] } = await response.json();
  for (const count of counts) {
    const sheet = '/#/counts/' + encodeURIComponent(count.countId);
    if (count.mine > 0 && (count.status === 'open' || count.status === 'returned')) {
      tasks.set(`lines:${count.countId}:${count.mine}`, { key: '', text: `You have ${count.mine} line${count.mine === 1 ? '' : 's'} to count in "${count.name}".`, href: sheet });
      if (count.status === 'returned') tasks.set(`returned:${count.countId}:${count.revision}`, { key: '', text: `"${count.name}" was returned for re-counting.`, href: sheet });
    }
    if (count.roles.includes('reviewer') && count.status === 'submitted')
      tasks.set(`review:${count.countId}:${count.revision}`, { key: '', text: `"${count.name}" is ready for your review.`, href: sheet });
  }
  if (role === 'resolver' || role === 'coordinator') {
    const review = await fetch('/api/review', { cache: 'no-store' }).catch(() => null);
    if (review?.ok) {
      const { conflicts = [] }: { conflicts?: ConflictRow[] } = await review.json();
      for (const conflict of conflicts) tasks.set(`conflict:${conflict.id}`, { key: '', text: `New conflict on ${conflict.item}${conflict.countName ? ` in "${conflict.countName}"` : ''}.`, href: '/#/counts' });
    }
  }
  for (const [key, alert] of tasks) alert.key = key;
  return tasks;
}
function TaskAlerts({ me, role }: { me?: Me | null; role: Role }) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  useEffect(() => {
    if (!me) return;
    const seenKey = 'spectov-tasks-seen:' + me.tenantId + ':' + me.userId;
    let live = true;
    const check = async () => {
      if (!navigator.onLine) return;
      const tasks = await currentTasks(role);
      if (!tasks || !live) return;
      const stored = localStorage.getItem(seenKey);
      const seen = new Set<string>(stored ? JSON.parse(stored) : []);
      const fresh = stored === null ? [] : [...tasks.values()].filter(alert => !seen.has(alert.key));
      localStorage.setItem(seenKey, JSON.stringify([...tasks.keys()]));
      if (!fresh.length) return;
      window.dispatchEvent(new Event('inventory-tasks'));
      setAlerts(previous => [...previous.filter(alert => !fresh.some(next => next.key === alert.key)), ...fresh].slice(-4));
      if (document.visibilityState === 'hidden' && 'Notification' in window && Notification.permission === 'granted')
        for (const alert of fresh) new Notification(brand, { body: alert.text, tag: alert.key });
    };
    void check();
    const timer = setInterval(() => void check(), 30_000);
    const shown = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', shown);
    return () => { live = false; clearInterval(timer); document.removeEventListener('visibilitychange', shown); };
  }, [me, role]);
  if (!alerts.length) return null;
  const close = (key: string) => setAlerts(previous => previous.filter(alert => alert.key !== key));
  return <div className="toasts" role="status" aria-live="polite">{alerts.map(alert => <div key={alert.key} className="toast">
    <span className="toast-icon" aria-hidden="true">🔔</span>
    <div><b>New task</b><p>{alert.text}</p><a href={alert.href} onClick={() => close(alert.key)}>Open</a></div>
    <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => close(alert.key)}>✕</button></div>)}</div>;
}

// Owner request (December 6, 2026): every page but the Overview has a Back button. It goes back within the app when
// this tab came from another app page, and to the Overview otherwise (a link opened from outside, a fresh tab).
let cameFromApp = typeof document !== 'undefined' && document.referrer.startsWith(location.origin);
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { cameFromApp = true; });
const atOverview = () => !new URLSearchParams(location.search).has('item') && ['#/counts', '#/counts/'].includes(location.hash);
function goBack() {
  if (cameFromApp && history.length > 1) history.back(); else location.assign('/#/counts');
}
// Phones: tables stack into one card per row, so every cell carries its column's name (CSS shows it before the value).
function labelTables(root: HTMLElement) {
  for (const table of root.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map(th => th.textContent?.trim() ?? '');
    if (!heads.length) continue;
    for (const row of table.querySelectorAll('tbody tr'))
      [...row.children].forEach((cell, index) => { if (heads[index] && cell.getAttribute('data-label') !== heads[index]) cell.setAttribute('data-label', heads[index]); });
  }
}
function useTableLabels() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    let queued = 0;
    const run = () => { queued = 0; labelTables(root); };
    run();
    const watch = new MutationObserver(() => { queued ||= requestAnimationFrame(run); });
    watch.observe(root, { childList: true, subtree: true });
    return () => { watch.disconnect(); cancelAnimationFrame(queued); };
  }, []);
  return box;
}

export function Shell({ me, role, active: wanted, children, inner = false }: { me?: Me | null; role: Role; active: string; children: ReactNode; inner?: boolean }) {
  const active = nav[role].some(([id]) => id === wanted) ? wanted : 'dashboard';
  const [tenantName, setTenantName] = useState(me?.tenantName ?? me?.tenantId ?? '');
  useEffect(() => { setTenantName(me?.tenantName ?? me?.tenantId ?? ''); }, [me?.tenantName, me?.tenantId]);
  useEffect(() => { const changed = (event: Event) => setTenantName((event as CustomEvent<string>).detail);
    window.addEventListener('tenant-name-changed', changed); return () => window.removeEventListener('tenant-name-changed', changed); }, []);
  const content = useTableLabels();
  return <div className="shell v2">
    <header className="topbar">
      <a className="brand" href="/#/counts"><AppIcon size={34} /><span><b>{brand}</b><small>{tenantName || me?.tenantId || 'Stock counts'} <i>✦</i></small></span></a>
      <nav className="mainnav" aria-label="Sections" onClick={() => window.dispatchEvent(new Event('inventory-nav'))}>{nav[role].map(([id, href, label]) => <a key={id} href={href}
        className={id === active ? 'active' : undefined} aria-current={id === active ? 'page' : undefined}>{label}</a>)}</nav>
      <ProfileMenu me={me} role={role} />
    </header>
    <TaskAlerts me={me} role={role} />
    <div className="content" ref={content}>{!atOverview() && <div className="backbar"><button type="button" className="back" onClick={goBack}>
      <span aria-hidden="true">←</span> Back</button></div>}
      {inner ? <div className="framed">{children}</div> : <main>{children}</main>}
      <footer><AppIcon size={18} /> {brand} · Your work saves on this device and follows you to your other devices automatically.</footer></div>
  </div>;
}

// The editor and the conflict screen live outside My Counts. On the hosted server they get the same shell.
export function Framed({ active, children }: { active: string; children: ReactNode }) {
  const me = useMe();
  if (me === null || me === undefined && !hostedDevice()) return <>{children}</>;
  return <Shell me={me} role={me?.role ?? 'counter'} active={active} inner>{children}</Shell>;
}

const when = (at: number) => new Date(at).toLocaleString();
export function Profile({ me, signOut: signOutButton }: { me: Me | null | undefined; signOut: ReactNode }) {
  const [inventoryName, setInventoryName] = useState(me?.tenantName ?? me?.tenantId ?? 'My Inventory');
  const [savingName, setSavingName] = useState(false);
  const [nameMessage, setNameMessage] = useState('');
  useEffect(() => { setInventoryName(me?.tenantName ?? me?.tenantId ?? 'My Inventory'); }, [me?.tenantName, me?.tenantId]);
  async function saveInventoryName() {
    const value = inventoryName.trim();
    if (!value || value.length > 80) { setNameMessage('Enter a name of up to 80 characters.'); return; }
    setSavingName(true); setNameMessage('');
    try {
      const response = await fetch('/api/tenant/name', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantName: value }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'The inventory name could not be saved.');
      setInventoryName(result.tenantName);
      window.dispatchEvent(new CustomEvent('tenant-name-changed', { detail: result.tenantName }));
      setNameMessage('Inventory name saved.');
    } catch (error) { setNameMessage((error as Error).message); }
    finally { setSavingName(false); }
  }
  if (me === undefined) return <p role="status">Loading your profile…</p>;
  if (me === null) return <section className="page"><h1>Profile</h1><p>Your profile is available on the hosted site.</p>{signOutButton}</section>;
  const expires = me.signedInAt + me.sessionDays * 86_400_000;
  return <section aria-labelledby="profile" className="page"><h1 id="profile">Profile</h1>
    <div className="card profile-card"><span className="avatar xl" aria-hidden="true">{initials(me.userId)}</span>
      <div><h2>{me.userId}</h2><p className="muted">{me.email ?? '—'}</p><span className="role-chip">{roleLabel[me.role]}</span></div></div>
    <div className="card"><dl className="facts">
      <div><dt>Name</dt><dd>{me.userId}</dd></div>
      <div><dt>Email</dt><dd>{me.email ?? '—'}</dd></div>
      <div><dt>Role</dt><dd>{roleLabel[me.role]}</dd></div>
      <div><dt>Inventory</dt><dd>{me.tenantName || me.tenantId}</dd></div>
    </dl><p className="muted">Your Coordinator sets your role. A change applies at your next step.</p>
    {me.role === 'coordinator' && <form onSubmit={event => { event.preventDefault(); void saveInventoryName(); }}>
      <label htmlFor="inventory-name">Inventory name</label>
      <div className="row"><input id="inventory-name" value={inventoryName} maxLength={80} onChange={event => setInventoryName(event.target.value)} />
        <button type="submit" disabled={savingName}>{savingName ? 'Saving…' : 'Save name'}</button></div>
      {nameMessage && <p role="status">{nameMessage}</p>}
    </form>}</div>
    <div className="card"><h2>Sessions and devices</h2>
      <p className="muted">You stay signed in on this browser for {me.sessionDays} days, until {when(expires)}. Work saved on a device
        stays usable offline for up to 24 hours after it last reached the server.</p>
      <table><thead><tr><th scope="col">Signed in</th><th scope="col">This browser</th></tr></thead>
        <tbody>{me.sessions.map(session => <tr key={session.signedInAt}><td>{when(session.signedInAt)}</td>
          <td>{session.current ? 'Yes' : ''}</td></tr>)}</tbody></table></div>
    <div className="card"><h2>Sign out</h2><p className="muted">Signing out ends this browser's session. Work saved here is kept, locked, until you sign in again.</p>
      {signOutButton}</div>
  </section>;
}
