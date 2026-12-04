import { createHash } from 'node:crypto';

const header = 'x-spectov-test-session';
const recoveryHeader = 'x-spectov-test-reauthentication';

const principals = {
  a: { tenantId: 'north', userId: 'counter' },
  b: { tenantId: 'north', userId: 'counter' },
  recovery: { tenantId: 'north', userId: 'counter' },
  otherUser: { tenantId: 'north', userId: 'another-counter' },
  otherTenant: { tenantId: 'south', userId: 'counter' },
  // H3-02: a delegated reviewer with no item assignment.
  reviewer: { tenantId: 'north', userId: 'fixture-reviewer' },
  // H4: Coordinators in two tenants and counters with no H1-H3 assignments.
  coordinator: { tenantId: 'north', userId: 'h4-coordinator' },
  southCoordinator: { tenantId: 'south', userId: 'h4-coordinator' },
  h4counter: { tenantId: 'north', userId: 'h4-counter' },
  h4other: { tenantId: 'north', userId: 'h4-counter-2' },
  // H4-02: a Reviewer the tests delegate per count, and a second session of h4-counter that signs in
  // afresh on demand (decision 3) without disturbing the session other tests use.
  h4reviewer: { tenantId: 'north', userId: 'h4-reviewer' },
  h4signin: { tenantId: 'north', userId: 'h4-counter' },
  // H5-01: users that only H5 tests sign out, revoke or downgrade, so no H1-H4 session is affected.
  // h5counter and h5device are two devices of one user; h5south is the same user ID in another tenant.
  h5counter: { tenantId: 'north', userId: 'h5-counter' },
  h5device: { tenantId: 'north', userId: 'h5-counter' },
  h5south: { tenantId: 'south', userId: 'h5-counter' },
  h5other: { tenantId: 'north', userId: 'h5-other' },
  h5reviewer: { tenantId: 'north', userId: 'h5-reviewer' },
  h5coordinator: { tenantId: 'north', userId: 'h5-coordinator' },
  h5southCoordinator: { tenantId: 'south', userId: 'h5-coordinator' },
};
// Actors the model fixture may sign in afresh. h4signin is the H4 default.
const signInActors = ['h4signin', ...Object.keys(principals).filter(actor => actor.startsWith('h5'))];

export function initializeSessions(randomUUID) {
  process.env.SPECTOV_FIXTURE_CONTROL ??= randomUUID();
  for (const actor of Object.keys(principals)) {
    if (!process.env['SPECTOV_H1_SESSION_' + actor]) {
      process.env['SPECTOV_H1_SESSION_' + actor] = randomUUID();
      process.env['SPECTOV_SESSION_ISSUED_' + actor] = String(Date.now());
    }
    process.env['SPECTOV_RECOVERY_CREDENTIAL_' + actor] ??= randomUUID();
  }
}

export function fixtureControlHeaders() {
  return { 'x-spectov-fixture-control': process.env.SPECTOV_FIXTURE_CONTROL };
}

export function controlRecoverySession(request, response, randomUUID) {
  const control = process.env.SPECTOV_FIXTURE_CONTROL;
  if (!control || request.get('x-spectov-fixture-control') !== control) {
    response.sendStatus(403);
    return;
  }
  const { state } = request.body ?? {};
  if (!['valid', 'expired', 'revoked'].includes(state)) {
    response.sendStatus(400);
    return;
  }
  const actor = 'recovery';
  if (state === 'revoked') {
    delete process.env.SPECTOV_H1_SESSION_recovery;
    response.sendStatus(204);
    return;
  }
  process.env.SPECTOV_H1_SESSION_recovery = randomUUID();
  process.env.SPECTOV_RECOVERY_CREDENTIAL_recovery = randomUUID();
  process.env.SPECTOV_SESSION_ISSUED_recovery = String(Date.now() - (state === 'expired' ? 86_400_000 : 0));
  response.set('Cache-Control', 'no-store').json(fixtureHeaders(actor));
}

// Model fixture only: a fresh sign-in for the h4signin session, or for an H5 actor named in the body.
// The new token and sign-in time replace the old ones, so the earlier session of this actor stops working.
export async function controlSignIn(request, response, randomUUID) {
  const control = process.env.SPECTOV_FIXTURE_CONTROL;
  if (!control || request.get('x-spectov-fixture-control') !== control) {
    response.sendStatus(403);
    return;
  }
  const actor = request.body?.actor ?? 'h4signin';
  if (!signInActors.includes(actor)) {
    response.sendStatus(400);
    return;
  }
  // A sign-in time strictly after any earlier one, so a revocation in the same millisecond still covers the old session.
  await new Promise(resolve => setTimeout(resolve, 2));
  process.env['SPECTOV_H1_SESSION_' + actor] = randomUUID();
  process.env['SPECTOV_RECOVERY_CREDENTIAL_' + actor] = randomUUID();
  process.env['SPECTOV_SESSION_ISSUED_' + actor] = String(Date.now());
  response.set('Cache-Control', 'no-store').json(fixtureHeaders(actor));
}

export function fixtureHeaders(actor = 'a', reauthenticate = true) {
  const session = { [header]: process.env['SPECTOV_H1_SESSION_' + actor] };
  if (reauthenticate) session[recoveryHeader] = process.env['SPECTOV_RECOVERY_CREDENTIAL_' + actor];
  return session;
}

function findActor(request) {
  const token = request.get(header);
  if (!token) return null;
  return Object.keys(principals).find(actor => fixtureHeaders(actor, false)[header] === token);
}

export function authenticateFixture(request) {
  const actor = findActor(request);
  if (!actor) return null;
  const authenticatedAt = Number(process.env['SPECTOV_SESSION_ISSUED_' + actor]);
  return Number.isSafeInteger(authenticatedAt) && authenticatedAt <= Date.now() &&
    Date.now() < authenticatedAt + 86_400_000
    // H5-01: the session registry identifies a fixture session by its token, hashed again by the service.
    ? { ...principals[actor], authenticatedAt, sessionId: createHash('sha256').update(request.get(header)).digest('hex') } : null;
}

export function reauthenticateFixture(request) {
  const actor = findActor(request);
  const proof = request.get(recoveryHeader);
  return actor && proof && proof === process.env['SPECTOV_RECOVERY_CREDENTIAL_' + actor]
    ? authenticateFixture(request) : null;
}
