import express from 'express';
import { sessionKey } from '../dist/server/sessions.js';
import { coordinatorOf, coordinatorWrite, slug } from './invites.mjs';
import { sessionLifetimeMs } from './session.mjs';

// Everyone in a tenant with what they do: their account state, their roles and the unfinished counts each
// role gives them. Used by the People page (grouped by role) and by the assign screen's pickers.
export async function peopleDirectory(pool, tenantId) {
  const { rows: people } = await pool.query(`
    SELECT a.user_id AS "userId", i.email, CASE WHEN a.enabled THEN 'joined' ELSE 'disabled' END AS state, a.role
      FROM production_account a LEFT JOIN production_invite i
        ON i.tenant_id=a.tenant_id AND i.user_id=a.user_id AND i.withdrawn_at IS NULL
      WHERE a.tenant_id=$1
    UNION ALL
    SELECT i.user_id, i.email, 'invited', i.role FROM production_invite i
      WHERE i.tenant_id=$1 AND i.withdrawn_at IS NULL AND i.claimed_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM production_account a WHERE a.tenant_id=i.tenant_id AND a.user_id=i.user_id)
    ORDER BY 1`, [tenantId]);
  const { rows: roles } = await pool.query(`
    SELECT actor AS "userId", 'coordinator' AS role, NULL AS "countId", NULL AS name, NULL AS status
      FROM count_coordinator WHERE tenant_id=$1 AND enabled
    UNION
    SELECT a.user_id, 'counter', c.count_id, c.name, c.status FROM count_assignment a
      JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
      JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
      WHERE a.tenant_id=$1 AND a.assignment_active AND a.can_count
    UNION
    SELECT d.actor, 'reviewer', c.count_id, c.name, c.status FROM count_reviewer d JOIN shared_count c USING (tenant_id,count_id)
      WHERE d.tenant_id=$1 AND d.enabled
    UNION
    SELECT d.actor, 'resolver', c.count_id, c.name, c.status FROM conflict_resolver d JOIN shared_count c USING (tenant_id,count_id)
      WHERE d.tenant_id=$1 AND d.enabled`, [tenantId]);
  const { rows: counts } = await pool.query(`SELECT count_id AS "countId", coalesce(name, count_id) AS name, status
    FROM shared_count WHERE tenant_id=$1 AND status<>'approved' AND name IS NOT NULL ORDER BY name`, [tenantId]);
  return {
    counts,
    people: people.map(person => {
      const mine = roles.filter(entry => entry.userId === person.userId);
      return { ...person, roles: [...new Set(mine.map(entry => entry.role))],
        work: mine.filter(entry => entry.countId && entry.status !== 'approved')
          .map(({ role, countId, name, status }) => ({ role, countId, name: name ?? countId, status })) };
    }),
  };
}

export function registerPeople(app, { pool, liveSession, origin }) {
  const coordinator = coordinatorOf(pool, liveSession);
  // The assign screen's pickers: who can be given work. Coordinators only.
  app.get('/api/people', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    res.set('Cache-Control', 'no-store');
    if (!principal) return res.sendStatus(403);
    const { people } = await peopleDirectory(pool, principal.tenantId);
    res.json({ people: people.filter(person => person.state === 'joined')
      .map(({ userId, email, roles, role }) => ({ userId, email, roles, role })) });
  });
  // The signed-in person's profile: who they are, their role, and the sign-ins of this account that are still
  // live. The role is read on every request, so a change on People applies at the person's next step.
  app.get('/api/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const principal = await liveSession(req).catch(() => null);
    if (!principal) return res.sendStatus(401);
    try {
      const { tenantId, userId } = principal;
      const { rows: [me] } = await pool.query(`SELECT a.role, i.email, t.display_name AS "tenantName",
          EXISTS (SELECT 1 FROM count_coordinator c WHERE c.tenant_id=a.tenant_id AND c.actor=a.user_id AND c.enabled) AS coordinator
        FROM production_account a JOIN production_tenant t ON t.id=a.tenant_id LEFT JOIN production_invite i
          ON i.tenant_id=a.tenant_id AND i.user_id=a.user_id AND i.withdrawn_at IS NULL AND i.claimed_at IS NOT NULL
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND a.enabled`, [tenantId, userId]);
      if (!me) return res.sendStatus(401);
      const { rows: sessions } = await pool.query(`SELECT session_key AS key, authenticated_at AS "signedInAt" FROM auth_session
        WHERE tenant_id=$1 AND user_id=$2 AND ended_at IS NULL AND authenticated_at > $3
          AND authenticated_at > coalesce((SELECT revoked_through FROM session_revocation v WHERE v.tenant_id=$1 AND v.user_id=$2), 0)
        ORDER BY authenticated_at DESC LIMIT 20`, [tenantId, userId, Date.now() - sessionLifetimeMs]);
      const current = sessionKey(principal);
      res.json({ userId, tenantId, tenantName: me.tenantName || tenantId, email: me.email ?? null, role: me.coordinator ? 'coordinator' : me.role,
        sessionDays: sessionLifetimeMs / 86_400_000, signedInAt: principal.authenticatedAt,
        sessions: sessions.map(({ key, signedInAt }) => ({ signedInAt: Number(signedInAt), current: key === current })) });
    } catch {
      res.sendStatus(503);
    }
  });
  app.patch('/api/tenant/name', express.json({ limit: '1kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!origin || req.get('origin') !== origin.origin) return res.sendStatus(403);
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return res.sendStatus(403);
    const rawName = typeof req.body?.tenantName === 'string' ? req.body.tenantName.trim() : '';
    const tenantName = rawName && rawName.length <= 80 && !/[\\u0000-\\u001f\\u007f]/.test(rawName) ? rawName : null;
    if (!tenantName) return res.status(400).json({ error: 'Enter an inventory name of up to 80 characters.' });
    try {
      await coordinatorWrite(pool, principal, async db => {
        await db.query('UPDATE production_tenant SET display_name=$2 WHERE id=$1', [principal.tenantId, tenantName]);
      });
      return res.json({ tenantName });
    } catch {
      return res.sendStatus(503);
    }
  });
  // "Give a task" on the People page: open the count's assign screen with that person already chosen.
  app.get('/admin/assign', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return res.set('Cache-Control', 'no-store').redirect(303, '/admin/invites');
    const person = typeof req.query.person === 'string' && slug.test(req.query.person) ? req.query.person : '';
    const count = typeof req.query.count === 'string' && /^[\w-]{1,100}$/.test(req.query.count) ? req.query.count : '';
    if (!person || !count) return res.set('Cache-Control', 'no-store').redirect(303, '/admin/invites');
    res.set('Cache-Control', 'no-store').redirect(303, `/?person=${person}#/setup/${encodeURIComponent(count)}`);
  });
}
