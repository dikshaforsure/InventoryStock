import { createHash, randomBytes } from 'node:crypto';
import express from 'express';
import { coordinatorWrite, coordinatorOf, escape, slug } from './invites.mjs';

// A one-time code, valid for 15 minutes, that qualifies the device redeeming it for offline work.
// Re-issuing a code for a label replaces that device: the earlier one becomes online-only.
export async function issueDeviceCode(db, tenantId, label) {
  if (!slug.test(label ?? '')) throw new Error('Enter a device name of lower-case letters, digits and dashes');
  const code = randomBytes(18).toString('base64url');
  const hash = createHash('sha256').update(code).digest('hex');
  await db.query(`INSERT INTO production_device (tenant_id,label,code_hash,code_expires_at)
    VALUES ($1,$2,$3,now() + interval '15 minutes') ON CONFLICT (tenant_id,label) DO UPDATE
    SET code_hash=EXCLUDED.code_hash, code_expires_at=EXCLUDED.code_expires_at, device_hash=NULL, enrolled_at=NULL, revoked_at=NULL`,
  [tenantId, label, hash]);
  return code;
}

export async function revokeDevice(db, tenantId, label) {
  const result = await db.query(`UPDATE production_device SET revoked_at=now() WHERE tenant_id=$1 AND label=$2
    AND revoked_at IS NULL`, [tenantId, label]);
  if (!result.rowCount) throw new Error('No such active device in this tenant');
}

// /admin/devices: a Coordinator qualifies a device for offline work without any shell or database access.
export function registerDevicePage(app, { pool, origin, liveSession, page }) {
  const coordinator = coordinatorOf(pool, liveSession);
  async function render(res, principal, status = 200, notice = '') {
    const { rows } = await pool.query(`SELECT label, enrolled_at, revoked_at, code_expires_at > now() AS pending
      FROM production_device WHERE tenant_id=$1 ORDER BY label`, [principal.tenantId]);
    const state = row => row.revoked_at ? 'Online-only (revoked)' : row.enrolled_at ? 'Qualified for offline work'
      : row.pending ? 'Link issued, not used yet' : 'Link expired';
    page(res, status, `<h1>Offline devices</h1>
      ${notice}
      <section class="card"><h2>What is this?</h2>
      <p>InventoryStocks works on any phone, tablet or laptop while it is online; nothing to set up. Use this page only for a device
      that must keep counting <b>without a connection</b> (for example a laptop in a warehouse with no signal). That device
      keeps working offline for up to 24 hours after sign-in, and its unsent counts are kept safe until it reconnects.</p>
      <p class="muted">How: name the device and create a link, then open the link on that device while signed in. The link works once, for 15 minutes.</p>
      <form method="post"><input type="hidden" name="action" value="issue">
        <label>Device name <input name="label" required pattern="[a-z0-9][a-z0-9-]{0,63}" placeholder="e.g. laptop-a"></label>
        <button type="submit">Create enrollment link</button>
      </form></section>
      <table><thead><tr><th>Device</th><th>Status</th><th></th></tr></thead><tbody>
      ${rows.map(row => `<tr><td>${escape(row.label)}</td><td>${state(row)}</td><td>${row.enrolled_at && !row.revoked_at
        ? `<form method="post"><input type="hidden" name="action" value="revoke"><input type="hidden" name="label"
          value="${escape(row.label)}"><button type="submit">Make online-only</button></form>` : ''}</td></tr>`).join('')}
      </tbody></table>`, 'devices');
  }
  app.get('/admin/devices', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage devices. <a href="/login">Sign in</a></p>');
    await render(res, principal);
  });
  app.post('/admin/devices', express.urlencoded({ extended: false, limit: '1kb' }), async (req, res) => {
    if (req.get('origin') !== origin.origin) return page(res, 403, '<p>Device changes must be made from this site.</p>');
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage devices.</p>');
    const label = req.body?.label?.trim();
    try {
      if (req.body?.action === 'issue') {
        const code = await coordinatorWrite(pool, principal, db => issueDeviceCode(db, principal.tenantId, label));
        const link = new URL(`/device/enroll?code=${code}`, origin).href;
        return render(res, principal, 200, `<p role="status">Open this link on <b>${escape(label)}</b> within 15 minutes,
          signed in to InventoryStocks:<br><a href="${escape(link)}">${escape(link)}</a></p>`);
      }
      if (req.body?.action === 'revoke') {
        await coordinatorWrite(pool, principal, db => revokeDevice(db, principal.tenantId, label));
        return render(res, principal, 200, `<p role="status">${escape(label)} is now online-only.</p>`);
      }
      return render(res, principal, 400, '<p role="status">Unknown action.</p>');
    } catch (error) {
      return render(res, principal, 400, `<p role="status">${escape(error.code ? 'That change could not be saved.' : error.message)}</p>`);
    }
  });
}
