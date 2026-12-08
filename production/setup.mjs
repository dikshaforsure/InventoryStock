// The tenant insert is the one-time bootstrap marker. Existing inventories are
// operator-owned, including any catalog edits, retired items or withdrawn invites.
import { readFile } from 'node:fs/promises';
import { database, required, transaction } from './config.mjs';
import { upsertCatalog } from './catalog.mjs';
import { createInvite } from './invites.mjs';

if (process.env.PILOT_TENANT || process.env.PILOT_COORDINATOR_EMAIL) {
  const tenantId = required('PILOT_TENANT');
  const pool = await database();
  try {
    await transaction(pool, async db => {
      const inserted = await db.query('INSERT INTO production_tenant(id, display_name) VALUES ($1,$2) ON CONFLICT DO NOTHING', [tenantId, 'My Inventory']);
      if (!inserted.rowCount) return;
      await createInvite(db, { tenantId, email: required('PILOT_COORDINATOR_EMAIL'),
        userId: process.env.PILOT_COORDINATOR_ID ?? 'coordinator', coordinator: true, invitedBy: 'production-admin' });
      const source = process.env.PILOT_CATALOG ?? new URL('./demo-catalog.json', import.meta.url);
      await upsertCatalog(db, tenantId, JSON.parse(await readFile(source, 'utf8')));
    });
  } finally { await pool.end(); }
}
