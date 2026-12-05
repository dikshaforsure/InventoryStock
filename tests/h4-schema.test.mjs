// Database invariants of db/008-lifecycle.sql against a freshly seeded disposable database.
// Every mutation runs inside a transaction that is rolled back, so the database is left as seeded.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a freshly seeded disposable database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
after(() => pool.end());
const count = `tenant_id='north' AND count_id='Equipment room'`;

async function inRollback(work) {
  const db = await pool.connect();
  try { await db.query('BEGIN'); return await work(db); } finally { await db.query('ROLLBACK'); db.release(); }
}
const refused = (work, message) => inRollback(db => assert.rejects(work(db), { message }));

test('008 is additive and can be applied again without changing data', async () => {
  const before = (await pool.query('SELECT status,revision,is_open,cursor FROM shared_count ORDER BY tenant_id,count_id')).rows;
  await pool.query(await readFile(new URL('../db/008-lifecycle.sql', import.meta.url), 'utf8'));
  assert.deepEqual((await pool.query('SELECT status,revision,is_open,cursor FROM shared_count ORDER BY tenant_id,count_id')).rows, before);
  assert.ok(before.length > 0 && before.every(row => row.status === 'open' && row.revision === 1));
});

test('I7 baseline and pack size stay frozen when the catalog or the line is changed', async () => {
  await inRollback(async db => {
    await db.query(`UPDATE catalog_item SET pack_size=20 WHERE id='training-cones'`);
    const { rows } = await db.query(`SELECT expected_quantity,frozen_pack_size FROM stocktake_item WHERE id='fixture-item'`);
    assert.deepEqual(rows, [{ expected_quantity: 30, frozen_pack_size: 12 }]);
  });
  await refused(db => db.query(`UPDATE stocktake_item SET expected_quantity=31 WHERE id='fixture-item'`), /frozen/);
  await refused(db => db.query(`UPDATE stocktake_item SET frozen_pack_size=20 WHERE id='fixture-item'`), /frozen/);
  // Fields outside the baseline still change as before (H2 revision and closure fixtures).
  await inRollback(db => db.query(`UPDATE stocktake_item SET revision=2, stocktake_open=false WHERE id='fixture-item'`));
});

test('I4 the database accepts only legal transitions that advance the revision by one', async () => {
  await refused(db => db.query(`UPDATE shared_count SET status='approved',revision=2,is_open=false WHERE ${count}`), /Illegal count transition/);
  await refused(db => db.query(`UPDATE shared_count SET status='submitted',revision=3,is_open=false WHERE ${count}`), /by one/);
  await refused(db => db.query(`UPDATE shared_count SET revision=2 WHERE ${count}`), /only with a transition/);
  await refused(db => db.query(`UPDATE shared_count SET status='submitted',revision=2 WHERE ${count}`), /shared_count_h4_status/);
  await inRollback(async db => {
    await db.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await assert.rejects(db.query(`SAVEPOINT s; UPDATE shared_count SET status='returned',revision=3,is_open=true WHERE ${count}`),
      /shared_count_h4_status/);
    await db.query('ROLLBACK TO SAVEPOINT s');
    await db.query(`UPDATE shared_count SET status='returned',revision=3,is_open=true,return_reason='Recount shelf B' WHERE ${count}`);
    const { rows } = await db.query(`SELECT status,revision,is_open,invalidated_at IS NOT NULL AS fenced FROM shared_count WHERE ${count}`);
    assert.deepEqual(rows, [{ status: 'returned', revision: 3, is_open: true, fenced: true }]);
  });
  // H3 closure fixtures that toggle is_open without a transition keep working.
  await inRollback(db => db.query(`UPDATE shared_count SET is_open=false WHERE ${count}; UPDATE shared_count SET is_open=true,invalidated_at=NULL WHERE ${count}`));
});

test('I4 an approved count and its rows, observations and conflicts are immutable', async () => {
  await inRollback(async db => {
    await db.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await db.query(`UPDATE shared_count SET status='approved',revision=3 WHERE ${count}`);
    for (const [sql, message] of [
      [`UPDATE shared_count SET is_open=true WHERE ${count}`, /immutable/],
      [`UPDATE shared_count SET cursor=cursor+1 WHERE ${count}`, /immutable/],
      [`UPDATE shared_row SET quantity=1 WHERE tenant_id='north' AND item_id='fixture-item'`, /immutable/],
      [`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
        VALUES ('north','counter','x','fixture-item','{"quantity":1}',now())`, /immutable/],
      [`INSERT INTO count_conflict(tenant_id,item_id,version) VALUES ('north','fixture-item',2)`, /immutable/],
    ]) {
      await db.query('SAVEPOINT s');
      await assert.rejects(db.query(sql), { message });
      await db.query('ROLLBACK TO SAVEPOINT s');
    }
    // Another tenant's count is unaffected.
    await db.query(`UPDATE shared_row SET quantity=1 WHERE tenant_id='south' AND item_id='fixture-item'`);
  });
});

test('I4 an approved count gains no line, keeps its names, observations and audit', async () => {
  await inRollback(async db => {
    const event = async op => (await db.query(`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
      VALUES ('north','counter',$1,'fixture-item','{"quantity":1}',now()) RETURNING id`, [op])).rows[0].id;
    const [first, second] = [await event('a'), await event('b')];
    const { rows: [conflict] } = await db.query(`INSERT INTO count_conflict(tenant_id,item_id,version) VALUES ('north','fixture-item',1) RETURNING id`);
    await db.query('INSERT INTO conflict_observation VALUES ($1,$2)', [conflict.id, first]);
    await db.query(`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision)
      VALUES ('north','Equipment room','counter','submit-op','submit','open','submitted',2)`);
    await db.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await db.query(`UPDATE shared_count SET status='approved',revision=3 WHERE ${count}`);
    // The approval's own audit row, written after the status change as the Approve command does.
    await db.query(`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision)
      VALUES ('north','Equipment room','reviewer','approve-op','approve','submitted','approved',3)`);
    // A line outside any count, which an approved count must not take in.
    await db.query(`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
      VALUES ('loose-line','elsewhere','A','Loose',1,1)`);
    for (const [sql, message] of [
      [`INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('north','Equipment room','loose-line')`, /immutable/],
      [`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
        VALUES ('extra-line','Equipment room','A','Extra',1,1)`, /immutable/],
      [`UPDATE stocktake_item SET item='Renamed' WHERE id='fixture-item'`, /immutable/],
      [`UPDATE stocktake_item SET shelf='Z' WHERE id='fixture-item'`, /immutable/],
      [`DELETE FROM shared_row WHERE tenant_id='north' AND item_id='fixture-item'`, /immutable/],
      [`INSERT INTO conflict_observation VALUES ('${conflict.id}',${second})`, /immutable/],
      [`DELETE FROM conflict_observation WHERE conflict_id='${conflict.id}'`, /immutable/],
      [`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision)
        VALUES ('north','Equipment room','reviewer','again-op','approve','submitted','approved',3)`, /immutable/],
      [`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision,reason)
        VALUES ('north','Equipment room','reviewer','return-op','return','approved','returned',4,'x')`, /immutable/],
      [`UPDATE count_transition SET actor='someone' WHERE count_id='Equipment room'`, /append-only/],
      [`DELETE FROM count_transition WHERE count_id='Equipment room'`, /append-only/],
      ['TRUNCATE count_transition', /append-only/],
    ]) {
      await db.query('SAVEPOINT s');
      await assert.rejects(db.query(sql), { message });
      await db.query('ROLLBACK TO SAVEPOINT s');
    }
    const { rows } = await db.query(`SELECT kind,actor FROM count_transition WHERE count_id='Equipment room' ORDER BY id`);
    assert.deepEqual(rows, [{ kind: 'submit', actor: 'counter' }, { kind: 'approve', actor: 'reviewer' }]);
    // Another tenant's count still takes in lines.
    await db.query(`INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('south','Equipment room','loose-line')`);
  });
});

test('I4 re-running the migration and seed writes is a no-op on an approved count, and TRUNCATE is refused', async () => {
  // The backfills that re-run with 006 and 007, taken from the migration files themselves.
  const m006 = await readFile(new URL('../db/006-recordings.sql', import.meta.url), 'utf8');
  const m007 = await readFile(new URL('../db/007-conflicts.sql', import.meta.url), 'utf8');
  const backfills = [
    m006.match(/INSERT INTO shared_count\(tenant_id,count_id\)[\s\S]*?ON CONFLICT DO NOTHING;/)[0],
    m006.match(/INSERT INTO shared_row\(tenant_id,count_id,item_id,quantity\)[\s\S]*?ON CONFLICT DO NOTHING;/)[0],
    m007.match(/UPDATE shared_row r SET official_event=latest\.id[\s\S]*?;/)[0],
    // scripts/seed.mjs line upserts.
    `INSERT INTO stocktake_item (id, stocktake, shelf, item, expected_quantity, frozen_pack_size, catalog_item_id)
      SELECT 'fixture-item', 'Equipment room', 'Shelf A', 'Training cones', 30, pack_size, id
      FROM catalog_item WHERE id = 'training-cones'
      ON CONFLICT (id) DO UPDATE SET catalog_item_id = EXCLUDED.catalog_item_id WHERE stocktake_item.catalog_item_id IS NULL`,
    `INSERT INTO stocktake_item (id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
      VALUES ('fixture-second','Equipment room','Shelf B','Training bibs',10,1) ON CONFLICT DO NOTHING`,
    // Updates that change nothing.
    `UPDATE stocktake_item SET item=item WHERE id='fixture-item'`,
    `UPDATE shared_row SET quantity=quantity WHERE tenant_id='north' AND item_id='fixture-item'`,
  ];
  await inRollback(async db => {
    await db.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await db.query(`UPDATE shared_count SET status='approved',revision=3 WHERE ${count}`);
    const snapshot = () => db.query(`SELECT md5(string_agg(t::text, ',' ORDER BY t::text)) AS h FROM (
      SELECT row_to_json(r)::text AS t FROM shared_row r UNION ALL SELECT row_to_json(i)::text FROM stocktake_item i
      UNION ALL SELECT row_to_json(c)::text FROM shared_count c) x`).then(r => r.rows[0].h);
    const before = await snapshot();
    for (const sql of backfills) await db.query(sql);
    assert.equal(await snapshot(), before);
    for (const table of ['stocktake_item', 'shared_row', 'shared_count', 'record_event', 'count_conflict', 'conflict_observation']) {
      await db.query('SAVEPOINT s');
      // CASCADE from shared_count also reaches the audit, whose own guard may answer first.
      await assert.rejects(db.query(`TRUNCATE ${table} CASCADE`), /immutable|append-only/);
      await db.query('ROLLBACK TO SAVEPOINT s');
    }
  });
});

// Two sessions: B deletes a row and holds its transaction; A approves the count and inserts a row with
// the same key into it. A must be refused once B commits, never let through by B's vanishing row.
async function race(deleteInB, insertInA) {
  const [a, b] = [await pool.connect(), await pool.connect()];
  try {
    await b.query('BEGIN');
    await b.query(deleteInB);
    await a.query('BEGIN');
    await a.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await a.query(`UPDATE shared_count SET status='approved',revision=3 WHERE ${count}`);
    const { rows: [{ pid }] } = await a.query('SELECT pg_backend_pid() AS pid');
    const inserted = a.query(insertInA).then(() => 'inserted', error => error.message);
    for (let tries = 0; ; tries++) {
      const { rows: [state] } = await pool.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1', [pid]);
      if (state?.wait_event_type === 'Lock') break;
      if (tries > 400) throw new Error('session A never waited for session B');
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    await b.query('COMMIT');
    assert.match(await inserted, /immutable/);
  } finally {
    await a.query('ROLLBACK').catch(() => {});
    await b.query('ROLLBACK').catch(() => {});
    a.release(); b.release();
  }
}

test('I4 a concurrent delete cannot slip a line into an approved count', async () => {
  const { rows: [saved] } = await pool.query(`SELECT row_to_json(r) AS row FROM shared_row r WHERE tenant_id='north' AND item_id='fixture-second'`);
  try {
    await race(`DELETE FROM shared_row WHERE tenant_id='north' AND item_id='fixture-second'`,
      `INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('north','Equipment room','fixture-second')`);
  } finally {
    await pool.query('INSERT INTO shared_row SELECT * FROM json_populate_record(NULL::shared_row,$1) ON CONFLICT DO NOTHING', [saved.row]);
  }
  const { rows: [restored] } = await pool.query(`SELECT row_to_json(r) AS row FROM shared_row r WHERE tenant_id='north' AND item_id='fixture-second'`);
  assert.deepEqual(restored, saved);
});

test('I4 a concurrent delete cannot slip a new line under an approved count ID', async () => {
  await pool.query(`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
    VALUES ('race-line','elsewhere','A','Race',1,1)`);
  try {
    await race(`DELETE FROM stocktake_item WHERE id='race-line'`,
      `INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
        VALUES ('race-line','Equipment room','A','Race',1,1)`);
  } finally {
    await pool.query(`DELETE FROM stocktake_item WHERE id='race-line'`);
  }
});

test('I4 an update that compares equal but is stored differently is still a change', async () => {
  await inRollback(async db => {
    await db.query(`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
      VALUES ('north','counter','x','fixture-item','{"quantity":1}',now())`);
    await db.query(`UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE ${count}`);
    await db.query(`UPDATE shared_count SET status='approved',revision=3 WHERE ${count}`);
    await db.query(`UPDATE record_event SET observation=observation WHERE operation_id='x'`);
    await assert.rejects(db.query(`UPDATE record_event SET observation='{"quantity":1.0}' WHERE operation_id='x'`), /immutable/);
  });
});

test('I4 the count audit is append-only before approval too', async () => {
  await inRollback(async db => {
    await db.query(`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision)
      VALUES ('north','Equipment room','counter','submit-op','submit','open','submitted',2)`);
    for (const sql of [`UPDATE count_transition SET revision=5`, `DELETE FROM count_transition`]) {
      await db.query('SAVEPOINT s');
      await assert.rejects(db.query(sql), /append-only/);
      await db.query('ROLLBACK TO SAVEPOINT s');
    }
  });
});

test('I3 one receipt and one audited transition per command ID', async () => {
  await inRollback(async db => {
    const receipt = `INSERT INTO count_command(tenant_id,actor,operation_id,kind,count_id,fingerprint,outcome,available_until)
      VALUES ('north','counter','op','submit','Equipment room','f','{}',now())`;
    await db.query(receipt);
    await db.query('SAVEPOINT s');
    await assert.rejects(db.query(receipt), /count_command_pkey/);
    await db.query('ROLLBACK TO SAVEPOINT s');
    const audit = `INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision)
      VALUES ('north','Equipment room','counter','op','submit','open','submitted',1)`;
    await db.query(audit);
    await assert.rejects(db.query(audit), /count_transition_tenant_id_actor_operation_id_key/);
  });
});

test('Decision 4: roles exist only as seeded fixtures', async () => {
  const { rows } = await pool.query(`SELECT 'coordinator' AS role,tenant_id,actor FROM count_coordinator
    UNION ALL SELECT 'reviewer',tenant_id,actor FROM count_reviewer ORDER BY 1,2,3`);
  assert.deepEqual(rows, [{ role: 'coordinator', tenant_id: 'north', actor: 'h4-coordinator' },
    { role: 'coordinator', tenant_id: 'south', actor: 'h4-coordinator' }]);
});
