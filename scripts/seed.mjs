import { readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated H1 database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  await pool.query(await readFile(new URL('../db/001-stocktake.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/002-private-checkpoints.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/003-checkpoint-history.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/004-h1-integration.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/005-recovery-eligibility.sql', import.meta.url), 'utf8'));
  await pool.query(`
    INSERT INTO catalog_item (id, pack_size)
    VALUES ('training-cones', 12)
    ON CONFLICT (id) DO NOTHING
  `);
  await pool.query(`
    INSERT INTO stocktake_item
      (id, stocktake, shelf, item, expected_quantity, frozen_pack_size, catalog_item_id)
    SELECT 'fixture-item', 'Equipment room', 'Shelf A', 'Training cones', 30, pack_size, id
    FROM catalog_item WHERE id = 'training-cones'
    ON CONFLICT (id) DO UPDATE SET catalog_item_id = EXCLUDED.catalog_item_id
    WHERE stocktake_item.catalog_item_id IS NULL
  `);
  await pool.query(`
    INSERT INTO count_assignment (tenant_id, user_id, item_id)
    VALUES ('north', 'counter', 'fixture-item'),
           ('north', 'another-counter', 'fixture-item'),
           ('south', 'counter', 'fixture-item')
    ON CONFLICT DO NOTHING
  `);
  await pool.query(`
    INSERT INTO stocktake_item (id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
    VALUES ('fixture-second','Equipment room','Shelf B','Training bibs',10,1) ON CONFLICT DO NOTHING
  `);
  await pool.query(`
    INSERT INTO count_assignment(tenant_id,user_id,item_id)
    VALUES ('north','counter','fixture-second'),('north','another-counter','fixture-second')
    ON CONFLICT DO NOTHING
  `);
  await pool.query(await readFile(new URL('../db/006-recordings.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/007-conflicts.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/008-lifecycle.sql', import.meta.url), 'utf8'));
  await pool.query(`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by)
    VALUES ('north','Equipment room','another-counter','fixture-coordinator') ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO receipt_reader(tenant_id,actor,item_id)
    VALUES ('north','counter','fixture-item'),('south','counter','fixture-item'),
      ('north','another-counter','fixture-item'),('north','counter','fixture-second')
    ON CONFLICT DO NOTHING`);
} finally {
  await pool.end();
}
