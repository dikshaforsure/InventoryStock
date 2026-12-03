import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { fixtureHeaders, initializeSessions } from './tests/fixture-auth.mjs';

initializeSessions(randomUUID);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4173',
    channel: process.env.H1_BROWSER_CHANNEL || undefined,
    extraHTTPHeaders: fixtureHeaders(),
  },
  webServer: [
    { command: 'node tests/serve.mjs --model-qualified-clock', url: 'http://127.0.0.1:4173', reuseExistingServer: false },
    { command: 'node dist/server/start.js', env: { PORT: '4174' }, url: 'http://127.0.0.1:4174', reuseExistingServer: false },
  ],
});
