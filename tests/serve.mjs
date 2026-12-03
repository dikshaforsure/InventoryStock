import pg from 'pg';
import { createApp } from '../dist/server/app.js';
import { authenticateFixture } from './fixture-auth.mjs';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated H1 database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
// Only Playwright's isolated fixture models a qualified profile. No physical device is enrolled.
const model = process.argv.includes('--model-qualified-clock');
createApp(pool, authenticateFixture, () => model).listen(4173, '127.0.0.1');
