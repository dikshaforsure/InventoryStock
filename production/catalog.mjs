import express from 'express';
import { coordinatorWrite, coordinatorOf, escape, slug } from './invites.mjs';

const text = (value, max) => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= max && !/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(value);
const integer = (value, min) => Number.isInteger(value) && value >= min && value <= 2147483647;
const fields = ['id', 'name', 'shelf', 'packSize', 'onHand'];

// Adds or updates catalog items for a tenant. Counts already set up keep the values they copied.
// Used by the admin CLI, first-time setup and the Coordinator's catalog page.
export async function upsertCatalog(db, tenant, items) {
  if (!Array.isArray(items) || !items.length) throw new Error('Expected a nonempty catalog array');
  const ids = new Set();
  for (const [index, item] of items.entries()) {
    if (!item || Object.keys(item).length !== fields.length || !fields.every(key => Object.hasOwn(item, key)) ||
        typeof item.id !== 'string' || !slug.test(item.id) || ids.has(item.id) ||
        !text(item.name, 120) || !text(item.shelf, 120) || !integer(item.packSize, 1) || !integer(item.onHand, 0)) {
      throw new Error(`Invalid or duplicate catalog row ${index + 1}`);
    }
    ids.add(item.id);
  }
  // Acquire conflicting catalog row locks in a consistent order across imports.
  const sorted = [...items].sort((a, b) => a.id.localeCompare(b.id));
  for (const { id, name, shelf, packSize, onHand } of sorted) {
    const result = await db.query(`INSERT INTO catalog_item (id, local_code, tenant_id, name, shelf, pack_size, on_hand)
      VALUES ('catalog:' || gen_random_uuid(),$1,$2,$3,$4,$5,$6) ON CONFLICT (tenant_id,(coalesce(local_code,id))) DO UPDATE
      SET name=EXCLUDED.name, shelf=EXCLUDED.shelf, pack_size=EXCLUDED.pack_size, on_hand=EXCLUDED.on_hand
      WHERE catalog_item.tenant_id=EXCLUDED.tenant_id`, [id, tenant, name.trim(), shelf.trim(), packSize, onHand]);
    if (result.rowCount !== 1) throw new Error(`Catalog item could not be saved`);
  }
}

// Removes an item from new counts. Count setup offers only items with an on-hand quantity, so clearing it
// retires the item; counts already set up keep their copied values. Saving the item again restores it.
export async function removeCatalogItem(db, tenant, id) {
  const result = await db.query(`UPDATE catalog_item SET on_hand=NULL WHERE tenant_id=$1 AND coalesce(local_code,id)=$2 AND on_hand IS NOT NULL`,
    [tenant, id]);
  if (!result.rowCount) throw new Error('No such item in the catalog');
}

// One item per line: id, name, shelf, pack size, on hand. Blank lines and a header line are skipped.
export function parseCatalogLines(input) {
  const items = [];
  for (const [index, line] of String(input ?? '').split(/\r?\n/).entries()) {
    if (!line.trim() || (index === 0 && /^\s*id\s*,/i.test(line))) continue;
    const parts = line.split(',').map(part => part.trim());
    if (parts.length !== 5) throw new Error(`Line ${index + 1} needs 5 values separated by commas (no commas inside a value)`);
    const [id, name, shelf, packSize, onHand] = parts;
    const number = value => /^\d+$/.test(value) ? Number(value) : NaN;
    items.push({ id, name, shelf, packSize: number(packSize), onHand: number(onHand) });
  }
  if (!items.length) throw new Error('Enter at least one item');
  return items;
}

// /admin/catalog: a Coordinator adds or updates the items counts are set up from, without shell access.
export function registerCatalogPage(app, { pool, origin, liveSession, page }) {
  const coordinator = coordinatorOf(pool, liveSession);
  async function render(res, principal, status = 200, notice = '', draft = '') {
    const { rows: all } = await pool.query(`SELECT coalesce(local_code,id) AS id, name, shelf, pack_size, on_hand FROM catalog_item
      WHERE tenant_id=$1 AND name IS NOT NULL ORDER BY shelf, name, id`, [principal.tenantId]);
    const rows = all.filter(r => r.on_hand !== null);
    const removed = all.filter(r => r.on_hand === null);
    page(res, status, `<h1>Catalog <span class="count">${rows.length} items</span></h1>
      ${notice ? `<p role="status">${escape(notice)}</p>` : ''}
      <section class="card"><h2>Add or update items</h2>
      <p class="muted">Items here can be added to a new count. Counts already set up keep their values. Using an existing item ID updates that item.</p>
      <form method="post"><label for="lines">One item per line: item ID, name, shelf, pack size, on hand</label><br>
        <textarea id="lines" name="lines" rows="6" cols="70" required
          placeholder="demo-tape, Packing tape, Aisle 2, 12, 36">${escape(draft)}</textarea><br>
        <button type="submit">Save items</button>
      </form></section><section class="card"><h2>Items in stock</h2>
      <table><thead><tr><th>Item ID</th><th>Name</th><th>Shelf</th><th>Pack size</th><th>On hand</th><th></th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${escape(r.id)}</td><td>${escape(r.name)}</td><td>${escape(r.shelf ?? '')}</td>
        <td>${r.pack_size}</td><td>${r.on_hand}</td><td><form method="post" style="display:inline"><input type="hidden"
        name="action" value="remove"><input type="hidden" name="id" value="${escape(r.id)}"><button type="submit" class="secondary">Remove</button></form></td></tr>`).join('')}
      </tbody></table></section>
      ${removed.length ? `<section class="card"><h2>Removed items</h2><p>Not offered for new counts. To restore one, save its line again above.</p>
      <ul>${removed.map(r => `<li>${escape(r.id)} · ${escape(r.name)}</li>`).join('')}</ul></section>` : ''}`, 'catalog');
  }
  app.get('/admin/catalog', async (req, res) => {
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage the catalog. <a href="/login">Sign in</a></p>');
    await render(res, principal);
  });
  app.post('/admin/catalog', express.urlencoded({ extended: false, limit: '64kb' }), async (req, res) => {
    if (req.get('origin') !== origin.origin) return page(res, 403, '<p>Catalog changes must be made from this site.</p>');
    const principal = await coordinator(req).catch(() => null);
    if (!principal) return page(res, 403, '<p>Only a signed-in Coordinator can manage the catalog.</p>');
    const lines = typeof req.body?.lines === 'string' ? req.body.lines : '';
    if (req.body?.action === 'remove') {
      const id = typeof req.body.id === 'string' ? req.body.id : '';
      try {
        await coordinatorWrite(pool, principal, db => removeCatalogItem(db, principal.tenantId, id));
        return await render(res, principal, 200, `Removed ${id} from new counts.`);
      } catch (error) {
        return await render(res, principal, 400, error.code ? 'That item could not be removed.' : error.message);
      }
    }
    try {
      const items = parseCatalogLines(lines);
      await coordinatorWrite(pool, principal, db => upsertCatalog(db, principal.tenantId, items));
      await render(res, principal, 200, `Saved ${items.length} item${items.length === 1 ? '' : 's'}.`);
    } catch (error) {
      await render(res, principal, 400, error.code ? 'Those items could not be saved.' : error.message, lines);
    }
  });
}
