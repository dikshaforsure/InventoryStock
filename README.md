# SpectoV

SpectoV helps equipment-room teams resume unfinished stocktakes after a browser interruption or on another device. The current implementation exercises a single-item counting workflow with a synthetic fixture. It preserves private draft inputs and lets an authorized fixture user resume the last server-acknowledged draft while the original device is disconnected.

## Features

- Preview quantities in units or cartons and loose units using the item’s frozen pack size. A blank count and an explicit zero have different meanings.
- Save a private draft to IndexedDB, including raw inputs and the active field or text selection. The editor confirms the save after the transaction commits.
- Explicitly sync an eligible draft to the server. A second authorized profile can resume an acknowledged draft and save an independent branch. Edits that were never transferred require the original profile’s surviving storage.
- Protect drafts against competing tabs with transactional ownership checks and Web Locks. An editor without safe ownership can open read-only within a valid lease or create a separate draft.
- Reopen the static shell offline after warming the cache. A fresh offline profile cannot bootstrap, and protected editing requires a valid, qualified live lease.

## Stack and architecture

React and TypeScript power the browser app. Vite builds the client and emits a versioned service worker that caches static assets. IndexedDB stores private checkpoints, and Web Locks help coordinate editor ownership across tabs.

The compiled Node.js and Express server serves the client and its JSON API from one origin. The API checks the authenticated principal and assignment, acknowledges the item revision, and stores checkpoint generations in PostgreSQL through `pg`. Saving or syncing a private draft leaves the official quantity and Record events untouched.

Production authentication is pending. The normal server starts with protected API requests denied. Playwright starts a separate loopback fixture server with synthetic identities and modeled clock qualification, alongside the normal server to test that protected routes fail closed.

| Path | Contents |
| --- | --- |
| `client/` | React editor, quantity preview, IndexedDB checkpoints, lease handling and static-shell worker |
| `server/` | Express API, PostgreSQL pool setup and normal server entry point |
| `db/` | Ordered SQL schema migrations |
| `scripts/seed.mjs` | Applies the migrations and seeds the synthetic stocktake fixture |
| `tests/` | Node.js unit tests, Playwright scenarios and isolated fixture tooling |
| `docs/harness/` | Engineering decisions, build evidence and milestone status |

## Local setup

### Prerequisites

- Node.js 22.16 or newer and npm.
- A running PostgreSQL instance and a role that can create schema objects and write to an empty development database. Repository verification used PostgreSQL 17.
- For browser tests, Playwright Chromium or an installed Microsoft Edge selected with `H1_BROWSER_CHANNEL=msedge`.

From the repository root, install the locked dependencies.

```sh
npm ci
```

Create an empty, disposable database with your PostgreSQL tools. For a local instance, the following example assumes the role can create databases. Replace `YOUR_DB_USER` with your local role.

```sh
createdb -h 127.0.0.1 -U YOUR_DB_USER spectov_dev
```

Set `DATABASE_URL` in the shell that runs the server, seed or browser tests. Replace the placeholders with your local connection details. The server and seed script read the process environment directly.

```powershell
$env:DATABASE_URL = 'postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@127.0.0.1:5432/spectov_dev'
```

```sh
export DATABASE_URL='postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@127.0.0.1:5432/spectov_dev'
```

| Variable | Used by | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Server, seed and browser tests | Required PostgreSQL connection string |
| `PORT` | Normal server | Optional loopback port. Defaults to `4173`. |
| `H1_BROWSER_CHANNEL` | Playwright | Optional browser channel. When unset, Playwright uses its default Chromium. |

Apply the schema and load the fixture.

```sh
npm run db:seed
```

The seed runs `db/001-stocktake.sql` through `db/004-h1-integration.sql` in order, then inserts the training-cones item and its synthetic assignments. There is no separate migration script. The seed can be rerun, and existing fixture state can survive a rerun. Start with a fresh disposable database for a clean browser test run because the tests write fixture data.

### Build and run

```sh
npm run build
npm start
```

Open `http://127.0.0.1:4173/` for a shell smoke check. The protected editor workflow is exercised through the browser fixture. The build type-checks the project and writes the server to `dist/server/` and the client to `dist/client/`. Rebuild after source edits.

### Test

Run the fast unit suite for preview calculation, lease behavior and physical fixture validation.

```sh
npm run test:unit
```

For the default Playwright browser, install Chromium during setup with `npx playwright install chromium`. Set `DATABASE_URL`, seed the disposable database, and stop any local SpectoV server before running the suite.

```sh
npm run build
npm run test:browser
```

Playwright manages both compiled servers on loopback ports `4173` and `4174`. On PowerShell use `npm.cmd` in place of `npm` if the PowerShell shim is restricted.

## Implementation status

- The current slice covers counting previews and private drafts. Official Record Count, stocktake setup and review, and production authentication remain future work.
- Offline access on unqualified configurations is limited to the warmed static shell. The lease enforces an application-level lock, and at-rest encryption and key recovery are deferred.
- H2-C is the last accepted milestone. H2-D has automated fixture evidence and remains blocked on physical Windows and Edge qualification, protected-editor evidence and independent acceptance. See the [checkpoint](docs/harness/checkpoint.md), [build log](docs/harness/build-log.md) and [implementation plan](PLAN.md).
