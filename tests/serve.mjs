import express from 'express';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createApp } from '../dist/server/app.js';
import { controlRecoverySession, controlSignIn, reauthenticateFixture } from './fixture-auth.mjs';
import { enrollPhysical, physicalTarget } from './physical-fixture.mjs';

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--identify-physical') {
  console.log(physicalTarget());
} else {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to an isolated fixture database');
  const model = args.length === 1 && args[0] === '--model-qualified-clock';
  const physical = args.length === 2 && args[0] === '--physical-qualified-clock' && /^[0-9a-f]{64}$/.test(args[1]);
  if (args.length && !model && !physical) throw new Error('Invalid or conflicting fixture mode');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const app = express();
  if (model) {
    app.post('/__fixture/recovery-session', express.json({ limit: '1kb' }),
      (request, response) => controlRecoverySession(request, response, randomUUID));
    app.post('/__fixture/sign-in', express.json({ limit: '1kb' }), (request, response) => controlSignIn(request, response, randomUUID));
  }
  let authenticate = reauthenticateFixture;
  let reauthenticate = reauthenticateFixture;
  let beginRecovery;
  let verifyTarget;
  if (physical) {
    const target = physicalTarget();
    ({ authenticate, reauthenticate, beginRecovery, verifyTarget } = await enrollPhysical(target, args[1]));
    app.use((_request, response, next) => {
      response.set('Accept-CH', 'Sec-CH-UA-Full-Version-List');
      next();
    });
    console.log(`In PowerShell run: & "${target.executable}" --user-data-dir="${target.profile}" http://127.0.0.1:4173/`);
  }
  app.use(createApp(pool, authenticate, () => model || physical, reauthenticate, beginRecovery, verifyTarget));
  app.listen(4173, '127.0.0.1');
}
