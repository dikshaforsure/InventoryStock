import pg from 'pg';
import { createApp } from '../dist/server/app.js';
import { authenticateFixture } from './fixture-auth.mjs';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated H1 database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
createApp(pool, authenticateFixture).listen(4173, '127.0.0.1');
