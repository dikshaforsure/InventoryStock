# InventoryStocks

**A stock-counting web app that resumes itself.** Close the tab, switch devices, lose the internet or come back days later, and your work is right where you left it.

Built for the **StateSync Web: "Websites That Resume Themselves"** challenge (Web Development track). The repository and internal code name is **SpectoV**.

- **Live pilot:** https://spectov-oq8a.onrender.com (hosted on Render's free plan, so the first load after a quiet period can take up to a minute)
- **Sign-in:** Google account. Employees join by invitation. When public registration is enabled, choose **Create my inventory** to start a separate inventory as its Coordinator.

---

## The problem

Stock counting is slow, stop-start work. People walk between aisles, switch between a laptop and a tablet, and often work where the Wi-Fi drops out. Most web apps keep your work either in the open tab or on the server. A closed tab, a crash, a dead battery or a lost connection then wipes out typed quantities and your place in the task. When two people change the same thing, one change quietly overwrites the other.

InventoryStocks keeps the working state on the device as you type, syncs it to your account when it can, keeps working offline, and opens on your next device at the same step with your unsaved changes.

---

## How it works: the complete workflow

### 1. Sign in
1. The **Coordinator** invites a person by email and gives them a role.
2. The person signs in with **Google** (OpenID Connect). Sessions last 7 days.
3. Every request checks the account, its role and its offline lease. A previously unknown Google identity needs a matching verified-email invitation for ordinary sign-in, or explicit registration to create its own inventory. Disabled accounts cannot sign in.

### 2. Land on your own dashboard
Each role lands on its own **Overview** page, with a short "How it works" guide, progress tiles and the work waiting for it. When you come back, a note tells you where you were, for example *"You were counting Bins on Windows · Edge at 10:42"*.

### 3. Do your work, by role

| Role | What they do |
| --- | --- |
| **Coordinator** | Adds items to the **Catalog** (name, shelf, pack size, expected quantity), creates **Counts**, invites people on **People** (grouped by role), assigns lines to Counters, adds a Reviewer and a Conflict resolver, and follows progress and **Reports**. |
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
- Disabling a person ends their sessions, and **BroadcastChannel** signs them out in every open tab.
- Offline time comes from a server-issued lease, so changing the device clock cannot extend it. After a long offline period, or when another device took over, you sign in again first, and nothing is lost.
- Setup, approvals and conflict decisions need a connection.

### Everyday features
- Role dashboards with tiles and progress bars, and a "Needs attention" list.
- A **My account** menu showing your role and live sessions.
- Plain-language screens, and a layout that also works on phones.
- Reports page and CSV export of the final report.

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

### Tests

```sh
npm run test:unit                                    # unit tests
npx playwright test --output C:/tmp/pw               # core browser suite (short output path on Windows)
npx playwright test -c production/playwright.config.mjs   # two-device production journeys (needs DATABASE_URL)
```

The production journeys sign in through a synthetic identity provider over HTTPS. They cover autosave and sync, offline Record Count, closing and reopening with unsynced work, a second device opening the latest draft, competing counts settled by a resolver, review, approval and the CSV report.

---

## Status

- **Working:** all four roles end to end on the hosted pilot, with automatic save, sync, offline work and conflict handling.
- **Verified:** automated two-device journeys in Microsoft Edge against the production server.
- **Not yet verified:** physical phones and tablets, and an offline reload on the live HTTPS site, which still needs checking by hand.

---

## Team

Built by Diksha Anand, with Claude and Codex as AI pair-programmers.
