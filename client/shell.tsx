import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppIcon } from './icon';
import { recall, remember } from './offline';
import { signOut } from './session';

// Production pilot (owner decision, December 5, 2026, third): one shell for every screen, with the navigation of
// the signed-in person's account role. The role only shapes the interface; the server still authorizes every action.
export type Role = 'counter' | 'reviewer' | 'resolver' | 'coordinator';
export type Me = { userId: string; tenantId: string; email: string | null; role: Role; sessionDays: number; signedInAt: number;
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
export const hostedDevice = () => { try { return localStorage.getItem('spectov-hosted') === '1'; } catch { return false; } };

type Link = [id: string, href: string, label: string];
const nav: Record<Role, Link[]> = {
  coordinator: [['dashboard', '/#/counts', 'Overview'], ['setup', '/#/setup', 'New count'], ['reports', '/#/reports', 'Reports'],
    ['people', '/admin/invites', 'People'], ['catalog', '/admin/catalog', 'Catalog']],
  counter: [['dashboard', '/#/counts', 'My lines']],
  reviewer: [['dashboard', '/#/counts', 'Review queue']],
  // The conflict screen opens from Open conflicts, and only when there is something to resolve.
  resolver: [['dashboard', '/#/counts', 'Open conflicts']],
};
const initials = (name: string) => (name.match(/[a-z0-9]+/gi) ?? ['?']).slice(0, 2).map(part => part[0]).join('').toUpperCase();

// The round profile button at the right of the header, with the person's details and sign-out in its menu.
function ProfileMenu({ me, role }: { me?: Me | null; role: Role }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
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
        {me && <div><dt>Organisation</dt><dd>{me.tenantId}</dd></div>}
        {me && <div><dt>Signed in</dt><dd>{new Date(me.signedInAt).toLocaleDateString()} · {me.sessionDays} days</dd></div>}
      </dl>
      <a role="menuitem" href="/#/profile" onClick={() => setOpen(false)}>Profile and sessions</a>
      <button type="button" role="menuitem" className="menu-signout" disabled={leaving}
        onClick={() => { setLeaving(true); void signOut().catch(() => setLeaving(false)); }}>{leaving ? 'Signing out…' : 'Sign out'}</button>
    </div>}
  </div>;
}

export function Shell({ me, role, active: wanted, children, inner = false }: { me?: Me | null; role: Role; active: string; children: ReactNode; inner?: boolean }) {
  const active = nav[role].some(([id]) => id === wanted) ? wanted : 'dashboard';
  return <div className="shell v2">
    <header className="topbar">
      <a className="brand" href="/#/counts"><AppIcon size={34} /><span><b>{brand}</b><small>Stock counts <i>✦</i></small></span></a>
      <nav className="mainnav" aria-label="Sections" onClick={() => window.dispatchEvent(new Event('inventory-nav'))}>{nav[role].map(([id, href, label]) => <a key={id} href={href}
        className={id === active ? 'active' : undefined} aria-current={id === active ? 'page' : undefined}>{label}</a>)}</nav>
      <ProfileMenu me={me} role={role} />
    </header>
    <div className="content">{inner ? <div className="framed">{children}</div> : <main>{children}</main>}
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
      <div><dt>Organisation</dt><dd>{me.tenantId}</dd></div>
    </dl><p className="muted">Your Coordinator sets your role. A change applies at your next step.</p></div>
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
