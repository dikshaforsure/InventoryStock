import { useEffect, useState, type ReactNode } from 'react';
import { recall, remember } from './offline';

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

type Link = [id: string, href: string, label: string];
const nav: Record<Role, [group: string, links: Link[]][]> = {
  coordinator: [['Work', [['dashboard', '/#/counts', 'Overview'], ['setup', '/#/setup', 'Set up a count'], ['reports', '/#/reports', 'Reports']]],
    ['Manage', [['people', '/admin/invites', 'People and roles'], ['catalog', '/admin/catalog', 'Catalog']]]],
  counter: [['Work', [['dashboard', '/#/counts', 'My lines']]]],
  reviewer: [['Work', [['dashboard', '/#/counts', 'Review queue']]]],
  resolver: [['Work', [['dashboard', '/#/counts', 'Open conflicts'], ['conflicts', '/', 'Resolve conflicts']]]],
};

export function Shell({ me, role, active, children, inner = false }: { me?: Me | null; role: Role; active: string; children: ReactNode; inner?: boolean }) {
  const groups: [string, Link[]][] = [...nav[role], ['You', [['profile', '/#/profile', 'Profile']]]];
  return <div className="shell">
    <header className="topbar"><a className="brand" href="/#/counts">{brand}<small>Stock counts</small></a>
      <span className="who">{me ? `${me.userId} · ` : ''}{roleLabel[role]}</span></header>
    <div className="layout"><aside className="sidebar"><nav aria-label="Sections">{groups.map(([group, links]) => <span key={group}>
      <span className="group">{group}</span>
      {links.map(([id, href, label]) => <a key={id} href={href} className={id === active ? 'active' : undefined}
        aria-current={id === active ? 'page' : undefined}>{label}</a>)}</span>)}</nav></aside>
    <div className="content">{inner ? <div className="framed">{children}</div> : <main>{children}</main>}
      <footer>{brand} · Your work saves on this device and follows you to your other devices automatically.</footer></div></div>
  </div>;
}

// The editor and the conflict screen live outside My Counts. On the hosted server they get the same shell.
export function Framed({ active, children }: { active: string; children: ReactNode }) {
  const me = useMe();
  if (!me) return <>{children}</>;
  return <Shell me={me} role={me.role} active={active} inner>{children}</Shell>;
}

const when = (at: number) => new Date(at).toLocaleString();
export function Profile({ me, signOut }: { me: Me | null | undefined; signOut: ReactNode }) {
  if (me === undefined) return <p role="status">Loading your profile…</p>;
  if (me === null) return <section className="page"><h1>Profile</h1><p>Your profile is available on the hosted site.</p>{signOut}</section>;
  const expires = me.signedInAt + me.sessionDays * 86_400_000;
  return <section aria-labelledby="profile" className="page"><h1 id="profile">Profile</h1>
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
      {signOut}</div>
  </section>;
}
