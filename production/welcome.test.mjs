import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { welcomePage } from './welcome.mjs';

const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"></svg>';

test('welcome page presents invited users with a clear Google sign-in choice', () => {
  const html = welcomePage(logo, false);
  assert.match(html, /Already invited by a Coordinator\?/);
  assert.match(html, /href="\/login"/);
  assert.match(html, /Sign in with Google/);
  assert.match(html, /Ask your Coordinator to add you/);
});

test('new Coordinator registration is visible only when registration is enabled', () => {
  const enabled = welcomePage(logo, true);
  assert.match(enabled, /New Coordinator\?/);
  assert.match(enabled, /href="\/register"/);
  assert.match(enabled, /Create new inventory/);

  const disabled = welcomePage(logo, false);
  assert.doesNotMatch(disabled, /href="\/register"/);
  assert.match(disabled, /Registration currently closed/);
});

test('welcome page includes an accessible expandable Know more workflow guide', () => {
  const html = welcomePage(logo, true);
  assert.match(html, /<details class="choice-card know-more">/);
  assert.match(html, /<summary>/);
  assert.match(html, /Know more/);
  assert.match(html, /Only <strong>Record Count<\/strong> creates an official observation/);
  assert.match(html, /<strong>Approve\.<\/strong>/);
  assert.match(html, /prefers-reduced-motion:reduce/);
});
