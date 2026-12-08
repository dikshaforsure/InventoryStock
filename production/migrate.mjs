import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { database, transaction } from './config.mjs';

const shared = new URL('../db/', import.meta.url);
const names = (await readdir(shared)).filter(name => /^\d{3}-.*\.sql$/.test(name)).sort();
const files = [...names.map(name => new URL(name, shared)),
  ...['012-production-accounts.sql', '013-production-devices.sql', '014-production-invites.sql', '015-production-workspace.sql', '016-production-roles.sql', '017-production-editor.sql', '018-independent-inventories.sql', '019-production-account-retirements.sql', '020-tenant-display-names.sql', '021-tenant-deletion.sql'].map(name => new URL(`./${name}`, import.meta.url))];
const migrations = await Promise.all(files.map(async (file, index) => {
  const name = file.pathname.split('/').at(-1);
  if (Number(name.slice(0, 3)) !== index + 1) throw new Error('Migration sequence is incomplete or overlapping');
  const bytes = await readFile(file);
  // Shared migrations with a top-level transaction wrap the whole file. Keep their SQL intact inside our transaction.
  const source = bytes.toString('utf8');
  const framed = /^BEGIN;\r?\n/.test(source);
  if (framed && !/\r?\nCOMMIT;\s*$/.test(source)) throw new Error(`Incomplete transaction in ${name}`);
  const sql = framed
    ? source.replace(/^BEGIN;\r?\n/, '').replace(/\r?\nCOMMIT;\s*$/, '')
    : source;
  if (/^(?:BEGIN|COMMIT|ROLLBACK);\s*$/im.test(sql)) throw new Error(`Unsupported transaction boundary in ${name}`);
  return { name, sql, checksum: createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex') };
}));

const pool = await database();
try {
  const applied = await transaction(pool, async db => {
    await db.query('SET LOCAL statement_timeout TO 0');
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('spectov-production-schema', 0))");
    const { rows: [state] } = await db.query(`SELECT
      to_regclass('public.production_migration') IS NOT NULL AS tracked,
      EXISTS (SELECT FROM pg_namespace n JOIN pg_class c ON c.relnamespace=n.oid WHERE n.nspname='public') OR
      EXISTS (SELECT FROM pg_namespace n JOIN pg_proc p ON p.pronamespace=n.oid WHERE n.nspname='public') OR
      EXISTS (SELECT FROM pg_namespace n JOIN pg_type t ON t.typnamespace=n.oid WHERE n.nspname='public') AS occupied`);
    if (!state.tracked) {
      if (state.occupied) throw new Error('Initial migration requires an empty public schema');
      await db.query('CREATE TABLE production_migration (name text PRIMARY KEY, checksum text NOT NULL)');
    }
    const { rows } = await db.query('SELECT name, checksum FROM production_migration ORDER BY name');
    if (rows.some(({ name, checksum }, i) => name !== migrations[i]?.name || checksum !== migrations[i]?.checksum) ||
        (state.tracked && rows.length === 0)) throw new Error('Migration history does not match this release');
    const pending = migrations.slice(rows.length);
    for (const { sql, name, checksum } of pending) {
      await db.query(sql);
      await db.query('INSERT INTO production_migration VALUES ($1, $2)', [name, checksum]);
    }
    return pending.length;
  });
  console.log(`Applied ${applied} migrations`);
} catch (error) {
  console.error('Migration failed');
  if (error.code) console.error(`PostgreSQL code: ${error.code}`);
  if (error.message) console.error(`Detail: ${error.message}`);
  if (error.where) console.error(`Context: ${error.where}`);
  if (error.position) console.error(`Position: ${error.position}`);
  if (error.file) console.error(`File: ${error.file}`);
  if (error.line) console.error(`Line: ${error.line}`);
  if (error.routine) console.error(`Routine: ${error.routine}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
