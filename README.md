# InventoryStocks

**A stock-counting web app that resumes itself.** Close the tab, switch devices, lose the internet or come back days later, and your work is right where you left it.

Built for the **StateSync Web: "Websites That Resume Themselves"** challenge (Web Development track). The repository and internal code name is **SpectoV**.

- **Live pilot:** https://spectov-oq8a.onrender.com (hosted on Render's free plan, so the first load after a quiet period can take up to a minute)
- **Sign-in:** Google account. Employees join by invitation. New Coordinators can choose **Register here** when `COORDINATOR_REGISTRATION=true` is enabled.

---

## The problem

Stock counting is slow, stop-start work. People walk between aisles, switch between a laptop and a tablet, and often work where the Wi-Fi drops out. Most web apps keep your work either in the open tab or on the server. A closed tab, a crash, a dead battery or a lost connection then wipes out typed quantities and your place in the task. When two people change the same thing, one change quietly overwrites the other.

InventoryStocks keeps the working state on the device as you type, syncs it to your account when it can, keeps working offline, and opens on your next device at the same step with your unsaved changes.

---

## How it works: the complete workflow

### 1. Sign in
1. For an existing team, the **Coordinator** invites each person by their verified Google-account email and assigns a role. The person joins when they sign in with that Google account.
2. A new Coordinator can register independently when `COORDINATOR_REGISTRATION=true` is enabled. Registration asks for an inventory name and a starting catalog (empty or an eight-item sample). The new inventory and its Coordinator membership are created together.
3. A verified Google identity is bound to one inventory. Signing in again returns that identity to its existing membership; it does not create another inventory. Sessions last 7 days, with a separate server-issued offline lease of up to 24 hours. Disabled accounts cannot sign in.

### 2. Land on your own dashboard
Each role lands on its own **Overview** page, with progress tiles, the work waiting for it, and a compact **Know more** information control. Its role-specific guide explains the steps for Coordinators, Counters, Reviewers and Conflict resolvers, including the difference between a saved draft and an official Record Count. When you come back, a note tells you where you were, for example *"You were counting Bins on Windows · Edge at 10:42"*.

### 3. Do your work, by role

| Role | What they do |
| --- | --- |
| **Coordinator** | Adds items to the **Catalog** (name, shelf, pack size, expected quantity), creates **Counts**, invites people on **People** (grouped by role), assigns lines to Counters, adds a Reviewer and a Conflict resolver, renames the inventory from **Profile**, and follows progress and **Reports**. The Coordinator also manages account access and the **Danger zone**. |
| **Counter** | Opens an assigned line, counts in cartons plus loose units (a built-in calculator uses the item's pack size), adds a reason if the count differs from the expected quantity, presses **Record Count**, and submits the count when every line is done. |
| **Reviewer** | Approves a submitted count or sends it back with a reason. The Counter then sees it under "Sent back" with the reason. |
| **Conflict resolver** | Sees two different counts of the same shelf side by side and chooses the right one. Both stay in the audit history. |

When a count is approved, the **final report** can be viewed and downloaded as a **CSV**.

### 4. Your state follows you
While you work, the **StateSync engine in the browser** saves your state. When there is a connection, it syncs to the server and PostgreSQL, and your other devices pick it up.

---

## Features

### StateSync: the challenge outcomes

| Outcome | What happens in InventoryStocks | How it is built |
| --- | --- | --- |
| **State capture** | Typed quantities, calculator mode, the variance reason, the field and cursor position, the open count and line, filters and scroll, setup choices, unsent admin forms and the workflow stage are all saved as you work. There is no Save button. | IndexedDB draft checkpoints (autosave 0.7 s after typing), localStorage workspace entries, sessionStorage for admin forms |
| **State synchronization** | Saved work reaches your account by itself. The screen shows *"Saved"*, then *"Synced and available on other devices"*. | Versioned `/api/workspace` and `/api/checkpoints`, auto-sync every 30 s and on reconnect, other devices follow every 4 s |
| **Conflict resolution** | Nothing is silently overwritten. One device edits a line at a time and the others follow live, view-only, with **Take ownership**. A form changed on two devices asks which version to keep. Two different counts of one shelf are both kept, and a Conflict resolver chooses. | Editor hold renewed every 5 s (lapses after 2 min), optimistic versions (HTTP 409), competing observations, resolver workflow |
| **Cross-device recovery** | Sign in on another device and land on the same screen and step, with your unsaved changes and the latest synced draft. | Google sign-in, per-account workspace, device naming |
| **Offline and online transition** | Keep counting without internet for up to **24 hours**. Record Count waits on the device and sends itself when you're back online. A retried send never counts twice. | Service worker app shell, IndexedDB queue, server-issued offline lease, idempotent operation IDs and receipts |
| **Restoring unfinished work** | Refresh, close the browser, crash, switch tabs, or return days later and continue mid-task. A count that was sent back reopens at the correction step. | Page Lifecycle events (`visibilitychange`, `pagehide`, `freeze`), transactional IndexedDB saves, 7-day sessions |

### Resume scenarios

| You... | You see |
| --- | --- |
| Close the tab and reopen it | The same line, inputs and cursor |
| Switch tabs | The hidden tab re-checks on return. Other tabs follow as view-only. |
| Go offline | You keep counting. Your work is saved and Record Count is queued. |
| Come back online | Your work sends and syncs by itself |
| Open another device | The same step, with your unsaved work |
| Make competing changes | Both are kept, and you choose |

### Security and access
- Google sign-in with an HttpOnly session cookie, and role checks on every request.
- Browser-held working state is scoped to the active signed-in context. When the account/session context changes, the previous context is locked rather than exposed to the newly signed-in identity.
- Disabling a person revokes their active sessions and blocks future sign-in. **BroadcastChannel** signs them out in every open tab. Re-enabling restores access but does not revive sessions that were already ended.
- Offline time comes from a server-issued lease, so changing the device clock cannot extend it. After the lease expires or access changes, protected work requires a valid sign-in and lease.
- Setup, assignments, conflict decisions and review/approval need a connection.

### Coordinator account and inventory management
- **Disable** is reversible: the person cannot sign in, their sessions end, and their historical inventory records remain.
- **Remove permanently** removes a joined or disabled member's account mapping, ends sessions, anonymizes their old invitation-email history and permanently retires that user ID. It is not a data-erasure operation: private workspace/editor state, session history, assignments, stocktakes, observations, conflicts, reports and audit history are retained. Invite the same email again with a new user ID. Coordinators cannot remove themselves or the last enabled Coordinator.
- **Delete inventory** is a separate, destructive action available to an enabled Coordinator in the **Danger zone**. It deletes the inventory's server-side data and member access, including saved work, catalog entries, stocktakes, conflicts, reports, invitations and account mappings. It is not the same as removing one member.

### Everyday features
- Role dashboards with tiles and progress bars, and a "Needs attention" list.
- Role-specific **Know more** guides on each Overview, plus a welcome-page guide for new Coordinators.
- A **My account** menu showing your role and live sessions, with Coordinator inventory-name editing in **Profile**.
- Plain-language screens, and a layout that also works on phones.
- Reports page and CSV export of the final report.

---

## Recent changes (December 8, 2026)

The following capabilities were added or completed in the current release:

- **Self-service Coordinator registration:** when `COORDINATOR_REGISTRATION=true`, the welcome page offers a registration path for a new Coordinator. They choose an inventory name (up to 80 characters; default **My Inventory**) and either an empty catalog or an eight-item sample catalog. The tenant, Coordinator account and initial catalog are provisioned transactionally. The flag is off unless explicitly enabled.
- **Inventory names:** each tenant can have its own display name. A Coordinator can change it from **Profile**; the name is shown in the application shell and used for the permanent-deletion confirmation. Existing tenants without a display name continue to use their tenant ID as the fallback.
- **Member access lifecycle:** Coordinators can disable and re-enable a member, or permanently remove a joined/disabled member. Disable ends active sessions and blocks sign-in. Permanent removal retires the user ID, anonymizes the member's invitation-email history and removes the account mapping, while retaining the member's previous private work and stocktake/audit history. Reinvite the same email with a new user ID.
- **Permanent inventory deletion:** the Coordinator-only **Danger zone** provides a separate, irreversible inventory purge. It requires an active Coordinator session, a one-use challenge bound to that session, an exact case-sensitive inventory-name match and an explicit acknowledgement. The challenge expires after five minutes and is invalidated after five incorrect name attempts. The purge runs in one transaction and refuses to commit if ownership is ambiguous, cross-tenant references exist or an inventory-owned table is not covered. An already-offline device cannot be remotely wiped; its offline lease may remain usable until expiry, local browser data is not erased remotely, and provider backups may retain historical copies.
- **Role and welcome guidance:** all four role Overviews now have compact, expandable **Know more** workflow guides. The welcome page separates invited-user Google sign-in from new-Coordinator registration and includes a small information control with a Coordinator setup summary. Registration-disabled deployments do not expose a working registration link.
- **Account/session isolation:** a disabled account receives a dedicated access-denied experience instead of silently falling through to registration. Browser working-state caches are scoped to the signed-in context so switching identities locks the prior context instead of opening its saved work under another account.
- **Verification:** the production CI workflow was expanded to cover build, unit, database/migration invariants, API routes, browser regression, OIDC/account behavior and isolated permanent-inventory-deletion database and HTTP integration tests. The full suite passed for the promoted application source on December 8, 2026 ([CI run](https://github.com/dikshaforsure/InventoryStock/actions/runs/48122313158)).

---

## Architecture

```
Browser (React SPA)
 ├─ StateSync engine: IndexedDB · localStorage · sessionStorage
 │                    Service Worker · Web Locks · BroadcastChannel · Page Lifecycle
 │        │  HTTPS (JSON, versions, operation IDs)
 ▼        ▼
Express 5 API on Node.js 22 (Render)
 ├─ /api/workspace   screen state, versioned
 ├─ /api/checkpoints private draft checkpoints
 ├─ /api/recordings  Record Count with receipts
 ├─ /api/editor      one editor at a time
 ├─ /api/conflicts   resolver decisions
 └─ /api/me, /admin  roles, people, catalog
          │
          ▼
PostgreSQL: JSONB state, version checks in transactions, audit history
Google OpenID Connect: sign-in
```

**Request flow:** the screen saves to browser storage first, so it works offline. It then sends the change to Express with a version number or operation ID. Express checks the session, role and lease, writes to PostgreSQL in a transaction, and returns a receipt. A 409 response means another device changed it first, so the user is asked to choose.

---

## Technologies used

| Layer | Technology |
| --- | --- |
| Frontend | React 19, TypeScript 5.8, Vite 6, CSS |
| Browser APIs | IndexedDB, Service Worker + Cache Storage, Web Locks, BroadcastChannel, Page Lifecycle events, `crypto.randomUUID` |
| Backend | Node.js 22, Express 5 |
| Database | PostgreSQL 17 via `pg` |
| Authentication | Google sign-in, OpenID Connect (`openid-client`) |
| Hosting | Render (blueprint in `render.yaml`) |
| Testing | Playwright with Microsoft Edge, Node.js test runner |
| AI development tools | **Claude** (Anthropic, Claude Code) and **Codex** (OpenAI), used for design, implementation, reviews and testing under human direction |

---

## Project structure

| Path | Contents |
| --- | --- |
| `client/` | React screens, StateSync hooks, IndexedDB checkpoints, recording, review and the service worker |
| `server/` | Express API, sessions, leases and the core server |
| `production/` | Production server: Google sign-in, people and roles, catalog, workspace, editor hold, migrations and pilot tests |
| `db/` | Ordered SQL migrations |
| `tests/` | Unit tests and Playwright scenarios |
| `docs/harness/` | Engineering decisions, build log and milestone status |

---

## Run it locally

**You need:** Node.js 22.16 or newer, PostgreSQL (tested with 17), and Microsoft Edge or Playwright Chromium for the browser tests.

```sh
npm ci
npm run build
npm ci --prefix production --omit=dev
```

Create an empty database and set `DATABASE_URL`:

```sh
createdb -h 127.0.0.1 -U YOUR_DB_USER inventorystocks
export DATABASE_URL='postgresql://YOUR_DB_USER:YOUR_DB_PASSWORD@127.0.0.1:5432/inventorystocks'
```

Then migrate, set up the pilot, and start. See [production/README.md](production/README.md) for the Google sign-in settings (`OIDC_*`, `PUBLIC_ORIGIN`, `SESSION_SECRET`, `PILOT_COORDINATOR_EMAIL`).

```sh
node production/migrate.mjs
node production/setup.mjs
node production/start.mjs
```

### Deploy on Render
Create a Blueprint from `render.yaml`, fill in the values marked `sync: false` (Google client ID and secret, public origin, redirect URI, coordinator email), and deploy. Render provides HTTPS and the PostgreSQL database.

**Branches and deployment:** `main` is the repository's default/release branch. `prod-pilot` is retained for pilot qualification and testing. The GitHub Actions workflow is named **Build and test (no deployment)**; it does not deploy the application, and it currently runs for pushes and pull requests targeting `prod-pilot` (plus manual dispatch). The branch actually watched by the Render service is selected in the Render Dashboard, so verify that setting separately when changing release branches.

### Tests

Run the root test suites against a disposable development database configured in `DATABASE_URL`:

```sh
npm run build
npm run test:unit
npm run db:seed
npm run test:db
npm run test:routes
npm run test:browser
npm ci --prefix production
npm test --prefix production
```

The production journeys sign in through a synthetic identity provider over HTTPS. They cover autosave and sync, offline Record Count, closing and reopening with unsynced work, a second device opening the latest draft, competing counts settled by a resolver, review, approval and the CSV report. The production unit suite also covers OIDC, account removal, session behavior, tenant deletion helpers and the welcome page. The CI workflow provisions a separate migrated PostgreSQL database for permanent inventory-deletion DB and HTTP/OIDC integration tests, then drops it. Never point those destructive-flow tests at a live inventory database.

---

## Status

- **Working:** all four roles end to end on the hosted pilot, with automatic save, sync, offline work and conflict handling; Coordinator registration, member access lifecycle, inventory deletion and role-specific guidance are also included.
- **Verified:** the full December 8, 2026 CI run passed build, unit, migration/database, route, browser, OIDC/account and permanent inventory-deletion integration checks. The verified application source was then promoted to `main`.
- **Not yet verified:** physical phones and tablets, and an offline reload on the live HTTPS site, which still need checking by hand.

---

## Team

Built by Diksha Anand, with Claude and Codex as AI pair-programmers.
