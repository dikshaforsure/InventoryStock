import { defineConfig } from '@playwright/test';

// Production pilot browser checks. Separate from the H-phase suite: own server, ports 4183-4185, no webServer.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 10_000 },
});
