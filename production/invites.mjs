import express from 'express';
import { live } from '../dist/server/sessions.js';
import { transaction } from './config.mjs';
import { peopleDirectory } from './people.mjs';
import { lockCoordinatorAdministration, lockProductionIdentity, removeAccount } from './account-removal.mjs';

export const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const normalEmail = value => typeof value === 'string' && /^[^@\s]{1,64}@[^@\s]{1,255}$/.test(value.trim())
  ? value.trim().toLowerCase() : null;
export const escape = value => String(value).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// Account roles (owner decision, December 5, 2026, third): the role decides the interface and the pickers.
export const roles = ['counter', 'reviewer', 'resolver', 'coordinator'];
export const roleLabel = { counter: 'Counter', reviewer: 'Reviewer', resolver: 'Conflict resolver', coordinator: 'Coordinator' };

// Creates an open invite. Used by the admin CLI (first Coordinator) and the Coordinator's invite page.
export async function createInvite(db, { tenantId, email, userId, coordinator, role, invitedBy }) {
  const address = normalEmail(email);
  if (!address || !slug.test(userId ?? '')) throw new Error('Enter a valid email and a user ID of lower-case letters, digits and dashes');
  role ??= coordinator ? 'coordinator' : 'counter';
  if (!roles.includes(role)) throw new Error('Choose a role');
  coordinator = role === 'coordinator';
  const taken = await db.query(`SELECT 1 FROM production_account WHERE tenant_id=$1 AND user_id=$2
    UNION ALL SELECT 1 FROM production_account_retirement WHERE tenant_id=$1 AND user_id=$2
    UNION ALL SELECT 1 FROM production_invite WHERE tenant_id=$1 AND user_id=$2 AND withdrawn_at IS NULL AND email<>$3`,
  [tenantId, userId, address]);
  if (taken.rowCount) throw new Error('That user ID is already in use');
  const result = await db.query(`INSERT INTO production_invite (tenant_id,email,user_id,coordinator,invited_by,role)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id,email) DO UPDATE SET user_id=EXCLUDED.user_id,
    coordinator=EXCLUDED.coordinator, role=EXCLUDED.role, invited_by=EXCLUDED.invited_by, invited_at=now(), withdrawn_at=NULL
    WHERE production_invite.claimed_at IS NULL`, [tenantId, address, userId, Boolean(coordinator), invitedBy, role]);
  if (!result.rowCount) throw new Error('That email has already joined');
}

// Changes a person's role. It applies at their next request: every page and API reads it per request. The
// Coordinator role is kept in step with count_coordinator, which stays the authority for Coordinator actions.
export async function setRole(db, tenantId, userId, role) {
  if (!roles.includes(role)) throw new Error('Choose a role');
  const account = await db.query('UPDATE production_account SET role=$3 WHERE tenant_id=$1 AND user_id=$2', [tenantId, userId, role]);
  if (!account.rowCount) {
    const invite = await db.query(`UPDATE production_invite SET role=$3, coordinator=$4 WHERE tenant_id=$1 AND user_id=$2
      AND claimed_at IS NULL AND withdrawn_at IS NULL`, [tenantId, userId, role, role === 'coordinator']);
    if (!invite.rowCount) throw new Error('No such person in this tenant');
    return;
  }
  await db.query(`INSERT INTO count_coordinator (tenant_id,actor,enabled) VALUES ($1,$2,$3)
    ON CONFLICT (tenant_id,actor) DO UPDATE SET enabled=EXCLUDED.enabled`, [tenantId, userId, role === 'coordinator']);
}

// Disabling ends every live session of the account at once (revocation watermark) and blocks sign-in.
export async function disableAccount(db, tenantId, userId, endedBy = 'production-admin') {
  // Serialize disabling with OIDC's verified-identity lookup. Otherwise a login callback could
  // read the enabled mapping immediately before this update and mint a fresh session.
  const { rows: [account] } = await db.query(`SELECT issuer, subject FROM production_account
    WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE`, [tenantId, userId]);
  if (!account) throw new Error('No such account in this tenant');
  await lockProductionIdentity(db, account);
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

export function coordinatorWrite(pool, principal, work) {
  return transaction(pool, async db => {
    await lockCoordinatorAdministration(db, principal.tenantId);
    const grant = await db.query(`SELECT 1 FROM count_coordinator
      WHERE tenant_id=$1 AND actor=$2 AND enabled FOR SHARE`, [principal.tenantId, principal.userId]);
    if (!grant.rowCount || !await live(db, principal)) throw new Error('Sign in again to continue');
    return work(db);
  });
}

export function registerInvitePage(app, { pool, origin, liveSession, page }) {
  const coordinator = coordinatorOf(pool, liveSession);
  const button = (action, field, value, label, tone = '', permanent = false) => {
    const confirmation = permanent
      ? " onclick=\"return window.confirm('Permanently remove " + escape(value) + "? This ends all sessions. Existing saved private work and stocktake history will be retained. Reinvite with a new user ID.')\""
      : '';
    return '<form method="post" style="display:inline"><input type="hidden" name="action" value="' + action +
      '"><input type="hidden" name="' + field + '" value="' + escape(value) + '"><button type="submit"' +
      (tone ? ' class="' + tone + '"' : '') + confirmation + '>' + label + '</button></form>';
  };
  const action = (r, principal) => {
    if (!r.joined) return button('withdraw', 'email', r.email, 'Withdraw invite');
    if (r.user_id === principal.userId) return '';
    const access = r.enabled ? button('disable', 'userId', r.user_id, 'Disable', 'danger')
      : button('enable', 'userId', r.user_id, 'Re-enable');
    return access + ' ' + button('remove', 'userId', r.user_id, 'Remove permanently', 'danger', true);
  };
  async function render(res, principal, status = 200, notice = '') {
    const { people, counts } = await peopleDirectory(pool, principal.tenantId);
    const statusWord = { joined: 'Joined', invited: 'Invited', disabled: 'Disabled' };
    const taskForm = person => counts.length ? `<form method="get" action="/admin/assign" class="inline">
      <input type="hidden" name="person" value="${escape(person.userId)}">
      <select name="count" aria-label="Count for ${escape(person.userId)}">${counts.map(c =>
        `<option value="${escape(c.countId)}">${escape(c.name)}</option>`).join('')}</select>
      <button type="submit" class="secondary">Give a task</button></form>` : '<span class="muted">Set up a count first</span>';
    const roleWord = { counter: 'counting', reviewer: 'reviewing', resolver: 'resolving conflicts in' };
    const roleForm = (person, me) => person.userId === me.userId || person.state === 'disabled'
      ? escape(roleLabel[person.role] ?? person.role)
      : `<form method="post" class="inline"><input type="hidden" name="action" value="role"><input type="hidden" name="userId"
        value="${escape(person.userId)}"><select name="role" aria-label="Role of ${escape(person.userId)}">${roles.map(role =>
        `<option value="${role}"${role === person.role ? ' selected' : ''}>${roleLabel[role]}</option>`).join('')}</select>
        <button type="submit" class="secondary">Change</button></form>`;
    const row = (person, role) => `<tr><td><b>${escape(person.userId)}</b><div class="muted">${escape(person.email ?? '')}</div></td>
      <td>${person.work.filter(w => !role || w.role === role).map(w => `<span class="chip">${escape(roleWord[w.role] ?? '')} ${escape(w.name)}</span>`).join(' ')
        || '<span class="muted">No open task</span>'}</td>
      <td><span class="badge ${person.state}">${statusWord[person.state]}</span></td>
      <td>${roleForm(person, principal)}</td>
      <td class="actions">${person.state === 'joined' && person.role !== 'coordinator' ? taskForm(person) : ''} ${action({ email: person.email, user_id: person.userId,
        joined: person.state !== 'invited', enabled: person.state !== 'disabled' }, principal)}</td></tr>`;
    const group = (title, hint, members, role) => `<section class="card"><h2>${title} <span class="count">${members.length}</span></h2>
      <p class="muted">${hint}</p>${members.length ? `<div class="scroll"><table><thead><tr><th>Person</th><th>Open tasks</th><th>Status</th><th>Role</th><th></th></tr></thead>
      <tbody>${members.map(person => row(person, role)).join('')}</tbody></table></div>` : '<p class="muted">Nobody yet.</p>'}</section>`;
    const active = people.filter(person => person.state === 'joined');
    const has = role => active.filter(person => person.role === role);
    const roleOptions = selected => roles.map(role => `<option value="${role}"${role === selected ? ' selected' : ''}>${roleLabel[role]}</option>`).join('');
    page(res, status, `<h1>People and roles</h1>
      <p class="muted">Disable temporarily blocks sign-in. Remove permanently deletes the membership and anonymizes its invitation email. Saved private work and stocktake history are retained. Reinvite the same email with a new user ID.</p>
      ${notice ? `<p role="status">${escape(notice)}</p>` : ''}
      <section class="card"><h2>Invite a person</h2>
      <p class="muted">Enter the email of their Google account and choose their role. They join the first time they sign in with it.
        The role decides what they see; you still choose which counts they work on.</p>
      <form method="post" class="row">
        <label>Google account email <input name="email" type="email" required></label>
        <label>User ID <input name="userId" required pattern="[a-z0-9][a-z0-9-]{0,63}" placeholder="e.g. counter-1"></label>
        <label>Role <select name="role">${roleOptions('counter')}</select></label>
        <button type="submit">Invite</button>
      </form></section>
      ${group('Coordinators', 'Set up counts, manage people and the catalog, and see every report.', has('coordinator'))}
      ${group('Counters', 'Count the lines assigned to them.', has('counter'), 'counter')}
      ${group('Reviewers', 'Approve a submitted count or return it with a reason.', has('reviewer'), 'reviewer')}
      ${group('Conflict resolvers', 'Choose the right quantity when two counters disagree.', has('resolver'), 'resolver')}
      ${group('Invited, not joined yet', 'They have not signed in yet. You can withdraw the invite.', people.filter(person => person.state === 'invited'))}
      ${group('Disabled', 'They cannot sign in. Re-enable to let them back, or remove their membership permanently.', people.filter(person => person.state === 'disabled'))}`, 'people');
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
        await coordinatorWrite(pool, principal, db => createInvite(db, { tenantId: principal.tenantId, email,
          userId: userId?.trim(), role: roles.includes(req.body?.role) ? req.body.role : 'counter', invitedBy: principal.userId }));
        return await render(res, principal, 200, `Invited ${email.trim()}.`);
      }
      if (kind === 'role' && typeof userId === 'string') {
        if (userId === principal.userId) throw new Error('You cannot change your own role');
        await coordinatorWrite(pool, principal, db => setRole(db, principal.tenantId, userId, req.body?.role));
        return await render(res, principal, 200, `${userId} is now ${roleLabel[req.body.role]}. It applies at their next step.`);
      }
      if (kind === 'withdraw') {
        await coordinatorWrite(pool, principal, db => withdrawInvite(db, principal.tenantId, email));
        return await render(res, principal, 200, `Withdrew the invite for ${email}.`);
      }
      if ((kind === 'disable' || kind === 'enable') && typeof userId === 'string') {
        if (userId === principal.userId) throw new Error('You cannot disable your own account');
        await coordinatorWrite(pool, principal, db => kind === 'disable' ? disableAccount(db, principal.tenantId, userId, principal.userId)
          : enableAccount(db, principal.tenantId, userId));
        return await render(res, principal, 200, kind === 'disable' ? `${userId} is disabled and signed out everywhere.`
          : `${userId} can sign in again.`);
      }
      if (kind === 'remove' && typeof userId === 'string') {
        if (userId === principal.userId) throw new Error('You cannot remove your own account');
        const result = await coordinatorWrite(pool, principal, db => removeAccount(db, {
          tenantId: principal.tenantId, userId, removedBy: principal.userId,
        }));
        return await render(res, principal, 200, userId + ' was permanently removed. ' + result.sessionsEnded +
          ' session(s) ended; historical records and saved private work are retained. Reinvite them with a new user ID.');
      }
      await render(res, principal, 400, 'Unknown action.');
    } catch (error) {
      await render(res, principal, 400, error.code ? 'That invite could not be saved.' : error.message);
    }
  });
}
