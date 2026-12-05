// The single owner of command identity and receipts (I3). One command ID gives one audited effect,
// a changed payload under that ID is refused, and a command never first executes after its window.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const day = 86_400_000;
export const commandWindow = 30 * day; // first execution strictly before issued + 30 days (D-06)
export const retention = 60 * day;     // receipts kept through that deadline plus 30 days

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export type Grant = { issued: number; signature: string };
type Signer = { tenantId: string; userId: string };

export const fingerprint = (parts: readonly unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// Count-scoped grants sign a five-element subject; item grants in recordings.ts sign four, so the two
// can never share a signature or an operation ID prefix.
export function countGrant(secret: string, p: Signer, countId: string, issued: number): Grant {
  const signature = createHmac('sha256', secret).update(JSON.stringify([p.tenantId, p.userId, 'count', countId, issued])).digest('hex');
  return { issued, signature };
}

export function wellFormed(operationId: unknown, grant: unknown): grant is Grant {
  const g = grant as Grant;
  return Boolean(g) && Number.isSafeInteger(g.issued) && typeof g.signature === 'string' && /^[0-9a-f]{64}$/.test(g.signature) &&
    typeof operationId === 'string' && operationId.length === 101 && operationId.startsWith(g.signature + '.') &&
    uuid.test(operationId.slice(65));
}

export function verifyCountGrant(secret: string, p: Signer, countId: string, operationId: unknown, grant: unknown): grant is Grant {
  if (!wellFormed(operationId, grant)) return false;
  const expected = countGrant(secret, p, countId, grant.issued).signature;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(grant.signature));
}

// Session grants sign five elements with 'session' third: never equal to a count grant ('count' third) or an
// item grant (four). The grant names the session that asked for it (its registry key), so it can end only that
// session (review S-1 of 5b2f4e4). H5-02 R-2: kept here, pure, so a unit test pins every signed element.
export type SessionGrant = Grant & { session: string };
export function sessionGrantFor(secret: string, p: Signer, session: string, issued: number): SessionGrant {
  const signature = createHmac('sha256', secret).update(JSON.stringify([p.tenantId, p.userId, 'session', session, issued])).digest('hex');
  return { issued, session, signature };
}
export function verifySessionSignature(secret: string, p: Signer, operationId: unknown, grant: unknown): grant is SessionGrant {
  if (!wellFormed(operationId, grant)) return false;
  const { session } = grant as SessionGrant;
  if (typeof session !== 'string' || !/^[0-9a-f]{64}$/.test(session)) return false;
  const expected = sessionGrantFor(secret, p, session, grant.issued).signature;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(grant.signature));
}

export type Prior ={ fingerprint: string; outcome: unknown } | undefined;
export type Classification =
  | { kind: 'replay'; outcome: unknown }
  | { kind: 'mismatch' }
  | { kind: 'expired' }
  | { kind: 'execute' };

// A stored receipt answers first, so an identical retry returns the original outcome even after the
// window closes, while the receipt is retained. Without a receipt an expired command never runs.
export function classify(prior: Prior, print: string, issued: number, now: number): Classification {
  if (prior) return prior.fingerprint === print ? { kind: 'replay', outcome: prior.outcome } : { kind: 'mismatch' };
  if (!(now < issued + commandWindow)) return { kind: 'expired' };
  return { kind: 'execute' };
}

export const availableUntil = (issued: number) => new Date(issued + retention);
