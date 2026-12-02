import pg from 'pg';
import { createApp } from './app.js';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
createApp(pool).listen(Number(process.env.PORT ?? 4173), '127.0.0.1');
