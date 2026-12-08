import { createHash, randomUUID } from 'node:crypto';
import * as oidc from 'openid-client';
import { httpsUrl, required, secret } from './config.mjs';
import { findProductionAccount } from './account-removal.mjs';

const attemptLifetimeMs = 5 * 60 * 1000;

// A safe description of the configured client, logged at start so an operator can compare it with the
// provider's console: the client ID is public (it appears in every sign-in URL); the secret is never logged,
// only its length and a short hash the operator can compute from their own copy.
export function describeClient(clientId, clientSecret) {
  const odd = value => /[^!-~]/.test(value) ? ' (contains spaces or unusual characters)' : '';
  const hash = createHash('sha256').update(clientSecret).digest('hex').slice(0, 8);
  return `OIDC client ${clientId}${odd(clientId)}; secret ${clientSecret.length} characters, sha256 starts ${hash}${odd(clientSecret)}`;
}

export async function productionOidc(pool, claimInvite) {
  const clientId = required('OIDC_CLIENT_ID');
  const clientSecret = await secret('OIDC_CLIENT_SECRET');
  console.log(describeClient(clientId, clientSecret));
  return createLogin({
    issuer: required('OIDC_ISSUER'),
    clientId,
    clientSecret,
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
    // client_secret_post: the library percent-encodes '-', '.' and '_' in a Basic header, and Google does not
    // decode it ("The OAuth client was not found"). Form-body credentials are decoded by every provider.
    oidc.ClientSecretPost(clientSecret), {
      execute: [oidc.enableNonRepudiationChecks],
      ...(fetch ? { [oidc.customFetch]: fetch } : {}),
    });
  const metadata = config.serverMetadata();
  if (metadata.issuer !== issuer) throw new Error('OIDC issuer does not match configuration');
  for (const key of ['authorization_endpoint', 'token_endpoint', 'jwks_uri']) {
    httpsUrl(metadata[key], `OIDC ${key}`, { query: true });
  }

  return {
    async beginLogin({ requireRecentAuth = false } = {}) {
      const startedAt = Date.now();
      const attempt = {
        state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier(),
        expiresAt: startedAt + attemptLifetimeMs,
        ...(requireRecentAuth ? { requireRecentAuth: true, requireRecentAuthAt: startedAt } : {}),
      };
      const authorizationParameters = {
        response_type: 'code', scope: claimInvite ? 'openid email' : 'openid', redirect_uri: redirect.href,
        code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier), code_challenge_method: 'S256',
        state: attempt.state, nonce: attempt.nonce,
        // Google supports account selection, not an app-forced Google Account reauthentication request.
        prompt: 'select_account',
      };
      if (requireRecentAuth) {
        // Google returns auth_time only when it is explicitly requested. The caller must have signed out
        // of Google in this browser first; select_account alone does not create a new Google authentication.
        authorizationParameters.claims = JSON.stringify({
          id_token: { auth_time: { essential: true } },
        });
      }
      const authorizationUrl = oidc.buildAuthorizationUrl(config, authorizationParameters);
      return { authorizationUrl, attempt };
    },

    async completeLogin(callbackUrl, takeAttempt) {
      let stage = 'callback';
      const fail = reason => { stage = reason; throw new Error(); };
      try {
        const callback = httpsUrl(callbackUrl, 'OIDC callback', { query: true });
        if (callback.origin !== redirect.origin || callback.pathname !== redirect.pathname) fail('callback-url');
        const params = callback.searchParams;
        // Reject ambiguous callbacks before choosing a server-side attempt.
        for (const name of ['state', 'code', 'iss', 'error']) {
          if (params.getAll(name).length > 1) fail('callback-duplicate-parameter');
        }
        if (params.has('error')) fail('provider-error');
        const state = params.get('state');
        if (!state || state.length > 128) fail('callback-state');
        const attempt = await takeAttempt(state);
        if (!attempt || attempt.state !== state || !attempt.nonce || !attempt.verifier) fail('no-attempt-for-this-browser');
        if (!Number.isFinite(attempt.expiresAt) || attempt.expiresAt <= Date.now()) fail('attempt-expired');
        if (!params.get('code')) fail('callback-code');

        stage = 'token-exchange-or-id-token';
        // The Google auth_time claim is requested explicitly for deletion reauthentication. Ordinary
        // sign-in does not pretend that issuing a new ID token means the user reauthenticated with Google.
        const tokens = await oidc.authorizationCodeGrant(config, callback, {
          expectedState: attempt.state, expectedNonce: attempt.nonce, pkceCodeVerifier: attempt.verifier,
          idTokenExpected: true,
        });
        const claims = tokens.claims();
        if (!claims || claims.iss !== issuer || typeof claims.sub !== 'string' || !/^[!-~]{1,255}$/.test(claims.sub)) {
          fail('id-token-claims');
        }
        const authenticatedAt = Date.now();
        let reauthenticatedAt;
        if (attempt.requireRecentAuth === true) {
          const authTime = claims.auth_time;
          const requestedAt = attempt.requireRecentAuthAt;
          if (!Number.isSafeInteger(authTime) || !Number.isSafeInteger(requestedAt)) {
            fail('recent-google-authentication-required:missing-auth-time');
          }
          const authTimeMs = authTime * 1000;
          const nowSeconds = Math.floor(authenticatedAt / 1000);
          if (!Number.isSafeInteger(authTimeMs) || authTimeMs < requestedAt - 30_000) {
            fail('recent-google-authentication-required:authentication-predates-request');
          }
          if (authTime > nowSeconds + 30 || nowSeconds - authTime > 300) {
            fail('recent-google-authentication-required:authentication-is-not-recent');
          }
          reauthenticatedAt = authTimeMs;
        }
        stage = 'account-lookup';
        let account = await findProductionAccount(pool, { issuer: claims.iss, subject: claims.sub });
        // A verified identity mapped to a disabled account must never fall through to invite claiming
        // or registration. Return a distinct result without creating a session.
        if (account?.enabled === false) return { disabled: true };
        // A destructive-action reauthentication is lookup-only: it must never claim an invite
        // or create a new membership as a side effect of confirming deletion.
        if (!account && attempt.requireRecentAuth === true) fail('reauthenticated-account-not-found');
        // An unknown identity may claim an open invite with its provider-verified email, once.
        if (!account) {
          if (!claimInvite) fail('no-account');
          if (claims.email_verified !== true || typeof claims.email !== 'string') fail('no-account-and-no-verified-email');
          stage = 'invite-claim';
          account = await claimInvite({ issuer: claims.iss, subject: claims.sub, email: claims.email }, attempt.catalog, attempt.inventoryName);
          if (account?.choices) return account;
          if (!account) fail('no-account-and-no-open-invite-for-email');
        }
        return { tenantId: account.tenantId, userId: account.userId, authenticatedAt, sessionId: randomUUID(),
          ...(reauthenticatedAt === undefined ? {} : { reauthenticatedAt }) };
      } catch (error) {
        // The caller learns nothing. The operator log gets the stage and the library's error code or message,
        // never tokens, codes, URLs or email addresses.
        // A provider error (for example invalid_client or invalid_grant) names its OAuth error code and
        // description; neither carries a token or a secret.
        const provider = typeof error?.error === 'string' ? `${error.status ?? ''} ${error.error} ${error.error_description ?? ''}` : '';
        const detail = error?.message ? `: ${[error.code, provider || error.message].filter(Boolean).join(' ').slice(0, 240)}` : '';
        console.warn(`OIDC login rejected at ${stage}${detail}`);
        throw new Error('OIDC login rejected');
      }
    },
  };
}
