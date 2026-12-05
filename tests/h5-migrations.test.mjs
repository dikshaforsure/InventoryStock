// H5-02 slice 4 · AC-10, NFR-03 · server migrations 001-011 over data at the accepted H4 state (1bbecad), folding in N-6.
// Each case builds its own database state in a new, uniquely named schema of the disposable test database, through a
// connection whose search_path is that schema alone, so the seeded public schema is never read or changed. Nothing is
// dropped or deleted: the schemas are left in the disposable database.
// The H4 state: db/001-008 (unchanged since 1bbecad) and the 1bbecad seed statements, then H4 data written as the H4
// server writes it: recordings, official rows, transitions with their audit, a delegated Reviewer, and one approved
// count with no audit row (approved before the audit existed). Migrations are applied as the seed applies them.
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { after, test } from 'node:test';
import pg from 'pg';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a freshly seeded disposable database');
const admin = new pg.Pool({ connectionString: process.env.DATABASE_URL });
after(() => admin.end());
const migration = name => readFile(new URL('../db/' + name, import.meta.url), 'utf8');
const files = ['001-stocktake.sql', '002-private-checkpoints.sql', '003-checkpoint-history.sql', '004-h1-integration.sql',
  '005-recovery-eligibility.sql', '006-recordings.sql', '007-conflicts.sql', '008-lifecycle.sql', '009-sessions.sql',
  '010-report-snapshots.sql', '011-delegations.sql'];
let made = 0;

// A connection confined to a new schema.
async function schema() {
  const name = `h5mig_${process.pid}_${Date.now()}_${made++}`;
  await admin.query(`CREATE SCHEMA ${name}`);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${name}` });
  await client.connect();
  return { name, client };
}

// db/001-008 and the seed statements of 1bbecad, in its order.
async function h4State(db) {
  for (const file of files.slice(0, 5)) await db.query(await migration(file));
  await db.query(`INSERT INTO catalog_item (id, pack_size) VALUES ('training-cones', 12) ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO stocktake_item (id, stocktake, shelf, item, expected_quantity, frozen_pack_size, catalog_item_id)
    SELECT 'fixture-item', 'Equipment room', 'Shelf A', 'Training cones', 30, pack_size, id FROM catalog_item WHERE id = 'training-cones'
    ON CONFLICT (id) DO UPDATE SET catalog_item_id = EXCLUDED.catalog_item_id WHERE stocktake_item.catalog_item_id IS NULL`);
  await db.query(`INSERT INTO count_assignment (tenant_id, user_id, item_id) VALUES ('north', 'counter', 'fixture-item'),
    ('north', 'another-counter', 'fixture-item'), ('south', 'counter', 'fixture-item') ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO stocktake_item (id,stocktake,shelf,item,expected_quantity,frozen_pack_size)
    VALUES ('fixture-second','Equipment room','Shelf B','Training bibs',10,1) ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO count_assignment(tenant_id,user_id,item_id)
    VALUES ('north','counter','fixture-second'),('north','another-counter','fixture-second') ON CONFLICT DO NOTHING`);
  for (const file of files.slice(5, 8)) await db.query(await migration(file));
  await db.query(`INSERT INTO count_coordinator(tenant_id,actor) VALUES ('north','h4-coordinator'),('south','h4-coordinator')
    ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO catalog_item(id,pack_size,tenant_id,name,shelf,on_hand) VALUES
    ('north-cones',12,'north','Training cones','Shelf A',30),('north-bibs',1,'north','Training bibs','Shelf B',10),
    ('north-balls',6,'north','Match balls','Shelf C',24),('south-mats',4,'south','Floor mats','Shelf A',8) ON CONFLICT (id) DO NOTHING`);
  await db.query(`INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by)
    VALUES ('north','Equipment room','another-counter','fixture-coordinator') ON CONFLICT DO NOTHING`);
  await db.query(`INSERT INTO receipt_reader(tenant_id,actor,item_id) VALUES ('north','counter','fixture-item'),
    ('south','counter','fixture-item'),('north','another-counter','fixture-item'),('north','counter','fixture-second') ON CONFLICT DO NOTHING`);
  await h4Data(db);
}

// One recording that becomes the official quantity, as server/recordings.ts writes it.
async function record(db, tenant, count, item, actor, quantity, reason) {
  const observation = { itemId: item, baseRevision: 1, mode: 'units', cartons: '', loose: String(quantity), reason, quantity };
  const { rows: [event] } = await db.query(`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
    VALUES ($1,$2,$3,$4,$5,clock_timestamp()) RETURNING id`, [tenant, actor, `op-${tenant}-${item}`, item, observation]);
  await db.query(`UPDATE shared_row SET quantity=$3, version_offset=version_offset+1, official_event=$4 WHERE tenant_id=$1 AND item_id=$2`,
    [tenant, item, quantity, event.id]);
  const { rows: [head] } = await db.query('UPDATE shared_count SET cursor=cursor+1 WHERE tenant_id=$1 AND count_id=$2 RETURNING cursor', [tenant, count]);
  await db.query('INSERT INTO count_change VALUES ($1,$2,$3,$4,$5)', [tenant, count, head.cursor, item,
    { itemId: item, revision: 2, quantity }]);
}
async function move(db, tenant, count, kind, to, revision, { actor, reason = null, audit = true } = {}) {
  await db.query(`UPDATE shared_count SET status=$3, revision=$4, is_open=$5, return_reason=$6 WHERE tenant_id=$1 AND count_id=$2`,
    [tenant, count, to, revision, to === 'returned', reason]);
  if (audit) await db.query(`INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision,reason)
    VALUES ($1,$2,$3,$4,$5,(SELECT CASE $5 WHEN 'submit' THEN 'open' ELSE 'submitted' END),$6,$7,$8)`,
    [tenant, count, actor, `op-${kind}-${tenant}-${count}`, kind, to, revision, reason]);
}
async function h4Data(db) {
  // North "Equipment room": recorded, submitted by its counter, approved by a delegated Reviewer.
  await record(db, 'north', 'Equipment room', 'fixture-item', 'counter', 28, 'Two lent out');
  await record(db, 'north', 'Equipment room', 'fixture-second', 'counter', 10, null);
  await db.query(`INSERT INTO count_reviewer(tenant_id,count_id,actor,delegated_by) VALUES ('north','Equipment room','h4-reviewer','h4-coordinator')`);
  await move(db, 'north', 'Equipment room', 'submit', 'submitted', 2, { actor: 'counter' });
  await move(db, 'north', 'Equipment room', 'approve', 'approved', 3, { actor: 'h4-reviewer' });
  // South "Equipment room": the same count name and line in another tenant, with its own quantity, approved with no
  // audit row. Its snapshot must come from south's rows only.
  await record(db, 'south', 'Equipment room', 'fixture-item', 'counter', 31, 'Found one');
  await move(db, 'south', 'Equipment room', 'submit', 'submitted', 2, { audit: false });
  await move(db, 'south', 'Equipment room', 'approve', 'approved', 3, { audit: false });
  // An open H4 count with a recorded line, and a returned one: neither gets a snapshot.
  for (const [count, status] of [['h4-open', 'open'], ['h4-returned', 'returned']]) {
    const item = count + '/north-balls';
    await db.query(`INSERT INTO shared_count(tenant_id,count_id,name,created_by) VALUES ('north',$1,$2,'h4-coordinator')`, [count, 'H4 ' + status]);
    await db.query(`INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size,catalog_item_id)
      VALUES ($1,$2,'Shelf C','Match balls',24,6,'north-balls')`, [item, count]);
    await db.query(`INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ('north',$1,$2)`, [count, item]);
    await db.query(`INSERT INTO count_assignment(tenant_id,user_id,item_id) VALUES ('north','h4-counter',$1)`, [item]);
    await record(db, 'north', count, item, 'h4-counter', 24, null);
    if (status === 'returned') {
      await move(db, 'north', count, 'submit', 'submitted', 2, { actor: 'h4-counter' });
      await move(db, 'north', count, 'return', 'returned', 3, { actor: 'h4-reviewer', reason: 'Recount the balls' });
    }
  }
}

// Every table's rows, and the schema's objects, as comparable digests.
async function rowsOf(db, name) {
  const { rows: tables } = await db.query(`SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename`, [name]);
  const result = {};
  for (const { tablename } of tables) {
    result[tablename] = (await db.query(`SELECT md5(coalesce(string_agg(t::text, E'\\n' ORDER BY t::text), '')) AS h,
      count(*)::int AS n FROM ${tablename} t`)).rows[0];
  }
  return result;
}
async function objectsOf(db, name) {
  const { rows } = await db.query(`SELECT x FROM (
      SELECT 'rel ' || c.relname || ' ' || c.relkind::text FROM pg_class c WHERE c.relnamespace = $1::regnamespace
      UNION ALL SELECT 'col ' || c.relname || '.' || a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || ' ' || a.attnotnull
        || ' ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '')
        FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE c.relnamespace = $1::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
      UNION ALL SELECT 'con ' || conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) FROM pg_constraint
        WHERE connamespace = $1::regnamespace
      UNION ALL SELECT 'fn ' || p.proname || ' ' || md5(pg_get_functiondef(p.oid)) FROM pg_proc p WHERE p.pronamespace = $1::regnamespace
      UNION ALL SELECT 'trg ' || pg_get_triggerdef(t.oid) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE c.relnamespace = $1::regnamespace AND NOT t.tgisinternal
      UNION ALL SELECT 'idx ' || pg_get_indexdef(i.indexrelid) FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
        WHERE c.relnamespace = $1::regnamespace
      UNION ALL SELECT 'view ' || c.relname || ' ' || md5(pg_get_viewdef(c.oid)) FROM pg_class c
        WHERE c.relnamespace = $1::regnamespace AND c.relkind = 'v'
    ) s(x) ORDER BY x`, [name]);
  return rows.map(row => row.x);
}
// Rows of the tables that existed before a migration, keyed by table.
const keep = (rows, before) => Object.fromEntries(Object.keys(before).map(table => [table, rows[table]]));

// Send a migration up to, but not including, its final COMMIT; then lose the connection.
async function interrupted(name, file) {
  const text = await migration(file);
  const open = text.replace(/COMMIT;\s*$/, '');
  assert.notEqual(open, text, file + ' ends with COMMIT');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, options: `-c search_path=${name}` });
  await client.connect();
  client.on('error', () => {});
  const { rows: [{ pid }] } = await client.query('SELECT pg_backend_pid() AS pid');
  // Whatever happens below, the connection is closed, so a failing migration cannot keep the test process alive.
  try {
    await client.query(open);
    assert.equal((await client.query('SELECT 1 AS one')).rows[0].one, 1);
    const { rows: [{ state }] } = await admin.query('SELECT state FROM pg_stat_activity WHERE pid=$1', [pid]);
    assert.equal(state, 'idle in transaction', file + ' is still uncommitted');
    assert.equal((await admin.query('SELECT pg_terminate_backend($1) AS done', [pid])).rows[0].done, true);
  } finally {
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    await client.end().catch(() => {});
    for (let i = 0; i < 50 && (await admin.query('SELECT 1 FROM pg_stat_activity WHERE pid=$1', [pid])).rowCount; i++) {
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
}

const northLines = [
  { item_id: 'fixture-item', shelf: 'Shelf A', item: 'Training cones', expected: 30, pack_size: 12, official: 28, reason: 'Two lent out', recorded_by: 'counter' },
  { item_id: 'fixture-second', shelf: 'Shelf B', item: 'Training bibs', expected: 10, pack_size: 1, official: 10, reason: null, recorded_by: 'counter' },
];
const southLines = [
  { item_id: 'fixture-item', shelf: 'Shelf A', item: 'Training cones', expected: 30, pack_size: 12, official: 31, reason: 'Found one', recorded_by: 'counter' },
];

test('H5-02 slice 4: migrations 009-011 over H4 data keep every row, and 010 backfills one snapshot per tenant from its own rows (N-6)', async () => {
  const { name, client: db } = await schema();
  try {
    await h4State(db);
    const before = await rowsOf(db, name);
    assert.ok(before.record_event.n === 5 && before.count_transition.n === 4, 'the H4 data is in place');
    for (const file of files) await db.query(await migration(file));
    const migrated = await rowsOf(db, name);
    assert.deepEqual(keep(migrated, before), before, 'no H4 row is changed or removed');

    // N-6: one snapshot for each approved count, per tenant, from that tenant's rows, sealed and intact.
    const { rows: reports } = await db.query(`SELECT tenant_id, count_id, name, revision, approved_by, approve_operation, line_count,
      lines_digest = approved_lines_digest(tenant_id, count_id) AS intact FROM approved_report ORDER BY tenant_id, count_id`);
    assert.deepEqual(reports, [
      { tenant_id: 'north', count_id: 'Equipment room', name: 'Equipment room', revision: 3, approved_by: 'h4-reviewer',
        approve_operation: 'op-approve-north-Equipment room', line_count: 2, intact: true },
      { tenant_id: 'south', count_id: 'Equipment room', name: 'Equipment room', revision: 3, approved_by: null,
        approve_operation: null, line_count: 1, intact: true },
    ]);
    const lines = async tenant => (await db.query(`SELECT item_id, shelf, item, expected, pack_size, official, reason, recorded_by
      FROM approved_report_line WHERE tenant_id=$1 ORDER BY item_id`, [tenant])).rows;
    assert.deepEqual(await lines('north'), northLines);
    assert.deepEqual(await lines('south'), southLines);
    // The approved time is the audit's for north, and the migration's for the count with no audit row.
    const { rows: [north] } = await db.query(`SELECT r.approved_at = t.at AS same FROM approved_report r JOIN count_transition t
      ON t.tenant_id=r.tenant_id AND t.count_id=r.count_id AND t.to_status='approved' WHERE r.tenant_id='north'`);
    assert.equal(north.same, true);
    // 011: the existing delegations, once each, attributed to their recorded delegator.
    const { rows: delegations } = await db.query(`SELECT tenant_id, count_id, role, actor, enabled, source, changed_by, operation_id
      FROM delegation_event ORDER BY id`);
    assert.deepEqual(delegations, [
      { tenant_id: 'north', count_id: 'Equipment room', role: 'reviewer', actor: 'h4-reviewer', enabled: true, source: 'seed',
        changed_by: 'h4-coordinator', operation_id: null },
      { tenant_id: 'north', count_id: 'Equipment room', role: 'resolver', actor: 'another-counter', enabled: true, source: 'seed',
        changed_by: 'fixture-coordinator', operation_id: null },
    ]);
    // The migrated snapshot is write-once.
    await assert.rejects(db.query(`UPDATE approved_report_line SET official=0 WHERE tenant_id='south'`), /immutable/);

    // Applying 001-011 again changes no row and no object.
    const objects = await objectsOf(db, name);
    for (const file of files) await db.query(await migration(file));
    assert.deepEqual(await rowsOf(db, name), migrated, 're-running 001-011 is a no-op on data');
    assert.deepEqual(await objectsOf(db, name), objects, 're-running 001-011 is a no-op on the schema');
  } finally { await db.end(); }
});

test('H5-02 slice 4: an interruption before 010 or 011 commits leaves nothing partial, and the migration then completes', async () => {
  const { name, client: db } = await schema();
  try {
    await h4State(db);
    await db.query(await migration('009-sessions.sql'));
    for (const file of ['010-report-snapshots.sql', '011-delegations.sql']) {
      const rows = await rowsOf(db, name);
      const objects = await objectsOf(db, name);
      await interrupted(name, file);
      assert.deepEqual(await rowsOf(db, name), rows, file + ' interrupted: no row written');
      assert.deepEqual(await objectsOf(db, name), objects, file + ' interrupted: no object created');
      await db.query(await migration(file));
      assert.deepEqual(keep(await rowsOf(db, name), rows), rows, file + ' completed: earlier rows unchanged');
    }
    assert.equal((await db.query('SELECT count(*)::int AS n FROM approved_report')).rows[0].n, 2);
    assert.deepEqual((await db.query(`SELECT item_id, shelf, item, expected, pack_size, official, reason, recorded_by
      FROM approved_report_line WHERE tenant_id='south'`)).rows, southLines);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM delegation_event')).rows[0].n, 2);
  } finally { await db.end(); }
});
