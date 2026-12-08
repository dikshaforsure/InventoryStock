import express from 'express';
import { transaction } from './config.mjs';
import { live } from '../dist/server/sessions.js';

// /api/editor: one editor at a time for each of a user's screens (owner decision, December 6, 2026). A tab asks to
// hold a screen when it opens it and renews the hold every few seconds while open. A screen already held by another
// live tab (on any device) opens view-only; "Take ownership" moves the hold, and the previous tab becomes view-only.
// A hold not renewed for 2 minutes (tab closed, device asleep) lapses, so the next tab to ask gets it.
const keyPattern = /^[\w:./-]{1,200}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const lapse = "interval '120 seconds'";

export function registerEditor(app, { pool, origin, liveSession }) {
  const signedIn = async (req, res) => {
    if (req.get('origin') !== origin.origin) { res.sendStatus(403); return null; }
    const principal = await liveSession(req).catch(() => null);
    if (!principal) res.set('Cache-Control', 'no-store').sendStatus(401);
    return principal;
  };
  app.post('/api/editor', express.json({ limit: '2kb' }), async (req, res) => {
    const principal = await signedIn(req, res);
    if (!principal) return;
    const { key, holder, device, take = false } = req.body ?? {};
    if (!keyPattern.test(key ?? '') || !uuid.test(holder ?? '') || typeof device !== 'string' || !device || device.length > 80 ||
        typeof take !== 'boolean') return res.sendStatus(400);
    const result = await transaction(pool, async db => {
      if (!await live(db, principal)) return { unauthorized: true };
      const { rows: [current] } = await db.query(`SELECT holder, device, renewed_at > now() - ${lapse} AS live FROM production_editor
        WHERE tenant_id=$1 AND user_id=$2 AND key=$3 FOR UPDATE`, [principal.tenantId, principal.userId, key]);
      if (current && current.live && current.holder !== holder && !take) return { mode: 'viewer', device: current.device };
      await db.query(`INSERT INTO production_editor (tenant_id,user_id,key,holder,device) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (tenant_id,user_id,key) DO UPDATE SET holder=EXCLUDED.holder, device=EXCLUDED.device, renewed_at=now()`,
      [principal.tenantId, principal.userId, key, holder, device]);
      return { mode: 'editor', device };
    });
    if (result.unauthorized) return res.set('Cache-Control', 'no-store').sendStatus(401);
    res.set('Cache-Control', 'no-store').json(result);
  });
  // Closing the tab lets the screen go at once (only the holder's own release counts).
  app.delete('/api/editor', async (req, res) => {
    const principal = await signedIn(req, res);
    if (!principal) return;
    const key = typeof req.query.key === 'string' ? req.query.key : '';
    const holder = typeof req.query.holder === 'string' ? req.query.holder : '';
    if (!keyPattern.test(key) || !uuid.test(holder)) return res.sendStatus(400);
    const deleted = await transaction(pool, async db => {
      if (!await live(db, principal)) return false;
      await db.query('DELETE FROM production_editor WHERE tenant_id=$1 AND user_id=$2 AND key=$3 AND holder=$4',
        [principal.tenantId, principal.userId, key, holder]);
      return true;
    });
    if (!deleted) return res.set('Cache-Control', 'no-store').sendStatus(401);
    res.set('Cache-Control', 'no-store').sendStatus(204);
  });
}
