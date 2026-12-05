import { randomUUID } from 'node:crypto';
import * as oidc from 'openid-client';
import { httpsUrl, required, secret } from './config.mjs';

const attemptLifetimeMs = 5 * 60 * 1000;

export async function productionOidc(pool, claimInvite) {
  return createLogin({
    issuer: required('OIDC_ISSUER'),
    clientId: required('OIDC_CLIENT_ID'),
    clientSecret: await secret('OIDC_CLIENT_SECRET'),
    redirectUri: required('OIDC_REDIRECT_URI'),
    pool,
    claimInvite,
  });
}

// The future HTTP owner must keep attempts server-side, bind them to the initiating browser,
// and atomically remove them on first use. Keeping that state external allows a shared store.
export async function createLogin({ issuer, clientId, clientSecret, redirectUri, pool, fetch, claimInvite }) {
  const issuerUrl = httpsUrl(issuer, 'OIDC issuer');
  const redirect = httpsUrl(redirectUri, 'OIDC redirect URI');
  if (!clientId?.trim() || !clientSecret?.trim()) throw new Error('OIDC client credentials required');
  const config = await oidc.discovery(issuerUrl, clientId, { id_token_signed_response_alg: 'RS256' },
    oidc.ClientSecretBasic(clientSecret), {
      execute: [oidc.enableNonRepudiationChecks],
      ...(fetch ? { [oidc.customFetch]: fetch } : {}),
    });
  const metadata = config.serverMetadata();
  if (metadata.issuer !== issuer) throw new Error('OIDC issuer does not match configuration');
  for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
    httpsUrl(metadata[key], `OIDC ${key}`, { query: true });
  }

  return {
    async beginLogin() {
      const attempt = {
        state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier(),
        expiresAt: Date.now() + attemptLifetimeMs,
      };
      const authorizationUrl = oidc.buildAuthorizationUrl(config, {
        response_type: 'code', scope: claimInvite ? 'openid email' : 'openid', redirect_uri: redirect.href,
        code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier), code_challenge_method: 'S256',
        state: attempt.state, nonce: attempt.nonce, max_age: '0',
      });
      return { authorizationUrl, attempt };
    },

    async completeLogin(callbackUrl, takeAttempt) {
      try {
        const callback = httpsUrl(callbackUrl, 'OIDC callback', { query: true });
        if (callback.origin !== redirect.origin || callback.pathname !== redirect.pathname) throw new Error();
        const params = callback.searchParams;
        // Reject ambiguous callbacks before choosing a server-side attempt.
        for (const name of ['state', 'code', 'iss', 'error']) {
          if (params.getAll(name).length > 1) throw new Error();
        }
        const state = params.get('state');
        if (!state || state.length > 128) throw new Error();
        const attempt = await takeAttempt(state);
        if (!attempt || attempt.state !== state || !Number.isFinite(attempt.expiresAt) ||
            attempt.expiresAt <= Date.now() || !attempt.nonce || !attempt.verifier ||
            !params.get('code') || params.has('error')) throw new Error();

        const tokens = await oidc.authorizationCodeGrant(config, callback, {
          expectedState: attempt.state, expectedNonce: attempt.nonce, pkceCodeVerifier: attempt.verifier,
          idTokenExpected: true, maxAge: 0,
        });
        const claims = tokens.claims();
        if (!claims || claims.iss !== issuer || typeof claims.sub !== 'string' || !/^[\x21-\x7e]{1,255}$/.test(claims.sub) ||
            !Number.isSafeInteger(claims.auth_time) || claims.auth_time <= 0) throw new Error();
        const result = await pool.query(`SELECT tenant_id AS "tenantId", user_id AS "userId"
          FROM public.production_account WHERE issuer=$1 AND subject=$2 AND enabled`, [claims.iss, claims.sub]);
        // An unknown identity may claim an open invite with its provider-verified email, once.
        const account = result.rowCount === 1 ? result.rows[0]
          : claimInvite && claims.email_verified === true && typeof claims.email === 'string'
            ? await claimInvite({ issuer: claims.iss, subject: claims.sub, email: claims.email }) : null;
        if (!account) throw new Error();
        return { tenantId: account.tenantId, userId: account.userId, authenticatedAt: claims.auth_time * 1000, sessionId: randomUUID() };
      } catch {
        // Do not propagate provider responses, URLs, tokens, or database errors into a future HTTP handler.
        throw new Error('OIDC login rejected');
      }
    },
  };
}
