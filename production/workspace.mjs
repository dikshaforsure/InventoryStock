import express from 'express';
import { transaction } from './config.mjs';
import { live } from '../dist/server/sessions.js';

// /api/workspace: cross-device resume. The client captures a screen's unfinished state on the device and
// syncs it here only when the user asks; another device lists it and resumes it. A sync based on an older
// version than the server's is a conflict: the client shows both and the user chooses.
const keyPattern = /^[\w:./-]{1,200}$/;
const row = r => ({ key: r.key, label: r.label, route: r.route, state: r.state, device: r.device, version: r.version,
  syncedAt: r.synced_at });

export function registerWorkspace(app, { pool, origin, liveSession }) {
  const signedIn = async (req, res) => {
    const principal = await liveSession(req).catch(() => null);
    if (!principal) res.set('Cache-Control', 'no-store').sendStatus(401);
    return principal;
  };
  app.get('/api/workspace', async (req, res) => {
    const principal = await signedIn(req, res);
    if (!principal) return;
    const { rows } = await pool.query(`SELECT * FROM production_workspace WHERE tenant_id=$1 AND user_id=$2
      ORDER BY synced_at DESC`, [principal.tenantId, principal.userId]);
    res.set('Cache-Control', 'no-store').json({ entries: rows.map(row) });
  });
  app.put('/api/workspace', express.json({ limit: '40kb' }), async (req, res) => {
    if (req.get('origin') !== origin.origin) return res.sendStatus(403);
    const principal = await signedIn(req, res);
    if (!principal) return;
    const { key, label, route, state, device, baseVersion, force } = req.body ?? {};
    if (!keyPattern.test(key ?? '') || typeof label !== 'string' || !label || label.length > 300 ||
        typeof route !== 'string' || !/^\/([^/]|$)/.test(route) || route.length > 300 || state === null ||
        typeof state !== 'object' || typeof device !== 'string' || !device || device.length > 80 ||
        !(baseVersion === null || Number.isInteger(baseVersion))) {
      return res.sendStatus(400);
    }
    const result = await transaction(pool, async db => {
      if (!await live(db, principal)) return { unauthorized: true };
      const { rows: [current] } = await db.query(`SELECT * FROM production_workspace WHERE tenant_id=$1 AND user_id=$2
        AND key=$3 FOR UPDATE`, [principal.tenantId, principal.userId, key]);
      if (current && current.version !== baseVersion && force !== true) return { conflict: row(current) };
      const { rows: [saved] } = await db.query(`INSERT INTO production_workspace
        (tenant_id,user_id,key,label,route,state,device,version) VALUES ($1,$2,$3,$4,$5,$6,$7,1)
        ON CONFLICT (tenant_id,user_id,key) DO UPDATE SET label=EXCLUDED.label, route=EXCLUDED.route, state=EXCLUDED.state,
        device=EXCLUDED.device, version=production_workspace.version+1, synced_at=now() RETURNING *`,
      [principal.tenantId, principal.userId, key, label, route, JSON.stringify(state), device]);
      return { saved: row(saved) };
    });
    res.set('Cache-Control', 'no-store');
    if (result.unauthorized) return res.sendStatus(401);
    if (result.conflict) return res.status(409).json({ current: result.conflict });
    res.json(result.saved);
  });
  app.delete('/api/workspace', async (req, res) => {
    if (req.get('origin') !== origin.origin) return res.sendStatus(403);
    const principal = await signedIn(req, res);
    if (!principal) return;
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    if (!keyPattern.test(key)) return res.sendStatus(400);
    const deleted = await transaction(pool, async db => {
      if (!await live(db, principal)) return false;
      await db.query('DELETE FROM production_workspace WHERE tenant_id=$1 AND user_id=$2 AND key=$3',
        [principal.tenantId, principal.userId, key]);
      return true;
    });
    if (!deleted) return res.set('Cache-Control', 'no-store').sendStatus(401);
    res.set('Cache-Control', 'no-store').sendStatus(204);
  });
}
