import { readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated H1 database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  await pool.query(await readFile(new URL('../db/001-stocktake.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/002-private-checkpoints.sql', import.meta.url), 'utf8'));
  await pool.query(await readFile(new URL('../db/003-checkpoint-history.sql', import.meta.url), 'utf8'));
  await pool.query(`
    INSERT INTO stocktake_item
      (id, stocktake, shelf, item, expected_quantity, frozen_pack_size)
    VALUES ('fixture-item', 'Equipment room', 'Shelf A', 'Training cones', 30, 12)
    ON CONFLICT (id) DO NOTHING
  `);
  await pool.query(`
    INSERT INTO count_assignment (tenant_id, user_id, item_id)
    VALUES ('north', 'counter', 'fixture-item'),
           ('north', 'another-counter', 'fixture-item'),
           ('south', 'counter', 'fixture-item')
    ON CONFLICT DO NOTHING
  `);
} finally {
  await pool.end();
}
