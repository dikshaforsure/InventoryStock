# SpectoV production foundation

This package starts the compiled shell and the existing fail-closed API behind a single-origin HTTPS listener, with OIDC sign-in wired in (see Sign-in below). Enrolled devices are qualified for offline work and every other browser is online-only (see Devices). Recovery is not wired; it waits for H5-02.

## Build and start templates

Run `sh production/build.sh` with Node 22.16 or later. The script installs from the repository lockfile and runs the existing TypeScript and Vite build. A runtime copy needs the root package manifest and lockfile, production dependencies (`npm ci --omit=dev`), `dist/server`, `dist/client`, `db`, and `production`. For Linux, adapt `spectov.service` to the installed Node and release paths and use a dedicated `spectov` account. Use `runtime.env.example` to prepare `/etc/spectov/runtime.env`. Start directly with `node production/start.mjs` using the same configuration.

Supply a certificate chain and matching PEM key for `PUBLIC_ORIGIN`. The unit loads the TLS key and runtime database URL through systemd credentials. For direct start and admin operations use `TLS_KEY_FILE`, `TLS_CERT_FILE` and `DATABASE_URL_FILE`. An injected `DATABASE_URL` is also supported as a single alternative to its file. The files contain only the credential contents and belong outside the checkout or under the ignored `.local/` directory for staging. Use distinct administrative and runtime PostgreSQL credentials. At this stage readiness requires `SELECT` on `public.production_migration`. Use a verified PostgreSQL TLS connection for a remote database. Provision and migrate through the admin CLI before switching the runtime to the database. Rotate the TLS certificate and key together and restart the service to reload them.

`TLS_BIND` defaults to `127.0.0.1`. The HTTPS listener accepts the configured authority only, forwards to the fixed IPv4 loopback application port, strips inbound forwarding and fixture headers, and supplies its own forwarding metadata. The private application listener admits requests carrying per-process proxy proof. The service binds HTTPS directly and uses no HTTP redirect listener. Use `/health/live` for process liveness and `/health/ready` for connectivity and the required schema marker. Both probes send `Cache-Control: no-store`. Readiness returns 503 with a generic body while the database or migration is unavailable.

For local staging set `PUBLIC_ORIGIN=https://127.0.0.1:4184`, `TLS_PORT=4184`, `APP_PORT=4183`, and use a disposable PostgreSQL database on port `55481`. Verify all three ports are free before starting and trust only the disposable staging certificate when testing TLS.

## Empty database and administration

Run `node production/migrate.mjs` against a dedicated empty database with its default public schema. It applies the shared migrations plus production migrations 012 through 021 in one transaction with a database advisory lock and an ordered checksum ledger. A rerun checks the ledger and applies pending migrations. Use the existing demo seeder only for demo databases. The foundation runner refuses to adopt an untracked public schema containing existing objects. The runtime database role must have the required SELECT/INSERT/UPDATE/DELETE permissions on the application tables and permission to create temporary tables for the inventory purge; the purge uses row-level DELETE statements and does not require TRUNCATE or runtime DDL privileges.

Run each administrative operation with the intended production database configured and verified first. Tenant and user IDs are lower-case slugs of up to 64 characters. Subjects are case-sensitive opaque identifiers taken from the provider and the issuer must match the configured issuer exactly. A verified issuer and subject have one provisioned account mapping to one tenant in this foundation.

```sh
node production/bootstrap.mjs tenant example-tenant
node production/bootstrap.mjs user example-tenant example-admin https://issuer.example.test opaque-subject
node production/bootstrap.mjs role example-tenant example-admin coordinator
node production/bootstrap.mjs catalog example-tenant /path/to/catalog.json
```

For existing count data, `role TENANT USER counter ITEM_ID` provisions a line assignment. `role TENANT USER reviewer COUNT_ID COORDINATOR` and `role TENANT USER resolver COUNT_ID COORDINATOR` provision count-scoped delegations with the existing database provenance trigger. The delegator must be an enabled coordinator in the same tenant. Repeated provisioning leaves existing grants and disabled privileges in place. Role operations require an enabled provisioned user. Catalog import does not create counts or observations.

Catalog files contain a nonempty JSON array of `id`, `name`, `shelf`, `packSize`, and `onHand` records. Use globally distinct catalog IDs that are lower-case slugs, positive integer pack sizes, and nonnegative integer quantities. The runner validates the whole file before catalog writes, upserts entries owned by the chosen tenant, and rolls back on cross-tenant or unowned-ID collisions. Example row:

```json
[{"id":"example-tenant-bins","name":"Bins","shelf":"Store A","packSize":6,"onHand":24}]
```

## Standalone OIDC

Install the isolated dependency with `npm install --prefix production` and run `npm test --prefix production` after installing the root dependencies. Configure an HTTPS issuer and a confidential `client_secret_post` client that signs ID tokens with RS256. Supply `OIDC_CLIENT_SECRET_FILE` or an injected `OIDC_CLIENT_SECRET`. Register the exact HTTPS callback URL. The module uses openid-client for discovery, authorization code exchange, PKCE, state, nonce, ID-token signature and claim checks. Account resolution uses only the verified issuer and subject and checks whether the local account is enabled.

`productionOidc(pool)` creates the login adapter. `beginLogin()` returns the provider URL and a five-minute, browser-bound attempt containing the OIDC state, nonce and PKCE verifier. For deletion verification, call `beginLogin({ requireRecentAuth: true })`; this captures the attempt start before building the authorization URL and explicitly requests Google's signed `auth_time` claim. The production HTTP server stores and consumes that attempt server-side. `completeLogin(callbackUrl, takeAttempt)` validates the callback and signed ID token, then resolves only the verified issuer and subject. Ordinary sign-in uses the verified callback time for the app session.

**Google reauthentication limitation:** Google does not support an application forcing a Google Account reauthentication request. `prompt=select_account` only asks the user to select an existing Google session; it does not prove a new Google sign-in. Therefore the deletion flow first instructs the Coordinator to sign out of Google in the same browser, then continue and sign back into the Google account that owns the Coordinator session. The app requires the signed `auth_time` to be no earlier than that verification attempt (allowing 30 seconds of clock skew) and no more than five minutes old. Missing or stale claims fail closed.

Google only returns `auth_time` when the OIDC authorization request includes `claims={"id_token":{"auth_time":{"essential":true}}}`. The Google Auth Platform project must be **In production**, its Verification Center status must be **Verified**, and **Settings → Advanced Settings → Session age claims** must be enabled. Until those provider settings are active, deletion remains blocked rather than silently treating a newly issued ID token as fresh authentication.

## Permanent inventory deletion

The Coordinator-only **Danger zone** is available at `/admin/delete-inventory`. It permanently deletes one tenant/inventory and its server-side data: member account mappings, pending invitations, device registrations, cross-device workspaces and editor leases, sessions and revocation records, catalog entries owned by that tenant, stocktake lines, counts, observations, conflicts, audit/delegation rows and approved report snapshots. Removing the account mappings frees those verified Google identities to join another inventory; it does not automatically invite them into one.

Deletion requires all of the following: an enabled Coordinator in the inventory being deleted; a new Google sign-in after the Coordinator signs out of Google in the same browser, proven by the signed `auth_time` claim; a five-minute, one-use server-side challenge bound to that Coordinator, session and inventory-name hash; an exact, case-sensitive inventory-name match; and an explicit acknowledgement checkbox. Google app verification and the Session age claims setting are prerequisites. Five incorrect name attempts invalidate the challenge.

The purge runs in one database transaction. It locks the tenant, identity mappings and member session/write fences, checks unscoped legacy records and cross-tenant references, and deletes in foreign-key-safe order. Any ambiguous ownership, uncovered tenant-owned table, timeout or database error aborts the transaction; there is no partial application-level purge. Database triggers retain their normal immutability rules outside the transaction-specific delete path. The production readiness check now requires `021-tenant-deletion.sql`; apply migrations with `node production/migrate.mjs` before deploying the application build.

**Operational limits:** devices already offline cannot be remotely signed out. Their existing offline lease may permit local work until its 24-hour expiry, but queued records cannot sync to the deleted inventory. Data in a member's browser is not remotely wiped. Database-provider backups, WAL archives or snapshots may retain historical copies until their configured retention period expires. A successful application purge therefore means no remaining live rows for that tenant in the application schema, not forensic erasure from provider backups or offline devices.

Run the destructive-flow tests only against a disposable migrated database:

```sh
npm test --prefix production
node --test production/tenant-deletion.db.test.mjs production/tenant-deletion.http.test.mjs
```

The database tests create and purge synthetic tenants and verify that other tenants and global catalog rows remain intact. Never point these tests at a real inventory database.

## Sign-in

`GET /login` starts an OIDC sign-in and binds the attempt to the browser with a short-lived `__Host-spectov-login` cookie. `GET /login/callback` completes it and sets `__Host-spectov-session`: a signed cookie (Secure, HttpOnly, SameSite=Lax) naming the tenant, user, sign-in time and session ID, valid for seven days with a separate renewable offline lease of up to 24 hours. The cookie grants nothing by itself. Every request is admitted through the H5-01 session registry, so sign-out, Coordinator revocation and account disabling end it on the server. A page navigation to `/` without a live session redirects to `/welcome`. Supply `SESSION_SECRET_FILE` (at least 32 bytes). Rotating it signs everyone out.

`node production/bootstrap.mjs disable TENANT USER` refuses future sign-ins for that account and ends every session it has open.

### Devices (owner decision 2026-12-05)

A device enrolled for the tenant (Laptop A) is qualified for protected offline work under the existing 24-hour lease and recovery rules. Every other signed-in browser (Tablet B) is online-only. It works while connected. It locks protected work when it goes offline or misses a server check (every 5 seconds), and saved work stays on the device. It is refused protected recovery, and the lock stays until the page is reloaded online. No device is primary: both use the same server sync, checkpoints and conflict rules.

Devices: since the owner's second December 5, 2026 decision, every signed-in device gets the 24-hour offline lease and nothing needs enrolling. The old `/admin/devices` page and `device`/`device-revoke` commands still run but no longer change any lease.

## Local staging check

`node production/staging-check.mjs` runs the server against a synthetic HTTPS identity provider and checks sign-in, the redirect, the binding and replay refusals, unprovisioned identities, cookie tampering account disabling, device enrollment and revocation, and the first vertical slice: a Coordinator creates and assigns a count, a counter saves a draft on one device and resumes it after signing in on another. It needs `openssl`, a build, ports 4183 to 4185 and a migrated disposable database in `DATABASE_URL` (for example on port 55481).

## Deploy the hackathon pilot on Render (free)

Render terminates HTTPS and forwards plain HTTP to `PORT`; `INGRESS=platform` runs the server that way (trusting one proxy hop, requiring the forwarded HTTPS scheme and the configured host). `render.yaml` at the repository root is a blueprint for the web service and a free PostgreSQL database. Every start runs migrations and pilot setup. Setup initializes a missing configured pilot tenant in one transaction. An existing tenant is left intact, including withdrawn invitations and edited or retired catalog items. Operators can inspect and complete any older partial pilot setup with the bootstrap CLI. Omit both pilot settings for a self-service-only install.

1. Google Cloud console → APIs & Services → Credentials → Create OAuth client ID → Web application. Authorized redirect URI: `https://<your-service>.onrender.com/login/callback`. Configure the consent screen (External, Testing) and add your pilot users' Gmail addresses as test users.
2. Render → New → Blueprint → this repository. Fill `PUBLIC_ORIGIN`, `OIDC_REDIRECT_URI`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `PILOT_COORDINATOR_EMAIL`.
3. Open the site and sign in with the Coordinator's Google account. Open `/admin/catalog` to add your own items (one per line: item ID, name, shelf, pack size, on hand; re-entering an item ID updates it), and `/admin/invites` to invite people by their Google email with a user ID. On People you can also withdraw an unused invite, disable a member (which signs them out everywhere and blocks sign-in), re-enable them, or permanently remove a joined/disabled member. Removal ends all sessions, deletes the membership mapping and anonymizes the old invite email; saved private work and stocktake history are retained. The old user ID is retired, so invite the same email with a new user ID. On Catalog, Remove takes an item out of new counts. Then create a count, assign lines to those user IDs and delegate a Reviewer or conflict resolver in the app.

   The Coordinator's screens share one layout: a top bar, a sidebar (Work: Dashboard, Set up a count, Reports; Manage: People, Catalog; Settings: Offline devices; Danger zone) and a footer. The Dashboard shows open, waiting-for-review and approved counts, overall progress, what needs attention and every count's actions; it refreshes every 15 seconds. People lists everyone under Coordinators, Counters, Reviewers, Conflict resolvers, Joined with no task yet, Invited and Disabled, each with their open tasks; "Give a task" opens a count's assign screen with that person already chosen (Select all lines, then Assign), where the Reviewer and conflict resolver are delegated too. Reports lists every count's progress and opens each approved count's final report with its CSV. Opening the bare site address with nothing to count lands on the Dashboard.
4. Devices need no setup: every signed-in phone, tablet or laptop can keep counting offline for up to 24 hours after sign-in. Counter drafts save as they are typed and sync by themselves; recordings made offline send by themselves after reconnecting. Another device signing in opens the latest synced draft. If another device took over a line meanwhile, the first device asks to sign in again before sending.

Suggested demo roles: one Coordinator (you), two counters (`counter-1`, `counter-2`), one Reviewer who is also the conflict resolver (`reviewer-1`).

Free-plan limits: the service sleeps after about 15 minutes idle (open it a minute before a demo), and the free database is temporary and has no backups. For a manual backup run `pg_dump "<external database URL>" > spectov-backup.sql`.

After a Reviewer approves a count, its final report (count → Open final report) has **Download CSV** with the approved lines and the audit trail.

## Open registration

Deploy the compatible build with registration disabled and wait for readiness on migration 021.
Keep the existing database, session secret, Google client and callback URI. For a restricted
runtime database role, allow tenant, account and Coordinator inserts, catalog upserts and
invitation claims. On Render, set `COORDINATOR_REGISTRATION=true` on the deployed service
and restart it to show **Create my inventory** on `/welcome`. Missing or false disables new
registrations. New Coordinators choose an inventory name (default `My Inventory`) and an empty or eight-item sample catalog; both are created with the Coordinator account in one transaction. Any enabled Coordinator can later rename the tenant's inventory. Existing tenants keep a null name and display their tenant ID until a Coordinator sets one. The same flag is checked again before provisioning. Disabling it leaves
existing users and inventories usable. Roll back to a schema-020-compatible build.

For public registration, configure the Google consent audience for external users in production
or explicitly list the judges as test users if testing access is intentional. Use the existing
authorized redirect URI ending in `/login/callback`. No Google email allowlist is applied by the app.
An identity is bound to one inventory. Sign in joins a sole pending verified-email invitation;
recipients with several invitations choose one. Explicit creation defaults to an empty catalog;
the optional sample imports only the eight bundled catalog entries.
