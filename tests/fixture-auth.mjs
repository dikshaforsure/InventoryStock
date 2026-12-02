const header = 'x-spectov-test-session';

const principals = {
  a: { tenantId: 'north', userId: 'counter' },
  otherUser: { tenantId: 'north', userId: 'another-counter' },
  otherTenant: { tenantId: 'south', userId: 'counter' },
};

export function initializeSessions(randomUUID) {
  for (const actor of Object.keys(principals)) {
    process.env['SPECTOV_H1_SESSION_' + actor] ??= randomUUID();
  }
}

export function fixtureHeaders(actor = 'a') {
  return { [header]: process.env['SPECTOV_H1_SESSION_' + actor] };
}

export function authenticateFixture(request) {
  const token = request.get(header);
  if (!token) return null;
  const actor = Object.keys(principals).find(actor => fixtureHeaders(actor)[header] === token);
  return actor ? principals[actor] : null;
}
