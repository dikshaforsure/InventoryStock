# Remaining H2 execution runbook

Owner review draft, 3 December 2026. Approval activates sequential execution under D-15. The tested candidate, the reviewer’s disposition and the owner’s final H2 acceptance are separate records.

## Entry and ownership

Preflight in E:\SpectoV on main found HEAD f5f67b3f7c46277dcf2d2706e15c5abacfbcb037, one local commit ahead of the local origin/main reference 8fff9692434a7dbd28d3ac607be16582a41547ca. The only pre-existing changes were unstaged H2-C acceptance receipts in the build log and checkpoint. Preserve those receipts when preparing the first local candidate. The recorded independent reviewer /root/independent_h2c_final passed H2-C at HEAD. Clean Edge results were 18/18 plus 10/10 focused repeats. Physical qualification is still open.

| Authority | Verified SHA-256 or boundary |
|---|---|
| D-08 SPEC.md | 4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2 |
| D-09 PLAN.md | 268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb |
| D-03 | Only a server-acknowledged coherent checkpoint travels from A to B. |
| D-04 as amended by D-13 | Maximum 24 hours, fixture-only application lock, one qualified physical configuration. Profile inspection of plaintext is outside this guarantee. |
| D-15 and owner’s execution instruction | One writer. Sequential local candidate commits for D, E and integration. Read-only QA investigates timing and fixture gaps. A separate read-only reviewer judges each exact candidate after its gates. No push, deployment or publication. |

At each entry recompute hashes, inspect HEAD, parent, status, diffs and prior receipt. Preserve unrelated changes and isolate verification from the primary checkout. Do not change SPEC or PLAN. Keep D-02/05/06/07 deferred. Existing pending records remain opaque wherever their format is outside H2. Record Count creation, delivery, receipts and conflict resolution belong to H3. Production OIDC, encryption, key recovery and wider permission policy remain deferred.

## H2-D — prove when local editing is allowed

**Entry:** H2-C PASS, D-04, D-13 and runbook approval. FR-05, NFR-01/03; AC-05/11/13.

1. Extend the fixture authority boundary in server/app.ts and tests/serve.mjs. A live authenticated and currently authorized user/profile obtains a scoped grant with server issue time and a deadline at most 24 hours later. Bind the response to its initiating context and reject stale, delayed-beyond-budget or superseded grants. The production entry server/start.ts has no fixture authority.
2. In client/main.tsx keep the startup shell locked until the appropriate online check completes. Keep live continuity in memory per execution. A persisted grant, profile ID, previous tab, worker or OS wall clock cannot establish elapsed time after restart. Anchor the bounded server duration conservatively to a monotonic sample taken **before** sending the request; reserve uncertainty or lock early. Activity, saves, returned connectivity and clock changes cannot move that deadline. Wall-time anomalies can invalidate confidence, never add time.
3. Check the lease before rendering or restoring private state, on expiry and wake, on each protected action, and at the actual save/claim and publication boundaries in client/checkpoint.ts. Obscure private UI before suspension where observable. On return, recheck before reveal, cancel/invalidate callbacks from older contexts and fence delayed operations. Show generic retention/reauthentication status, without private fields, names, previews or picker entries. Preserve confirmed heads, archives, ancestor generations and pending payloads. Show durability only after transaction completion. Loss of a claim within a valid lease permits read-only; loss of the lease permits only the shell offline. Keep client/shell-worker.js caches static-only.
4. Add isolated lease tests and tests/h2-d.spec.js. Cover two confirmed offline edits in a live qualified fixture model, grant latency, exact expiry, activity near expiry, background timer delay, clock rollback/forward, two tabs with independent continuity, resume, expired in-flight responses, and same-profile normal close/crash/restart. Independently inspect storage before/after lock. Assert an unknown configuration and a new execution start locked offline, a fresh uncached profile cannot bootstrap offline, and a locked editor cannot read, claim, mutate or sync protected work. Test-only clocks and time controls stay outside production. Maintain H1/H2-A/B/C observables when aligning older fixtures with required qualification or reauthentication.

### Physical qualification and evidence

Use a dedicated test profile and fixture data on one designated physical Windows + Edge device. Record candidate SHA, device model and test asset alias, Windows edition/build, exact Edge build/channel, available power states (powercfg /a), power mode, OS/firmware configuration relevant to sleep, and test origin. A matching user agent alone is insufficient. Bind the fixture authority’s opt-in to the identified test profile/device and exact qualified configuration. Default to shell-only if enrollment, version match or continuity is uncertain.

Start with an **observation-only probe** using the candidate’s actual elapsed-time and continuity logic, with protected editing disabled. Record the server deadline, send/receive samples, independent elapsed reference from an unaffected clock and before/after observations. Use a bounded short fixture grant for real expiry crossings; separately prove the 24-hour ceiling. Have the operator save unrelated work first, disconnect the test device from the fixture network and perform each actual transition. Record elapsed duration, power transition evidence, first visible screen, detected continuity, and outcome.

| Physical action | Required observation |
|---|---|
| Remain awake and disconnected within a valid interval | Monotonic budget decreases consistently with the reference. After qualification, confirm two offline edits and verify distinct committed generations. |
| Sleep and wake; separately hibernate and resume | Exercise both an interval inside the deadline and one that crosses it. On ambiguous continuity or expired budget, first protected interaction is blocked and shell contains no private values. Check against the independent reference even if no lifecycle event fired. |
| Close all Edge processes and reopen same profile offline; separately restart Windows | Warm shell opens locked. Confirm stored work survives each transition, restoring only through the authorized online path when E exists. |
| Change the displayed clock in isolated tests | Elapsed entitlement never increases. Exercise rollback during a gap as well as awake rollback in deterministic tests. If a system-clock change on physical equipment is inappropriate, record this limitation and establish the security claim from the independent elapsed source and conservative lock behavior. |

QA checks raw observations against the device reference. A few successful trials alone do not establish a hard maximum. Identify why the selected elapsed source bounds time for every allowed live state, including suspension without events. If the bound cannot be justified, keep private offline editing disabled, document the failed mode and stop before H2-E. An unsupported hibernate mode or missing operator evidence leaves the gate open. Once the clock-only checks qualify the configuration, validate actual protected behavior on that target with the same code and fixtures. Recheck qualification after changes to target, browser, OS, power configuration or relevant code. Operator performs the physical transitions; automation does not put the owner’s machine to sleep or restart it unattended.

## H2-E — authorize recovery before restoring or sending work

**Entry:** exact H2-D PASS including physical evidence and independent review; D-03 and D-13. FR-04/05/06, partial FR-09, NFR-01/03; AC-04/05/06, partial AC-09, AC-11/13.

1. Extend tests/fixture-auth.mjs and the injected fixture service so a fresh online reauthentication is distinguishable from replay of an old session header. Model valid, expired/replaced and revoked sessions, tenant, assignment, open/closed stocktake, capability and item revision with server-controlled fixtures. Use the existing PostgreSQL schema and repeatable seed; add only the minimum authoritative fixture state required. Recheck all six authorization dimensions at recovery and explicit sync. Keep fixture tokens and fault endpoints out of the production build.
2. Gate client/main.tsx startup, picker, local read/claim, restore and explicit sync on the validated principal/profile and current per-record eligibility. Recheck scope and generation after awaits. Reject stale success after account switch, denial, newer attempt or lease loss. Protected list and exact-generation routes, prerequisite acknowledgment, history-only PUT and final head PUT in server/app.ts must enforce current applicable authority. A grant for one profile, branch or item cannot unlock another. Issue a fresh bounded lease only after validation. Default-deny in production, including direct requests using fixture headers.
3. Under tests/h2-e.spec.js use two isolated persistent profiles. A syncs preview 27 and confirms 28 locally while disconnected. B sees only 27. Reopen A’s warmed shell locked. Reconnect with requests observed; require fresh validation, restore eligible original raw data, parent/source/generation and applicable caret position, then require a distinct explicit sync and verify exact server acknowledgment. Repeat with denial of each authority dimension, changed row, revoked access, and delayed success/denial in reversed order. Compare independent before/after snapshots of pending bytes, IDs and provenance including opaque existing records. Separate failed or stale records from eligible ones; keep ineligible data locked. Count item-ack and all checkpoint writes, including history-only, and compare server heads/history before and after reconnect. Expect zero automatic uploads even on successful validation. Prove both allowed and denied production-route behavior through the actual production entry (static shell available, protected operations denied). Broader permission coverage stays in H5-01.

## H2-02 — one integration candidate

**Entry:** documented independent PASS for H2-A through H2-E. FR-04/05/06, NFR-01/03; AC-04/05/06/11/13. Preserve H2-E’s limited AC-09 evidence. Freeze one clean local full SHA. Run all suites without filtering. Exercise normal closure and forced termination, restore two confirmed edits after authorization, compare A/B 28 versus 27, exercise abort/quota and ownership fencing, prove warm/cold shell and upgrade isolation, and check permission changes and publication counts. Reproduce the physical qualification checks against the integration SHA and bind operator evidence to that SHA. An older qualification receipt alone cannot establish changed recovery behavior. Scan all dist files and inspect actual route inventory and HTTP responses on the production server. Submit exact evidence to a fresh independent reviewer. After technical PASS, update checkpoint/build log and stop for the owner’s final H2 acceptance.

## Reproducible gate recipe

Adapt the accepted local proof driver .local/h2c-f5f67b3/commands.ps1 to each task and retain the exact executed copy. Its port, target SHA and database names are examples. Use an isolated clean checkout with core.autocrlf=false; verify every tracked file against git cat-file before and after testing. Use locked dependencies, Node 22, PostgreSQL 17 and installed Edge; record actual versions. Allocate a fresh loopback fixture cluster/database, free application ports 4173/4174, short Windows profile/output paths and a separate evidence directory outside tracked inputs. Set DATABASE_URL **only to that disposable database** before seeding. Use CI=1, H1_BROWSER_CHANNEL=msedge, an absolute PLAYWRIGHT_JSON_OUTPUT_FILE and the default production Vite build. Keep credentials out of receipts.

~~~powershell
git status --porcelain=v2 --branch
git rev-parse HEAD
Get-FileHash -Algorithm SHA256 SPEC.md,PLAN.md
npm.cmd ci --offline --cache $proofCache --no-audit --no-fund
npm.cmd run build
npm.cmd run test:unit
createdb -h 127.0.0.1 -p $fixturePort -U $fixtureUser $fixtureDatabase
npm.cmd run db:seed
# H2-D focused gate (planned test file)
node node_modules/@playwright/test/cli.js test tests/h2-d.spec.js --retries=0 --reporter=list,json --output $shortOutput
# H2-E focused gate (planned test file)
node node_modules/@playwright/test/cli.js test tests/h2-e.spec.js --retries=0 --reporter=list,json --output $shortOutput
# Affected regressions at D and E; complete unfiltered gate at integration
node node_modules/@playwright/test/cli.js test --retries=0 --reporter=list,json --output $shortOutput
psql -X -At -v ON_ERROR_STOP=1 -d $env:DATABASE_URL -c "BEGIN READ ONLY; SELECT official_quantity IS NULL, (SELECT count(*) FROM record_event) FROM stocktake_item WHERE id = 'fixture-item'; COMMIT;"
git diff --check
~~~

Run each suite on fresh fixture state and save separate receipts. Extend the unit entry point to include new lease tests. Assert the SQL output contains exactly one fixture row t|0. Retain commands, env versions, clean status, parent and full SHA, binary diff, input manifests, output hashes, stdout/stderr, exit codes, Playwright JSON, route and marker inventory, redacted physical observations and reviewer disposition under .local/. Hash each evidence file with SHA-256 and index the receipts in the build log. Verify the reviewer can reconstruct the diff and reproduce all gates. Keep raw private data outside Git.

## Progression and stops

The writer updates the build log and checkpoint after each outcome; later documentation identifies the SHA actually tested. Use local task commits for clean proof. Repair reproducible defects within scope, preserve failures and rerun gates on the new SHA. The evaluation policy permits the initial evaluation plus two bounded automatic repairs per task failure across sessions. Missing evidence is BLOCKED. Escalate consequential changes or exhausted budget as HUMAN_DECISION_REQUIRED. A blocking review keeps the next task closed. Owner intervention is expected for actual device transitions and final acceptance, or earlier if a listed stop condition arises. Approval of this runbook is pending.
