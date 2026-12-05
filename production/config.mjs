import { readFile } from 'node:fs/promises';
import pg from 'pg';

export function required(name) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Set ${name}`);
  // Values pasted into a hosting dashboard often carry a stray space or newline.
  return value.trim();
}

export async function secret(name) {
  if (process.env[`${name}_FILE`]) {
    if (process.env[name] !== undefined) throw new Error(`Use one source for ${name}`);
    const value = (await readFile(process.env[`${name}_FILE`], 'utf8')).trim();
    if (value) return value;
    throw new Error(`Empty ${name} credential file`);
  }
  return required(name);
}

export async function database(options = {}) {
  const connectionString = await secret('DATABASE_URL');
  try {
    const url = new URL(connectionString);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.pathname.slice(1)) throw new Error();
  } catch {
    throw new Error('Invalid DATABASE_URL');
  }
  return new pg.Pool({ connectionString, connectionTimeoutMillis: 2000, ...options });
}

export function httpsUrl(value, name, { query = false } = {}) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || (!query && url.search)) throw new Error();
    return url;
  } catch {
    throw new Error(`Invalid HTTPS ${name}`);
  }
}

export async function transaction(pool, run) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL search_path TO public');
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}
