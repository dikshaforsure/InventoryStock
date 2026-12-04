// H5-01 permissions matrix (FR-09, AC-09, AC-14). Every /api route the service registers must appear
// here with the matrix rows that exercise it; tests/route-inventory.test.mjs fails on any route that
// is missing, extra or unmapped, so a new route cannot ship outside the matrix.
//
// Rows: A1 no or forged session; A2 another user, same tenant; A3 same user ID, other tenant;
// A4 Coordinator; A5 downgraded counter; A6 Reviewer separation; A7 Resolver delegation;
// A8 role downgrade; A9 recovery principal; A10 revoked session; A11 signed-out session;
// A12 receipt lookup; A13 expired lease; A14 cross-origin; A15 logs (whole suite).
export const routes = {
  'GET /api/review': ['A1', 'A3', 'A7', 'A9', 'A10', 'A11'],
  'GET /api/record-grant': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A11', 'A13'],
  'POST /api/recovery-exchange': ['A1', 'A2', 'A3', 'A5', 'A10', 'A14'],
  'POST /api/recovery-validation': ['A1', 'A2', 'A3', 'A9', 'A10', 'A14'],
  'GET /api/item': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A11', 'A13'],
  'POST /api/item-ack': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A14'],
  'PUT /api/checkpoints': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A14'],
  'GET /api/checkpoints': ['A1', 'A2', 'A3', 'A4', 'A5', 'A9', 'A10'],
  'GET /api/checkpoints/:source/:generation': ['A1', 'A2', 'A3', 'A4', 'A5', 'A9', 'A10'],
  'GET /api/counts': ['A1', 'A3', 'A4', 'A9', 'A10'],
  'GET /api/setup': ['A1', 'A3', 'A4', 'A8', 'A9', 'A10'],
  'GET /api/counts/:countId/grant': ['A1', 'A2', 'A3', 'A6', 'A8', 'A9', 'A10'],
  'GET /api/counts/:countId': ['A1', 'A2', 'A3', 'A4', 'A9', 'A10'],
  'POST /api/counts': ['A1', 'A3', 'A4', 'A8', 'A9', 'A10', 'A14'],
  'POST /api/counts/:countId/assignments': ['A1', 'A3', 'A4', 'A8', 'A9', 'A10', 'A14'],
  'POST /api/counts/:countId/submit': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A14'],
  'POST /api/counts/:countId/return': ['A1', 'A3', 'A6', 'A8', 'A9', 'A10', 'A14'],
  'POST /api/counts/:countId/approve': ['A1', 'A3', 'A6', 'A8', 'A9', 'A10', 'A14'],
  'GET /api/paused': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10'],
  'GET /api/counts/:countId/report': ['A1', 'A2', 'A3', 'A9', 'A10'],
  'GET /api/count-commands/:operationId': ['A1', 'A2', 'A3', 'A10', 'A12'],
  'POST /api/recordings': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10', 'A14'],
  'GET /api/operations/:operationId': ['A1', 'A2', 'A3', 'A10', 'A12'],
  'GET /api/conflicts/:id': ['A1', 'A2', 'A3', 'A7', 'A9', 'A10'],
  'POST /api/conflicts/:id/resolve': ['A1', 'A2', 'A3', 'A7', 'A9', 'A10', 'A14'],
  'GET /api/counts/:countId/changes': ['A1', 'A2', 'A3', 'A5', 'A9', 'A10'],
  // H5-01 S1 session registry.
  'GET /api/session/grant': ['A1', 'A3', 'A9', 'A10', 'A11'],
  'POST /api/session/sign-out': ['A1', 'A3', 'A9', 'A10', 'A11', 'A12', 'A14'],
  'POST /api/sessions/revoke': ['A1', 'A2', 'A3', 'A4', 'A8', 'A9', 'A10', 'A12', 'A14'],
  // H5-01 S4 delegation management (decision 2).
  'POST /api/counts/:countId/delegations': ['A1', 'A2', 'A3', 'A4', 'A7', 'A8', 'A9', 'A10', 'A12', 'A14'],
  'GET /api/counts/:countId/delegations': ['A1', 'A2', 'A3', 'A4', 'A7', 'A9', 'A10'],
};

// Sample values for path parameters, so every route can be requested.
export const sample = {
  source: '00000000-0000-4000-8000-000000000000', generation: '1', countId: 'count-x',
  operationId: 'x', id: '00000000-0000-4000-8000-000000000000',
};
export const concrete = path => path.replace(/:(\w+)/g, (_, name) => sample[name]);
