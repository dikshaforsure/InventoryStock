// Production pilot, owner decisions of December 5, 2026 (third): rules that hold only on the hosted server.
// production/start.mjs turns them on; the H-phase test server keeps every accepted H1 to H5 rule unchanged.
import type { Principal } from './app.js';

export const hostedPolicy = { enabled: false };
export const leaseMs = 86_400_000;
// The hosted sign-in lasts 7 days in the same browser (production/session.mjs keeps the same figure).
export const sessionMs = 7 * leaseMs;

// The offline lease. Hosted: 24 hours from this server contact, never past the end of the session.
// Otherwise: 24 hours from sign-in, as accepted in H5.
export function leaseExpiry(authenticatedAt: number, now = Date.now()) {
  return hostedPolicy.enabled ? Math.min(now + leaseMs, authenticatedAt + sessionMs) : authenticatedAt + leaseMs;
}

// The principal a record or resolution grant is minted for. Hosted: the grant carries its own minting time, so a
// grant fetched after a Return passes the closure fence without a fresh sign-in, while commands queued under a
// grant minted before the count closed are still refused as closed.
export const grantPrincipal = (p: Principal): Principal =>
  hostedPolicy.enabled ? { ...p, authenticatedAt: Date.now() } : p;
