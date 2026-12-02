import express from 'express';
import pg from 'pg';
import { fileURLToPath } from 'node:url';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const app = express();

app.get('/api/item', async (_request, response) => {
  const { rows } = await pool.query(`
    SELECT id, stocktake, shelf, item, expected_quantity, frozen_pack_size, official_quantity
    FROM stocktake_item WHERE id = $1
  `, ['fixture-item']);
  if (!rows[0]) {
    response.sendStatus(404);
    return;
  }
  response.json(rows[0]);
});

app.use(express.static(fileURLToPath(new URL('../client', import.meta.url))));
app.listen(Number(process.env.PORT ?? 4173), '127.0.0.1');
