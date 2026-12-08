import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// The application session is a signed cookie naming who signed in and when. It carries no
// authority of its own: every request is admitted through the H5-01 session registry, so sign-out,
// revocation and account disabling end it server-side. Owner decision, December 5, 2026 (third): it lasts
// 7 days in the same browser; the 24-hour offline lease is separate (server/policy.ts).
export const sessionCookie = '__Host-spectov-session';
export const bindingCookie = '__Host-spectov-login';
export const sessionLifetimeMs = 7 * 86_400_000;
const attemptLifetimeS = 300;
const slug = /^[a-z0-9][a-z0-9-]{0,63}$/;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

// Duplicate cookie names are refused rather than guessed between.
export function readCookie(request, name) {
  const values = (request.headers.cookie ?? '').split(';').map(part => part.trim())
    .filter(part => part.startsWith(`${name}=`)).map(part => part.slice(name.length + 1));
  return values.length === 1 && /^[A-Za-z0-9._-]{1,1024}$/.test(values[0]) ? values[0] : null;
}

const cookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(maxAge))}`;

export function sessions(secret, now = Date.now) {
  if (typeof secret !== 'string' || Buffer.byteLength(secret) < 32) throw new Error('SESSION_SECRET needs at least 32 bytes');
  const mac = body => createHmac('sha256', secret).update(body).digest('base64url');

  return {
    issue({ tenantId, userId, authenticatedAt, sessionId, reauthenticatedAt }) {
      const recentAuth = Number.isSafeInteger(reauthenticatedAt) ? reauthenticatedAt : null;
      const body = Buffer.from(JSON.stringify([tenantId, userId, authenticatedAt, sessionId, recentAuth])).toString('base64url');
      return cookie(sessionCookie, `${body}.${mac(body)}`, (authenticatedAt + sessionLifetimeMs - now()) / 1000);
    },
    clear: () => cookie(sessionCookie, '', 0),
    read(request) {
      const value = readCookie(request, sessionCookie);
      const [body, signature, extra] = value?.split('.') ?? [];
      if (!body || !signature || extra !== undefined) return null;
      const expected = Buffer.from(mac(body));
      const presented = Buffer.from(signature);
      if (presented.length !== expected.length || !timingSafeEqual(presented, expected)) return null;
      let fields;
      try { fields = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
      if (!Array.isArray(fields) || (fields.length !== 4 && fields.length !== 5)) return null;
      const [tenantId, userId, authenticatedAt, sessionId, reauthenticatedAt = null] = fields;
      const at = now();
      if (!slug.test(tenantId) || !slug.test(userId) || !uuid.test(sessionId) || !Number.isSafeInteger(authenticatedAt) ||
          authenticatedAt > at + 60_000 || at >= authenticatedAt + sessionLifetimeMs ||
          (reauthenticatedAt !== null && (!Number.isSafeInteger(reauthenticatedAt) ||
            reauthenticatedAt > authenticatedAt + 30_000 || reauthenticatedAt > at + 30_000))) return null;
      return { tenantId, userId, authenticatedAt, sessionId,
        ...(reauthenticatedAt === null ? {} : { reauthenticatedAt }) };
    },
  };
}

// Login attempts stay in this process, bound to the browser that began them, and are removed on
// first use. A restart forgets them: the user starts the sign-in again.
export function loginAttempts({ limit = 1000, now = Date.now } = {}) {
  const attempts = new Map();
  const hash = value => createHash('sha256').update(value).digest('hex');
  return {
    put(request, attempt) {
      for (const [state, entry] of attempts) if (entry.attempt.expiresAt <= now()) attempts.delete(state);
      if (attempts.size >= limit) attempts.delete(attempts.keys().next().value);
      // Reuse the browser's binding so parallel sign-in tabs do not displace each other.
      const binding = readCookie(request, bindingCookie) ?? randomBytes(32).toString('base64url');
      attempts.set(attempt.state, { attempt, binding: hash(binding) });
      return cookie(bindingCookie, binding, attemptLifetimeS);
    },
    take(request, state) {
      const entry = attempts.get(state);
      attempts.delete(state);
      const binding = readCookie(request, bindingCookie);
      return entry && binding && entry.binding === hash(binding) ? entry.attempt : undefined;
    },
  };
}
