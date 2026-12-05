import { coordinatorOf, slug } from './invites.mjs';

// Everyone in a tenant with what they do: their account state, their roles and the unfinished counts each
// role gives them. Used by the People page (grouped by role) and by the assign screen's pickers.
export async function peopleDirectory(pool, tenantId) {
  const { rows: people } = await pool.query(`
    SELECT a.user_id AS "userId", i.email, CASE WHEN a.enabled THEN 'joined' ELSE 'disabled' END AS state
      FROM production_account a LEFT JOIN production_invite i
        ON i.tenant_id=a.tenant_id AND i.user_id=a.user_id AND i.withdrawn_at IS NULL
      WHERE a.tenant_id=$1
    UNION ALL
    SELECT i.user_id, i.email, 'invited' FROM production_invite i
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

export function registerPeople(app, { pool, liveSession }) {
  const coordinator = coordinatorOf(pool, liveSession);
  // The assign screen's pickers: who can be given work. Coordinators only.
  app.get('/api/people', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    res.set('Cache-Control', 'no-store');
    if (!principal) return res.sendStatus(403);
    const { people } = await peopleDirectory(pool, principal.tenantId);
    res.json({ people: people.filter(person => person.state === 'joined')
      .map(({ userId, email, roles }) => ({ userId, email, roles })) });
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
