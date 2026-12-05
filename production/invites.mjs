import express from 'express';
import { transaction } from './config.mjs';
import { peopleDirectory } from './people.mjs';

export const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const normalEmail = value => typeof value === 'string' && /^[^@\s]{1,64}@[^@\s]{1,255}$/.test(value.trim())
  ? value.trim().toLowerCase() : null;
export const escape = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Creates an open invite. Used by the admin CLI (first Coordinator) and the Coordinator's invite page.
export async function createInvite(db, { tenantId, email, userId, coordinator, invitedBy }) {
  const address = normalEmail(email);
  if (!address || !slug.test(userId ?? '')) throw new Error('Enter a valid email and a user ID of lower-case letters, digits and dashes');
  const taken = await db.query(`SELECT 1 FROM production_account WHERE tenant_id=$1 AND user_id=$2
    UNION ALL SELECT 1 FROM production_invite WHERE tenant_id=$1 AND user_id=$2 AND withdrawn_at IS NULL AND email<>$3`,
  [tenantId, userId, address]);
  if (taken.rowCount) throw new Error('That user ID is already in use');
  const result = await db.query(`INSERT INTO production_invite (tenant_id,email,user_id,coordinator,invited_by)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,email) DO UPDATE SET user_id=EXCLUDED.user_id,
    coordinator=EXCLUDED.coordinator, invited_by=EXCLUDED.invited_by, invited_at=now(), withdrawn_at=NULL
    WHERE production_invite.claimed_at IS NULL`, [tenantId, address, userId, Boolean(coordinator), invitedBy]);
  if (!result.rowCount) throw new Error('That email has already joined');
}

// Disabling ends every live session of the account at once (revocation watermark) and blocks sign-in.
export async function disableAccount(db, tenantId, userId, endedBy = 'production-admin') {
  const result = await db.query('UPDATE production_account SET enabled=false WHERE tenant_id=$1 AND user_id=$2', [tenantId, userId]);
  if (!result.rowCount) throw new Error('No such account in this tenant');
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [JSON.stringify(['session-user', tenantId, userId])]);
  const now = Date.now();
  await db.query(`INSERT INTO session_revocation (tenant_id, user_id, revoked_through) VALUES ($1,$2,$3)
    ON CONFLICT (tenant_id, user_id) DO UPDATE SET revoked_through=GREATEST(session_revocation.revoked_through, EXCLUDED.revoked_through)`,
  [tenantId, userId, now]);
  await db.query(`UPDATE auth_session SET ended_at=$3, end_reason='revoked', ended_by=$4
    WHERE tenant_id=$1 AND user_id=$2 AND ended_at IS NULL AND authenticated_at <= $3`, [tenantId, userId, now, endedBy]);
}

// Re-enabling allows sign-in again; sessions ended by the disable stay ended.
export async function enableAccount(db, tenantId, userId) {
  const result = await db.query('UPDATE production_account SET enabled=true WHERE tenant_id=$1 AND user_id=$2 AND NOT enabled',
    [tenantId, userId]);
  if (!result.rowCount) throw new Error('No such disabled account in this tenant');
}

// Withdraws an invite that has not been used yet.
export async function withdrawInvite(db, tenantId, email) {
  const result = await db.query(`UPDATE production_invite SET withdrawn_at=now() WHERE tenant_id=$1 AND email=$2
    AND claimed_at IS NULL AND withdrawn_at IS NULL`, [tenantId, normalEmail(email)]);
  if (!result.rowCount) throw new Error('No open invite for that email');
}

// Sign-in hook: the provider verified this email; claim its open invite and create the account, once.
export function inviteClaimer(pool) {
  return ({ issuer, subject, email }) => transaction(pool, async db => {
    const address = normalEmail(email);
    if (!address) return null;
    const { rows: [invite] } = await db.query(`UPDATE production_invite SET claimed_at=now()
      WHERE email=$1 AND claimed_at IS NULL AND withdrawn_at IS NULL
      RETURNING tenant_id AS "tenantId", user_id AS "userId", coordinator`, [address]);
    if (!invite) return null;
    const created = await db.query(`INSERT INTO production_account (tenant_id,user_id,issuer,subject)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [invite.tenantId, invite.userId, issuer, subject]);
    if (created.rowCount !== 1) throw new Error('Account conflict');
    if (invite.coordinator) {
      await db.query('INSERT INTO count_coordinator (tenant_id,actor) VALUES ($1,$2) ON CONFLICT DO NOTHING',
        [invite.tenantId, invite.userId]);
    }
    return { tenantId: invite.tenantId, userId: invite.userId };
  });
}

// /admin/invites: a plain page for Coordinators to invite people and see who has joined.
// The signed-in principal when it is an enabled Coordinator of its tenant, otherwise null.
export function coordinatorOf(pool, liveSession) {
  return async req => {
    const principal = await liveSession(req);
    if (!principal) return null;
    const { rowCount } = await pool.query('SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled',
      [principal.tenantId, principal.userId]);
    return rowCount ? principal : null;
  };
}

export function registerInvitePage(app, { pool, origin, liveSession, page }) {
  const coordinator = coordinatorOf(pool, liveSession);
  const button = (action, field, value, label, tone = '') => `<form method="post" style="display:inline"><input type="hidden"
    name="action" value="${action}"><input type="hidden" name="${field}" value="${escape(value)}"><button type="submit"${tone ? ` class="${tone}"` : ''}>${label}</button></form>`;
  const action = (r, principal) => !r.joined ? button('withdraw', 'email', r.email, 'Withdraw invite')
    : r.user_id === principal.userId ? '' : r.enabled ? button('disable', 'userId', r.user_id, 'Disable', 'danger')
    : button('enable', 'userId', r.user_id, 'Re-enable');
  async function render(res, principal, status = 200, notice = '') {
    const { people, counts } = await peopleDirectory(pool, principal.tenantId);
    const statusWord = { joined: 'Joined', invited: 'Invited', disabled: 'Disabled' };
    const taskForm = person => counts.length ? `<form method="get" action="/admin/assign" class="inline">
      <input type="hidden" name="person" value="${escape(person.userId)}">
      <select name="count" aria-label="Count for ${escape(person.userId)}">${counts.map(c =>
        `<option value="${escape(c.countId)}">${escape(c.name)}</option>`).join('')}</select>
      <button type="submit" class="secondary">Give a task</button></form>` : '<span class="muted">Set up a count first</span>';
    const roleWord = { counter: 'counting', reviewer: 'reviewing', resolver: 'resolving conflicts in' };
    const row = (person, role) => `<tr><td><b>${escape(person.userId)}</b><div class="muted">${escape(person.email ?? '')}</div></td>
      <td>${person.work.filter(w => !role || w.role === role).map(w => `<span class="chip">${escape(roleWord[w.role] ?? '')} ${escape(w.name)}</span>`).join(' ')
        || '<span class="muted">No open task</span>'}</td>
      <td><span class="badge ${person.state}">${statusWord[person.state]}</span></td>
      <td class="actions">${person.state === 'joined' ? taskForm(person) : ''} ${action({ email: person.email, user_id: person.userId,
        joined: person.state !== 'invited', enabled: person.state !== 'disabled' }, principal)}</td></tr>`;
    const group = (title, hint, members, role) => `<section class="card"><h2>${title} <span class="count">${members.length}</span></h2>
      <p class="muted">${hint}</p>${members.length ? `<table><thead><tr><th>Person</th><th>Open tasks</th><th>Status</th><th></th></tr></thead>
      <tbody>${members.map(person => row(person, role)).join('')}</tbody></table>` : '<p class="muted">Nobody yet.</p>'}</section>`;
    const active = people.filter(person => person.state === 'joined');
    const has = role => active.filter(person => person.roles.includes(role));
    page(res, status, `<h1>People</h1>
      ${notice ? `<p role="status">${escape(notice)}</p>` : ''}
      <section class="card"><h2>Invite a person</h2>
      <p class="muted">Enter the email of their Google account. They join the first time they sign in with it; then give them a task below.</p>
      <form method="post" class="row">
        <label>Google account email <input name="email" type="email" required></label>
        <label>User ID <input name="userId" required pattern="[a-z0-9][a-z0-9-]{0,63}" placeholder="e.g. counter-1"></label>
        <label class="check"><input name="coordinator" type="checkbox" value="1"> Coordinator</label>
        <button type="submit">Invite</button>
      </form></section>
      ${group('Coordinators', 'Set up counts, manage people and the catalog, and see every report.', has('coordinator'))}
      ${group('Counters', 'Count the lines assigned to them.', has('counter'), 'counter')}
      ${group('Reviewers', 'Approve a submitted count or return it with a reason.', has('reviewer'), 'reviewer')}
      ${group('Conflict resolvers', 'Choose the right quantity when two counters disagree.', has('resolver'), 'resolver')}
      ${group('Joined, no task yet', 'Give them a task to get started.', active.filter(person => !person.roles.length))}
      ${group('Invited, not joined yet', 'They have not signed in yet. You can withdraw the invite.', people.filter(person => person.state === 'invited'))}
      ${group('Disabled', 'They cannot sign in. Re-enable to let them back.', people.filter(person => person.state === 'disabled'))}`, 'people');
  }
  app.get('/admin/invites', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage people. <a href="/login">Sign in</a></p>');
    await render(res, principal);
  });
  app.post('/admin/invites', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
    if (req.get('origin') !== origin.origin) return page(res, 403, '<p>Invites must be sent from this site.</p>');
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage people.</p>');
    const { action: kind = 'invite', email, userId } = req.body ?? {};
    try {
      if (kind === 'invite') {
        await transaction(pool, db => createInvite(db, { tenantId: principal.tenantId, email,
          userId: userId?.trim(), coordinator: req.body?.coordinator === '1', invitedBy: principal.userId }));
        return await render(res, principal, 200, `Invited ${email.trim()}.`);
      }
      if (kind === 'withdraw') {
        await transaction(pool, db => withdrawInvite(db, principal.tenantId, email));
        return await render(res, principal, 200, `Withdrew the invite for ${email}.`);
      }
      if ((kind === 'disable' || kind === 'enable') && typeof userId === 'string') {
        if (userId === principal.userId) throw new Error('You cannot disable your own account');
        await transaction(pool, db => kind === 'disable' ? disableAccount(db, principal.tenantId, userId, principal.userId)
          : enableAccount(db, principal.tenantId, userId));
        return await render(res, principal, 200, kind === 'disable' ? `${userId} is disabled and signed out everywhere.`
          : `${userId} can sign in again.`);
      }
      await render(res, principal, 400, 'Unknown action.');
    } catch (error) {
      await render(res, principal, 400, error.code ? 'That invite could not be saved.' : error.message);
    }
  });
}
