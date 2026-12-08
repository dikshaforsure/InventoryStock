import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { welcomePage } from './welcome.mjs';

const logo = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"></svg>';

test('welcome page keeps invited-user Google sign-in as the primary compact action', () => {
  const html = welcomePage(logo, false);
  assert.match(html, /class="signin-choice"/);
  assert.match(html, /Already invited\?/);
  assert.match(html, /class="signin" href="\/login"/);
  assert.match(html, /Sign in with Google/);
  assert.doesNotMatch(html, /signin-panel|secondary-options|choice-card/);
});

test('new Coordinator registration sits beside sign-in and respects registration settings', () => {
  const enabled = welcomePage(logo, true);
  assert.match(enabled, /class="register-choice"/);
  assert.match(enabled, /New Coordinator\?/);
  assert.match(enabled, /class="register-link" href="\/register">Register here/);

  const disabled = welcomePage(logo, false);
  assert.doesNotMatch(disabled, /class="register-link" href="\/register"/);
  assert.match(disabled, /Registration closed/);
});

test('the small information control opens an accessible Coordinator setup summary', () => {
  const html = welcomePage(logo, true);
  assert.match(html, /<details class="coordinator-help">/);
  assert.match(html, /<summary aria-label="Coordinator setup guide"/);
  assert.match(html, /class="coordinator-guide" role="region" aria-label="Getting started as a Coordinator"/);
  assert.match(html, /Create your inventory/);
  assert.match(html, /Set up your team/);
  assert.match(html, /Start a stocktake/);
  assert.match(html, /Finish and approve/);
  assert.match(html, /position:absolute/);
  assert.match(html, /\.hero\{position:relative;z-index:2/);
  assert.match(html, /\.coordinator-guide\{position:absolute;top:auto;bottom:calc\(100% \+ \.55rem\)/);
  assert.match(html, /max-height:min\(22rem,calc\(100vh - 7rem\)\);overflow-y:auto/);
  assert.match(html, /overscroll-behavior:contain/);
});

test('welcome page retains responsive and reduced-motion behavior', () => {
  const html = welcomePage(logo, true);
  assert.match(html, /@media \(max-width:600px\)/);
  assert.match(html, /prefers-reduced-motion:reduce/);
});
