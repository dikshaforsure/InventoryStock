# Decision register

| ID | State | Decision or question | Recommended disposition | Blocks |
|---|---|---|---|---|
| D-01 | Approved | May H0 create the eight local Markdown files? | Project owner approved H0 document creation only in E:\SpectoV. Scope is the eight-file manifest in the chat and build log. | — |
| D-02 | Deferred | Does viewing a stale row require re-verification? | Show a changed-since-viewed indicator. Mandatory re-verification would add a workflow gate. | H3-02, H4-01 |
| D-03 | Approved | H1 cross-device recovery boundary | Project owner approved on December 3, 2026. While A is disconnected, B can restore the last coherent server-acknowledged checkpoint. Until transfer, never-transferred edits are unavailable on B and locally confirmed edits remain recoverable only on A while its storage survives. Reopen scope and architecture separately if organizers require stronger recovery. | — |
| D-04 | Approved | Offline lease rights and duration | Project owner approved on December 3, 2026. A previously authenticated and authorized user-device profile has a 24-hour lease with server-authoritative expiry. See [approved policy and dependencies](#d-04-offline-lease-rights-and-duration). | — |
| D-05 | Deferred | How are pending work, revocation, sign-out and deletion handled? | Lock revoked data, protect sole-copy pending work, offer deliberate discard, and set a deletion and backup deadline. | H5-01, H5-02 |
| D-06 | Deferred | What are the history and expired-command rules? | Use proposed 30-day server windows and enforce command expiry server-side. Reconcile before issuing a fresh command. | H3-01, H5-02 |
| D-07 | Deferred | Which devices and conditions qualify published performance claims? | Name a physical pair and use AC-12 with disclosed samples and failures. | H6-01 |
| D-08 | Approved | Specification approval | Project owner approved on December 3, 2026, for exact SPEC.md SHA-256 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3. Scope includes the MVP, proposed architecture, recovery guarantees, approved D-03 boundary and acceptance criteria. D-02 and D-04 through D-07 are deferred to their respective implementation phases. | — |
| D-09 | Approved | Implementation plan approval | Project owner approved on December 3, 2026, for exact PLAN.md SHA-256 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07. Scope includes the phases, dependencies, H1-A through H1-E, H1-01 stop/go milestone and H6 demonstration sequence. | — |
| D-10 | Approved | Authorize H1 implementation | The project owner authorized Codex on December 3, 2026 to proceed sequentially from H1-A through H1-E, subject to the required evidence for each task, then stop at H1-01. All five final proofs must use one candidate revision. D-03 applies. Bound to exact SPEC.md SHA-256 `8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3` and PLAN.md SHA-256 `82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07`. Both files must remain byte-for-byte unchanged. H2 and later work, deployment, and publication require separate authorization. | — |
| D-11 | Open | Accept the demonstration candidate? | Review evidence, device envelope, and residual risks before public use. | H6-01 |
| D-12 | Approved | Authorize H2-01 only | On December 3, 2026, the project owner authorized Codex to implement and verify H2-01 only at the exact D-08 SPEC.md and D-09 PLAN.md fingerprints. D-04 applies. The owner requires the H1 regression suite, deterministic revision-bound evidence, independent read-only review, and a stop for owner review. D-02, D-05, D-06, and D-07 remain deferred. | — |
| D-13 | Approved | Offline lease continuity and H2 scope | Owner approved Option B and the successor roadmap direction on December 3, 2026. Exact revised document approvals and task authorizations are pending. | — |

## D-04 Offline lease rights and duration

The project owner approved D-04 on December 3, 2026, at repository revision 7b4b89b56d41e3f6ec9cb9644b42c50ede2d12f3. The decision applies to the offline lease policy for H2-01 and H5-01.

- **While valid.** A previously authenticated and authorized user-device profile has a 24-hour offline lease. It may read cached authorized information, create and edit private drafts, save drafts locally, and queue explicit Record Count commands for later synchronization. Setup, assignment changes, conflict resolution, and review require an online connection. The server determines expiry. Client activity and unverified device clocks cannot extend the lease.
- **On expiry.** Block further offline mutations and cached business-data access until online reauthentication succeeds. Preserve all pending drafts and commands locally, including their original operation IDs, payloads, and provenance. Keep work locked and clearly tell the user it is retained pending reauthentication. Never silently delete, overwrite, discard, or automatically upload pending work.
- **On reconnection.** Require online reauthentication and server-side revalidation of identity, session, tenant, assignment, stocktake status, and current authorization before synchronization. Resume only eligible pending work. Preserve unauthorized, revoked, and stale work for explicit handling. Current permissions always apply.
- **Remaining decisions.** D-05 governs sign-out, deletion, and retention. D-06 governs command expiry, receipts, idempotency, and retries. Both decisions remain deferred. D-12 records the separate H2-01 implementation authorization.

## D-12 H2-01 implementation authorization

The project owner authorized Codex on December 3, 2026. Verified entry revision: `2faa7ecec2857bcd8169c878e3be0ebef9bfa8b5`.

- SPEC.md SHA-256 `8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3`
- PLAN.md SHA-256 `82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07`
- Scope includes FR-04, FR-05, FR-06, NFR-01, NFR-03 and AC-04, AC-05, AC-06, AC-11, AC-13. Apply D-04 and preserve both approved documents byte for byte. The owner requires separate approval for changes to architecture, security, retention, or scope. Authorization ends at H2-01 and excludes later milestones, deployment, and publication.

## D-13 Offline lease continuity and H2 scope

On December 3, 2026, the project owner approved Option B and authorized documentation changes against entry revision `5773f85c40f290ce9128e0f812150c85060df2f6`. This amends D-04 and supersedes H2-01 and D-12 for future execution. Their original scope, approvals and evidence remain historical.

- The server-issued 24-hour deadline is the maximum. Expiry or loss of verifiable live continuity locks protected work. A warmed shell can reopen offline. Restoration requires online reauthentication and current server validation of identity, session, tenant, assignment, stocktake status and authorization. Restore only eligible records. Reconnection alone grants neither access nor upload.
- Fixture-only H2 uses an application-level lock. Direct inspection of plaintext browser-profile storage is outside its guarantee. Encryption, key recovery, production OIDC and production authority integration are deferred. Production protected recovery must stay disabled and fail-closed until separately authorized and implemented.
- The first qualification target is one physical Windows and Microsoft Edge configuration. Qualification is pending. Unqualified configurations offer only the static shell offline.
- Preserve private checkpoints and existing pending records with their payloads, operation IDs and provenance. H3 owns Record Count creation, delivery, receipts, idempotency and conflict resolution. D-03 applies. D-05 and D-06 remain deferred.
- Use transactional tab claims with owner tokens and epochs, independent forks, stale-writer fencing and wake revalidation. Fall back to read-only when safe ownership is uncertain, subject to the lease.
- H2-A through H2-E precede H2-02. H3-01 depends on H2-02. The owner approved roadmap direction only. Renewed D-08 and D-09 approvals and explicit successor task authorization are pending.

## D-08 and D-09 renewal for the H2 roadmap

On December 3, 2026, the project owner explicitly renewed D-08 and D-09 for the exact bytes below. The working files and committed blobs matched at approval recording entry a67352dabc62254a9a84fd03999902cc6a2b1bbe.

- D-08 approved SPEC.md SHA-256 `4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2`.
- D-09 approved PLAN.md SHA-256 `268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb`.

These approvals cover the identified document bytes. D-12 remains historical. Successor authorization for H2-A awaits a separate owner decision.

## D-14 H2-A implementation authorization

On December 3, 2026, the project owner authorized Codex to implement and verify H2-A only. Entry was main at a67352dabc62254a9a84fd03999902cc6a2b1bbe with the three existing unstaged renewal records.

- D-08 SPEC.md SHA-256 4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2.
- D-09 PLAN.md SHA-256 268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb.
- Scope is the compiled, versioned static shell and focused tests under FR-05, NFR-01, AC-05 and AC-11. Verify warm navigation, cold bootstrap, failed update preservation and static-only caching. Run affected H1 regressions and stop for independent read-only review and owner review. Product scope ends at H2-A. The owner prohibited committing and pushing.

## D-15 Sequential H2 implementation authorization

On December 3, 2026, the project owner authorized VS Code Codex as the implementation agent and designated writer for H2-A, H2-B, H2-C, H2-D, H2-E, and H2-02 in that order. At entry, clean local main, local origin/main, and live GitHub main all pointed to `07d27fa22457a06bceb323c1455857ed58efa780`. D-15 supersedes D-14's H2-A-only implementation boundary for future work. D-14 remains the historical H2-A authorization.

- D-08 approved SPEC.md SHA-256 `4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2`.
- D-09 approved PLAN.md SHA-256 `268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb`.
- Keep both approved documents byte-for-byte unchanged. Stop for owner review on a fingerprint mismatch or a consequential change. D-03, D-04 as amended by D-13, the approved architecture and recovery guarantees, and the D-05 and D-06 deferrals apply.
- Begin by reproducing H2-A on the committed full SHA. Every successor requires the preceding task's documented PASS, including revision-bound evidence and a separate independent read-only review. Preserve failed evidence and use the evaluation policy's repair budget. Stop if a required gate, review, physical qualification, or owner decision is missing. Prepare the review handoff if independent review is unavailable. If physical qualification requires owner interaction, provide the exact test procedure and wait for physical evidence.
- H2-02 requires one clean full-SHA integration candidate, all H2 and applicable H1 gates, physical-device evidence, production artifact and route checks, and final independent review. Stop at H2-02 for project-owner acceptance. H3 and later work, production authentication and protected recovery, at-rest encryption, key recovery, deployment and publication remain outside scope. Committing and pushing require separate owner instruction.

### Final H2 owner acceptance under D-15

On December 3, 2026, the project owner accepted Phase H2 in the Codex chat with the statement “I accept H2 at 1c5aad5868e0c93d19f865ae9f66728f3393f1f9”. This acceptance covers H2-A through H2-E and H2-02 on the frozen integration candidate. Independent H2-02 technical PASS by /root/h2_02_independent is recorded separately. See the build log and the local H2-02 evidence.

## H3 owner decisions and sequential authorization

On December 3, 2026 the project owner selected the following options in the H3 planning chat and instructed Codex to implement the resulting plan. D-02 and D-06 are approved for H3 in the scope below. Their earlier deferred entries describe H2.

- D-06 grants first execution strictly before 30 days from original server grant issuance. Keep outcomes through that deadline plus 30 days. Original actors may retrieve minimal outcomes after closure under current scoped historical-read authority. Preserve inconclusive late work for explicit reconciliation. The maximum 24-hour qualified live lease governs offline creation.
- D-02 uses a changed-since-viewed indicator and requires comparison and explicit choice before recording a stale private draft. Preserve the original base of a previously queued recording.
- Preserve distinct competing operations even at equal quantities. Mark the last official value contested. Choosing an existing observation resolves the current conflict version. A later eligible competitor opens a new version while preserving prior decisions. Retain supplied reasons. H3 adds no mandatory reason.
- An authorized Coordinator delegates a tenant-and-count resolution capability. Only an online, currently authorized nonparticipant may resolve.
- Codex is the sole designated writer. Local candidate and governance commits are authorized from product 1c5aad5868e0c93d19f865ae9f66728f3393f1f9 and receipts 99b2b7ae0159ffe384294a4750b4a0cd7a5f1e65. D-08 SPEC SHA-256 4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2 and D-09 PLAN SHA-256 268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb apply.
- H3-01 preserves stale commands pending H3-02. H3 covers basic gap recovery and H5 owns long-absence qualification. Independent test execution and separate read-only candidate review precede package PASS. H3-02 follows H3-01 PASS. Stop after integrated technical review for owner acceptance. Authorization is local only.

## H3 owner decisions after Windows qualification run 1796329071

On December 4, 2026 the project owner recorded the following in the H3 completion chat.

- G1 confirmed. Claude is the designated writer for the H3 work and its associated local commits.
- Reviewer independence approved on condition that the final candidate receives a separately launched read-only independent review session.
- S4 delegation provenance deferred to H5-01. Production resolver delegation management stays fail-closed until it is implemented and authorized.
- N-g approved for H3. Implement an accessible conflict inspection and resolution interface for unassigned Reviewers who hold a valid delegated resolution capability, keeping current online authorization, tenant and count scope, the nonparticipant rule, the current conflict version, commit-time revalidation, durable intent and original-ID recovery. This grants no resolution privilege beyond the delegated capability.
- Failure A in run 1796329071 (check-local.mjs:51) is a product behaviour change from H3-02 repair 1: the pre-queue shared-feed check persisted the shared-count cache before an aborted queue. Owner selected the product fix: compare with the shared feed in memory without persisting. The H3-01 probe assertion stays unchanged. Bounded H3-02 repairs remain exhausted; this change and N-g form a new owner-authorized candidate requiring complete candidate-bound qualification and a separately launched independent review.

## H3 owner authorization for final remediation

On December 4, 2026 the project owner authorized a new remediation cycle beyond the exhausted H3-02 repair budget, starting from b70df82093c9d3bec7c487ca023ac8ec214baaa6. Scope: diagnose and fix the physical recovery 403 without bypassing fingerprint or authorization checks; fix stale drafts reopening blank after reload (S1), silent replacement of unsaved input (S2) and resolution recovery after closed or expired attempts (S3); verify the unassigned Reviewer interface; fix further genuine defects found within approved H3 scope. Claude may modify product, IndexedDB, database, tests and qualification scripts and create local commits. Approved business decisions, tenant isolation, authorization, provenance, idempotency, offline guarantees, lease enforcement and production fail-closed behaviour must be preserved. Resolver delegation management stays deferred to H5-01. Complete candidate-bound Windows Edge and physical qualification and a new separately launched read-only review are required. No push, deployment or production change.

## H3 owner exception (December 4, 2026)

At 12:55 IST on December 4, 2026 the project owner stated "mark H3 complete with later check warning". H3 is accepted by owner exception at candidate 7ef3609e89e300f39c80737907727b3ca93ca6d3 (branch h3-record-count), LATER CHECK REQUIRED. This is not a passed qualification. Full Windows browser suite, physical test and independent review of 7ef3609 were not done. The run on 7ef3609 exited 0 for unit and production-artifact gates and then stopped at "Fixture port 55455 is not available". A cloud pre-check (Linux Chromium, PostgreSQL 16, substitute client build) passed 70 of 71 browser tests and 5 of 5 unit tests. Parent 71fb14d received RETRYABLE_FAILURE review and FAILED physical recovery. The last physical pass is d87deef.

Open items: qualify and review 7ef3609 or its successor; physical recovery lock after a successful exchange (cause unconfirmed; lease and fingerprint checks stay unchanged); SHOULD-FIX known expiry announced as unknown and stale Send dispatch; SHOULD-FIX older list overwriting closed with unknown; notes on separate Save with a stale local head, injected-epoch Open ordering, bundle transfer evidence limits and physical script differences; resolver delegation management and provenance remain deferred to H5-01 and fail closed.

## H4 authorization (December 4, 2026)

On December 4, 2026 the project owner replied "approved as recommended" to the H4 plan. Approved:

1. Claude is the sole writer for H4-01 and H4-02, with local commits on branch h4 from 7ef3609. Git lock and tracked-file replacement permissions are allowed. No push.
2. The H3 rules for stale views (D-02) and 30-day command windows and receipts (D-06) extend to H4, including setup and review commands. D-05 stays deferred and nothing is deleted.
3. Recording after Return requires fresh sign-in. The closure fence is unchanged.
4. Review requires a delegated Reviewer who recorded nothing in that count. Coordinator and Reviewer roles are fixture-seeded and production fails closed.
5. A variance is explained by a nonblank reason on the official observation. A conflict winner without one must be recorded again.
6. Recovery after restart may target the selected item, limited to one verified assigned item.
7. The two logged H3 SHOULD-FIX defects are fixed in H4 slice 0.
8. H4-01 and H4-02 receive one combined Windows qualification and independent review. The owner waives the requirement that H4-01 pass before H4-02 starts.
9. Severity: BLOCKING is a broken invariant, data loss, duplicate effect, access bypass or failed mandatory gate. Everything else is logged.

SPEC.md and PLAN.md remain byte-for-byte unchanged. Push, deployment, destructive database operations and spec changes need separate authorization.

## H4 owner acceptance (December 4, 2026)

The project owner wrote: "okay, approve H4 with this fix noted to get solved independently later".

H4 (H4-01 and H4-02) is accepted at **2ecf87e62001e1ef0b5d2ff83123936b110a0169** on branch h4. That is the last candidate with both a completed qualification and an independent review:
- automated run work/h4-qual/run-1796384346;
- physical run work/h302-qual/physical-1796384922;
- review work/h4-qual/INDEPENDENT-REVIEW-2ecf87e.md, disposition PASS.

Logged for an independent follow-up, not resolved by this acceptance:
1. **S-1 (2ecf87e review).** The existing-row pass-through in db/008 checks the row without locking it. Two concurrent direct-SQL sessions can add a line to an approved count. No application path can do this. A fix exists on branch h4-s1-followup at b1406463c52527c26ed498bb2ce598f4354b40e8, which is developmental only: not qualified and not reviewed.
2. **H2-B intermittent hang.** The H2-B browser test (tests/h2-b.spec.js:47) hangs to its 30-second timeout about 1 time in 7 with H4 client code. Results with H4 code: 3 failures in 20 isolated repeats, plus 1 failure in 87 in one full run. At the H4 base 3adb086 it passed 10 of 10. Every kit run of H4 passed it, and the cause is not yet found. A failure in a future kit run fails that run's mandatory gate.
3. The other open H4 items: S2 (a submitter can also approve the same count, decision 4 as written), S3 (focus in the reason field not restored), S4 (conflict blockers tested only at unit level), and the review NOTEs.

H3 remains accepted by owner exception, LATER CHECK REQUIRED. H5 may start from 2ecf87e. Nothing has been pushed or deployed.

## H5 owner decisions (December 4, 2026)

The project owner replied "Approve as recommended" to the H5 plan in the H5 planning chat, then authorized implementation after H4 acceptance ("lets start the implementation"). Approved:

1. **Separation of duties (H4 S2).** Approve and Return are refused to the submitter, to anyone with an assignment in that count, and to anyone who recorded in it. Enforced in `permits()` at commit.
2. **Delegation management.** Coordinator-only delegate and withdraw commands in the Coordinator's own tenant, for both `conflict_resolver` (deferred from H3) and `count_reviewer`, with receipts and append-only provenance (existing rows backfilled as "seed"). Self-delegation is allowed; the commit-time rules still apply. Delegation changes are refused on approved counts, which also guards `count_assignment`, `count_reviewer` and `count_change` on approved counts. Production stays fail-closed.
3. **D-05 for H5.** (a) Sign-out and revocation lock the account's local work and keep it, recoverable only after the same account signs in again and passes current checks. (b) The user may deliberately discard their own local pending work after a confirmation stating that it is the only copy and that discarding cannot be undone. (c) No server-side deletion in H5; a retention deadline is written down as policy only, and any deletion job needs separate authorization.
4. **Session registry.** Migration 009 adds a fixture-backed server session table, with sign-out and revocation as receipted commands. Production keeps no authenticator and fails closed.
5. **Old-worker fencing** covers both stale tabs or owners from a previous scope and stale service worker versions.
6. **Cross-tenant global line IDs** are a tenant-isolation defect, fixed in H5-01 by scoping the approved-count guards by tenant.
7. **H4 carry-overs in H5-01:** S4 API tests and the N6 role-fact lock. S3 (reason-field focus and caret) stays logged for H6. Refusals without receipts stay as they are.
8. **Authorization model.** Claude is the sole H5 writer, with local commits on branch `h5` in worktree `work/h5`, created from accepted H4 `2ecf87e62001e1ef0b5d2ff83123936b110a0169`. Dev PostgreSQL on port 55471. H5-01 is qualified and independently reviewed before H5-02 starts. A new `work/h5-qual` kit asserts unit and test:db counts, hashes its own scripts into the evidence, and compares the primary repository status before and after the run.
9. **Governance commits** only after checking the H4 follow-up chat's latest state.

SPEC.md and PLAN.md remain byte-for-byte unchanged. No push, deployment, destructive database operation or spec change.

### Correction to the H4 acceptance record (December 4, 2026)

Item 2 above says the H2-B hang "came with H4 client code". That is wrong.

The follow-up investigation found an environmental cause. After the test's forced Browser.crash, Edge sometimes restores the closed editor tab in the persistent test profile. The restored tab claims the draft, so the test's own tab correctly opens read-only, and the draft-picker clicks wait until the test times out.

The base 3adb086 fails the same way, 3 times in 30. The earlier "10 of 10 at the base" was a small sample.

No product defect is established. The H4 acceptance at 2ecf87e is unchanged.

### H5 decision 6 revised by the owner (December 4, 2026)

Decision 6 as first approved ("scoping the approved-count guards by tenant") could not be done without per-tenant line data, and went back to the owner (build log, slice 3). The owner replied in the H5 chat: "I approve Decision 6: snapshot approved reports per tenant. Implement tenant-scoped, immutable approved-report snapshots while preserving the authoritative shared inventory records." The owner required that one tenant cannot access another tenant's snapshots, that approval and report history stay independently auditable, that an approved snapshot cannot silently change when shared data changes, that current authorization and tenant checks apply to report access, and that H4 workflows and H3 behaviour stay intact.

Decision 6 now reads: **an approved report is a write-once snapshot per tenant**, taken in the transaction that approves the count. The shared inventory records and every H4 guard on them, including the freeze of the shared line's name and shelf, are unchanged. Implemented at 836c40c (build log).

## H4 follow-up owner decisions (December 4, 2026)

In the H4 follow-up chat the project owner decided:

1. **H2-B test fix authorized and closed at 1bbecad8ece67d1a5cb1f223829f61593b89313c** (branch h4-s1-followup). It changes how tests/h2-b.spec.js launches Edge, and nothing else: no assertion and no product code. Before the first launch, empty files stand in place of the profile's `Sessions` and `Sessions_Encrypted` folders, so Edge records no tabs to restore after the test's forced crash.
2. **The 30-second test limit stays.** The kit runs on a quiet machine: other Edge test sessions stopped, and ports 4173 and 4174 free.
3. **H2-E:45 is a known intermittent browser and environment limitation that predates H4.** It is not investigated further and not modified for now.
4. **Reporting rule for the kit.** Preserve any H2-E failure evidence. If H2-E fails only while the browser is closing, after all of its assertions have passed, report it separately as this known limitation, and do not report a complete qualification PASS. If a product assertion or any other mandatory check fails, report the actual blocker.
5. **After the kit, a separately launched read-only independent review.** No push or deployment. The owner's priority is completing H4's actual functionality.

H4 stays accepted at 2ecf87e on branch h4. The follow-up candidate (S-1 and the H2-B test fix) needs qualification, review and owner acceptance.

## H4 follow-up owner acceptance (December 5, 2026)

The project owner wrote: "As project owner, I accept the H4 follow-up candidate `1bbecad` with SF-1 formally recorded as a known, non-blocking limitation for future remediation."

1. **Accepted:** the H4 follow-up at **1bbecad8ece67d1a5cb1f223829f61593b89313c**. It contains S-1 (b140646) and the H2-B test-launch fix (1bbecad).
   - Qualification: automated run work/h4-qual/run-1796409944 and physical rerun work/h302-qual/physical-1796410875, both complete.
   - Review: independent read-only review work/h4-qual/INDEPENDENT-REVIEW-1bbecad.md, **PASS** with no BLOCKING finding.
2. **SF-1 is deferred** as a known, non-blocking database-hardening issue. It is not to be fixed now, and completed H4 work is not reopened for it.
   - The approved-count guards in db/008-lifecycle.sql read the count's status without locking the shared_count row.
   - A direct-SQL insert that races the count's approval can therefore still land in the approved count.
   - Normal application writes stay protected, because they serialize through the count row lock (server/counts.ts and server/recordings.ts).
   - It predates the follow-up.
3. **Integration, local only.** The accepted baseline and the follow-up history are preserved.
   - Local annotated tags: h4-accepted-2ecf87e (2ecf87e) and h4-followup-accepted-1bbecad (1bbecad).
   - Branch h4 was fast-forwarded from 2ecf87e to 1bbecad, after these checks: 2ecf87e is an ancestor of 1bbecad, the history is linear, work/h3 is clean, and h4 is not checked out in any worktree. The update was atomic and conditional on h4 still being at 2ecf87e.
   - Branch h4-s1-followup is kept. Branch h5 is unchanged; it still starts from 2ecf87e and does not yet contain the follow-up.
4. **Priority:** continue H5 and prepare the hackathon demonstration.

No push or deployment. SPEC.md and PLAN.md are unchanged. H3 remains accepted by owner exception, LATER CHECK REQUIRED.

## H5 D-05 (c) retention deadline deferred by the owner (December 5, 2026)

The H5-01 review of 3db00ef (work/h5-qual/INDEPENDENT-REVIEW-3db00ef.md, finding R-6) found that no retention deadline is written down for H5 decision 3 (c). To the question "What should the D-05 (c) retention deadline be?", the project owner answered: "Defer it explicitly".

1. **Deferred.** No retention deadline value is set for H5. Item 3 (c) is satisfied for H5-01 by this explicit deferral. It is not met by a value.
2. **Unchanged, and still binding:**
   - H5 deletes no data on the server.
   - The H5 tables keep refusing DELETE and TRUNCATE.
   - Any deletion job, now or later, needs separate owner authorization.
3. **Later.** A retention deadline must be set as written policy before any deletion job is proposed. It may be set at any time.

This records the deferral only. It is not an acceptance of H5-01. No push or deployment. SPEC.md and PLAN.md are unchanged.

## H5-01 owner acceptance (December 5, 2026)

To the question "Do you accept H5-01 at 3db00ef?", the project owner answered: "Accept H5-01".

1. **Accepted:** H5-01 at **3db00ef9f4099fef8b5da0812ffb3afdc0c11f61** on branch h5 (work/h5). The commit history is:
   - 3db00ef: the review fixes B-1, S-1 and S-2;
   - its parent 5b2f4e4: a merge of slice 6 eb35efb and the accepted H4 follow-up 1bbecad;
   - from accepted H4 2ecf87e, slices 0 to 6.
   - **Qualification:** automated run work/h5-qual/run-1796449657 (full 126/126) and physical-1796450249, both complete and in sequence.
   - **Review:** work/h5-qual/INDEPENDENT-REVIEW-3db00ef.md, HUMAN_DECISION_REQUIRED only for D-05 (c), with no BLOCKING or SHOULD-FIX finding. The owner has since deferred D-05 (c).
   - **Superseded:** the previous candidate 5b2f4e4. Its review was RETRYABLE_FAILURE. Its physical failures physical-1796442179 and physical-1796443919 stay on record, with the cause not established.
2. **Known, non-blocking, for H5-02 or later:**
   - R-1: a resume broadcast can end a later session's tabs.
   - R-2: no test pins the session key in the grant signature.
   - R-3 / N-7: sign-out cannot start offline.
   - R-4: another account's pending sign-out waits on the device.
   - N-4: trust proxy behind TLS termination.
   - N-5: reads are checked at admission only.
   - N-6: the snapshot backfill is not in owner evidence.
   - N-8: the discard confirmation does not name unknown-outcome commands.
3. **Still in force:**
   - D-05 (c) is deferred, with no server deletion.
   - SF-1 is deferred.
   - H3 is accepted by owner exception, LATER CHECK REQUIRED.
4. **Next:** H5-02 may start from 3db00ef.

No push or deployment. SPEC.md and PLAN.md are unchanged. No tag or branch was created or moved by this record.

## H5-02 slice plan approved by the owner (December 5, 2026)

The writer proposed an H5-02 slice plan (revision 1). The owner had it reviewed read-only, then said "Revise as reviewed". To revision 2 the project owner answered: "Approve revision 2". The approved plan is work/H5-02-slice-plan.md, revision 2, with SHA-256 `1702e4e5771b2ece7f1b697de19240e761fcec261f2a746ad459eb9f9791a1db`.

Approved, as written in section 2 of that plan:
1. **Q1 Controlled time.** No clock seam in product code. Windows are tested with fixture-signed back-dated grants. Receipt availability is tested with receipt rows the fixture inserts already aged, against the real database clock. Session and lease expiry use the existing back-dating fixture controls. The browser uses Playwright `page.clock`.
2. **Q2 Cursor freshness.** The server's change and snapshot behaviour is unchanged. On the client, a cached shared view locks with the lease and is refreshed from a snapshot after reauthentication, before use. A rebase replaces only the shared view, never drafts, the outbox or private branches.
3. **Q3.** Time-based expiry of server checkpoints is deferred. AC-10 "checkpoint expiry" is covered by:
   - lease-locked local checkpoints;
   - server checkpoints not offered after an item revision change;
   - checkpoints written by a newer schema.
   No migration.
4. **Q4.** The fixture retires a line only with the existing `stocktake_item.stocktake_open=false`, on an open count, and never deletes. The user sees that the line is no longer open for counting, and a read-only draft. They reach the parent count only while authorized for it; otherwise they see the generic locked message. Losing an assignment shows a different message.
5. **Q5 D-06 for H5-01 commands.** Sign-out, revocation, delegate and withdraw keep the existing rule:
   - first execution only while now < issued + 30 days, where issued is the sign-in time of the session that fetched the grant;
   - an identical retry gets the receipt while available_until (issued + 60 days) is later than the database clock, and the caller is authorized;
   - after that, 410 with no effect.
6. **Q6 Offline sign-out (R-3 / N-7).**
   - Offline sign-out locks every tab of the account at once and says the server has not been told yet.
   - What is kept: a local marker, with no grant.
   - Back online, the sign-out is sent only if the browser still presents the same account and no sign-in has happened since.
   - Unlocking needs a fresh sign-in.
   - R-1 is fixed with it.
7. **Q7 Work no longer permitted after a rebase.** It stays locked and is never uploaded. If the same account gets access back, a fresh validation restores it. Discarding it needs only a current session of the same account, not access to the item. The confirmation shows how many drafts and unsent commands there are, including those with an unknown outcome (N-8), without their contents. This extends D-05 (b).
8. **Q8 Cleared browser data.** The app shows neutral wording that names nothing as lost, and lists the synced drafts the server offers. No persistent-storage request in H5-02.

Carried notes: R-1, R-2, R-4, N-6 and N-8 are folded in. R-3 / N-7 is handled by Q6. N-4 and N-5 stay logged. Logged, not in scope: on an open count, a direct-SQL DELETE of a count_assignment row also deletes that user's server checkpoints (ON DELETE CASCADE in db/002 and db/003), like SF-1.

Still in force: D-05 (c) is deferred, with no server deletion, and DELETE and TRUNCATE stay refused; SF-1 is deferred; H3 remains LATER CHECK REQUIRED. No push or deployment. SPEC.md and PLAN.md are unchanged.

## Production pilot: ownership and device policy (December 5, 2026)

Separate from H5-02 and H6. The owner had Claude take over the production pilot from Codex. Branch `prod-pilot`, worktree `work/prod`, based on accepted H5-01 `3db00ef`. Codex's uncommitted foundation was adopted unchanged as `723307f`. The H5-02 and H6 records, the qualification kit and `work/h5` are unaffected. The accepted H5-02 revision is merged into `prod-pilot` when it lands. No push and no deployment.

Owner decision, second pilot device: **online only.**
1. Laptop A is enrolled for the tenant and is qualified for protected offline work, under the unchanged 24-hour lease and recovery rules.
2. Tablet B, like any other signed-in browser, is online-only:
   - it may work while connected;
   - protected work locks as soon as it is offline or fails a server check;
   - its saved work stays on the device;
   - it is refused protected offline editing, offline command queueing and protected recovery.
3. Neither device is primary. The server stays the synchronization point. Explicit sync, current authorization, checkpoint acknowledgements and the existing conflict rules stay mandatory. Connectivity, sign-in and device switching never upload pending work by themselves.

Implemented at `cec7c31` on `prod-pilot`:
- server and client: an additive `'online'` device profile and lease kind; existing qualified and unqualified profiles are unchanged;
- production: device enrollment by a one-time code.

Verified in `production/pilot-devices.spec.mjs`: Laptop A → Tablet B → Laptop A in two separate Edge profiles over HTTPS with OIDC sign-in, 3 of 3 runs. Both observations were kept in one conflict, which a delegated resolver settled. The full H-phase browser suite later passed at `cec7c31`: 126 of 126 in Edge, on a freshly seeded database, run alone once ports 4173 and 4174 were free.

Not changed by this decision: the H5 physical qualification and its fixture profile, SPEC.md and PLAN.md.

## Production pilot: automatic offline work and sync (December 5, 2026, second decision)

Asked during the StateSync audit, the owner chose, for the hosted production server:
1. **Every signed-in device works offline.** Each device gets the same 24-hour offline lease, with no enrollment. This replaces the Laptop A / Tablet B decision above. The lease, revocation, reauthentication, recovery and conflict rules are unchanged. The Offline devices page is removed from navigation, and enrollment no longer changes the lease.
2. **Counter drafts are automatic.** They save on the device as they are typed and sync to the account by themselves whenever online. The user's other device opens the latest synced draft by itself. Drafts stay private and have no business effect.
3. **Queued recordings send by themselves** after reconnecting. Record Count stays the user's explicit act. Delivery uses the same server checks, receipts and conflict handling as the Send button. A recording whose outcome is unknown is looked up first and then retried under the same operation ID: the accepted identical retry, which receipts keep to one effect.

Scope: active only where the server answers `/api/workspace`, which is the hosted production server. The H-phase test server keeps the explicit buttons, so the accepted H1 to H5 suites still verify the underlying rules unchanged.

This supersedes, for the hosted product only, SPEC.md's "Synchronization requires explicit action" and decision item 3 above ("never upload pending work by themselves"). Unchanged and still true:
- a device that another device has displaced as the active editor is locked and must sign in again before anything is sent;
- expired commands never execute;
- competing recordings are kept for a resolver.

SPEC.md and PLAN.md are not edited. Verified by `production/pilot-auto.spec.mjs`, which replaces `pilot-devices.spec.mjs`.

## Production pilot: roles, 7-day sessions and submission rules (December 5, 2026, third decision)

Asked while building role-based screens, the owner chose, for the hosted production server only (`server/policy.ts`, switched on by `production/start.mjs`; the H-phase test server keeps every accepted H1 to H5 rule):
1. **Account roles.** The Coordinator picks a role at invite (Counter by default, Reviewer, Conflict resolver or Coordinator) and can change it on People; it applies at the person's next request. The role decides the interface (dashboard and navigation) and who appears in each picker. Per-count assignment and delegation still decide which counts a person works on, and every server authorization check is unchanged. The Coordinator role is kept in step with `count_coordinator`. Migration `016-production-roles.sql`.
2. **Re-editing after Submit.** Only after the Reviewer returns the count, and with no fresh sign-in after a Return. Record and resolution grants carry their own minting time, so a grant fetched after the Return passes the closure fence, while commands queued before the count closed are still refused as closed.
3. **Sessions and the offline lease.** The sign-in lasts 7 days in the same browser. The offline lease runs 24 hours from the last server contact, never past the session's end. Cause of the reported 2 to 3 minute "logout": not the cookie (24 h), but the client's continuity check, which locked protected work when a background tab, a sleeping device or a frozen phone page paused its timers. While online and inside the lease, such a lock is now re-checked with the server (`/api/session/grant`) instead of asking for a sign-in. Still needing a fresh sign-in: offline beyond the lease, a server refusal, sign-out, revocation and a device displaced as the active editor.
4. **Variance reasons.** The server refuses Record Count for a quantity that differs from the expected one without a reason (422 `reason-required`), and still blocks Submit. The Reviewer gives a reason only when returning a count; Approve needs none.

Also: the product is shown as **InventoryStocks**. Internal identifiers (cookie names, storage keys, database, repository) keep the SpectoV name so existing sessions and device work survive.

This supersedes, for the hosted product only, decision 3's fresh sign-in after Return and the 24-hour session. SPEC.md and PLAN.md are not edited.

Follow-up the same day (owner request): **offline means offline for the whole 24-hour lease, on every device.** The app shell's install fetch is no longer redirected to sign-in (it never installed on the hosted site, so nothing opened offline). Each screen keeps its last server answer on the device (`client/offline.ts`) and opens from it offline, with the lease counting down by the device's clock to the same deadline; an open page that loses its connection keeps working instead of locking. A clock set back, a passed deadline, sign-out (which clears what was kept) or another account still end it. Queued recordings and drafts send by themselves once online, under the unchanged server checks.

Second follow-up the same day (owner request): **a tab left in the background stays signed in for the whole 7 days.** The session was already 7 days (persistent cookie, no idle timeout), but a background page that had locked itself only reloaded within 24 hours of its last server contact and only on pageshow or resume, so it could sit on the locked screen and look signed out. Now a page that held a lease and has locked reloads whenever it is shown again while the device is online, and the server decides from the session cookie. Offline past the deadline, sign-out, revocation and an expired session still stay locked. Also on the hosted site, a new app version takes over at once instead of waiting for every open tab to close, so a deploy shows on the next load.

Third follow-up the same day (owner request): **a locked page on the hosted site recovers by itself while the session lives.** Background tabs were still locking after 4 to 5 minutes (Chrome freezing or discarding the tab, or a renewal hitting a brief server error, locked the page and only some paths reopened it). Now a hosted page that locks asks the server whenever it is visible with a connection (on locking, on returning to the tab, on focus, on reconnecting) and reopens if the session cookie is still live, at most once every 15 seconds; a 5xx during renewal counts as no connection rather than a refusal. A signed-out, revoked or expired session still answers 401 and the page stays locked, and a sign-out in progress or pending holds recovery off.

Same day (owner request): **Counts replaces New count for the Coordinator.** It lists every count with Edit assignments and Count sheet, above the create form. On the hosted server a Coordinator can also take a counter off a line of an open count (the assignment is deactivated, never deleted; recordings already made stay). Assign still adds.

Fourth follow-up the same day (owner report: still signed out within minutes of minimising, Counts unchanged). **Root cause:** every hosted-only client behaviour depended on a device flag that only the count editor ever set, so a Coordinator, Reviewer or resolver browser that never opened the editor ran in H-phase mode: a minimised tab whose timers Chrome slowed failed the continuity check and locked with no renewal or recovery, and the Counts list was hidden. **Fix:** the hosted server marks every response with a `spectov-hosted` cookie (readable, no authority) and one shared client check reads it, so the hosted behaviour holds from the first page on any screen. Reproduced locally: without the flag a 6.5-second timer gap locked the page; with it the page renewed and stayed open.

Same day (owner request): **sign-in always opens the role dashboard** (the login redirect carries a marker that skips moving to the last screen from another device), and **a pop-up announces a new task** (lines assigned, a count returned, a count submitted for review, a new conflict), checked every 30 seconds and on returning to the tab, with a system notification when the tab is hidden and the person turned notifications on from the profile menu.

## Production pilot: plain-language screens, own colours and phone layout (December 6, 2026)

The owner asked for clearer screens for new users, an original look and a working phone layout. For the hosted production server only (H-phase test texts stay unchanged, gated by `hostedDevice()`):
1. **Overview and Back.** Every role's first link is "Overview" (its dashboard). Every page except the Overview has a Back button: it returns to the previous page of the app, or to the Overview when the page was opened directly. Server pages (People, Catalog) have the same button.
2. **Plain wording.** Each page has a title and a one-line explanation under it; dashboards open with a short "How it works" guide that can be closed (remembered per device). The count page uses numbered sections: "1 Choose who counts each line", "2 Choose who checks the count"; change history is folded away.
3. **Colours "Kraft & Pine"**, replacing the Flipkart-like blue and yellow: pine-ink header `#1C3A33`, pine actions `#2F6B5A`, kraft-paper page `#F4EFE6`, marigold highlights `#E9A23B`, clay main action `#B5502C`. The app icon uses the same colours.
4. **Phones (640 px and narrower).** Tables become one card per row, each value labelled with its column; the header links share the width so all fit.

## Production pilot: view-only tabs follow the synced draft (December 6, 2026)

The owner reported a phone tab that opened a line read-only and never showed the values typed on the laptop. Cause: the accepted rule keeps one editing tab per line on each device (another tab on the phone held the line), and the hosted live sync ran only in that editing tab. Now, on the hosted server only, a view-only tab also refreshes every few seconds and shows the newest draft synced from any device, for display only (it saves and claims nothing). Its notice says in plain words why it is view only and how to edit here (close the other tab, or Take ownership). The one-editor-per-device rule is unchanged.

## Production pilot: one editor at a time across devices (December 6, 2026, second decision)

The owner asked that the same work opened on two devices never be editable on both: "the later one should be read only by default with an option of take ownership", with the same syncing everywhere in the app. This replaces, on the hosted server only, the December 5 rule that let every device edit and opened the newest synced draft by itself (two editors adopting each other's drafts is what made sync stop after the first update).
1. **One editor.** For each account and screen (a count line, Create a new count, a count's assignments, its Reviewer and resolver choices, and the resolver's screen), the first tab to open it edits it. Any other tab or device opening the same screen is view-only: inputs are read-only or inert and it saves nothing. Table `production_editor` (migration `017-production-editor.sql`), endpoint `/api/editor`. The editing tab renews its hold every 5 seconds; the hold ends when that tab closes, or lapses after 2 minutes without renewal (device asleep).
2. **Follow.** A view-only screen shows the editor's synced work within a few seconds.
3. **Take ownership.** Moves the hold to this tab; the previous editor becomes view-only within seconds and follows.
4. **Offline.** A tab that cannot reach the server edits as before, so offline counting is never blocked. Navigation-only state (which screen is open, sheet filter and sort) is not locked. The People and Catalog pages submit each change at once and have no drafts to lock.

## Production pilot: welcome page and signing-out screen (December 6, 2026, third decision)

The owner asked for a proper first page before sign-in ("with my logo on centre and animations of moving containers", explaining the app, with a sign-in option) and a sign-out page that says it is signing out and is taking you to sign-in. Hosted server only; the H-phase texts are unchanged.
1. **Welcome page.** `/welcome` (`production/welcome.mjs`) shows the logo in the centre, a short tagline, four steps (Count, Sync, Settle, Approve) that light up in turn, a laptop-to-phone sync animation, a conveyor of moving containers, and "Sign in with Google" (to `/login`). On phones the sign-in button comes straight after the tagline. Motion stops for people who ask their device for reduced motion. A visitor who is already signed in goes on to their Overview.
2. **Where signed-out visitors land.** The app's entry page without a session, the "Try again" link after a failed sign-in, and a locked page (online, hosted) now go to `/welcome` instead of straight to Google. A locked page waits while a sign-out is still being confirmed, so a live session never bounces back into the app.
3. **Signing out.** The screen after sign-out shows "Signing you out…", then "You are signed out · Taking you to the sign-in page…" and opens `/welcome` after about 1.6 seconds. It stays put with an explanation when the sign-out is offline or not yet confirmed. The server serves this page with or without a session (it reads no account data). Sign-out and revocation themselves are unchanged.

## Production pilot: offline edits win back the screen on reconnecting (December 6, 2026, fourth decision)

The owner reported that edits made offline (loose units, a variance reason) vanished on reconnecting and never reached the other device, and asked that offline edits reach the server and sync to the other devices, with nothing else changed. Cause: an editor hold lapses after 2 minutes without renewal, and a device that is offline cannot renew it, so the other device took the screen; on reconnecting the first device opened view-only, showed the other device's last synced draft and synced nothing. Hosted server only.
1. **Mark.** Input typed while offline is marked on that device (the count line; for the other screens, their saved work) until it is synced.
2. **Reclaim.** Reconnected, a tab with marked work that is still unsynced takes the screen back instead of becoming view-only. Its work then syncs as usual, and the other device becomes view-only and follows it. The mark clears once the work is synced, or once a recording has overtaken it.
3. **Unchanged.** Online editing, Take ownership, view-only follow, the draft and recording rules, and the conflict choice on the other screens all stay as they were. The newest synced work wins, as before.


## Production pilot: permanent removal of a member (December 8, 2026)

The owner explicitly authorized implementation and push of Feature 1 on `prod-pilot`: a Coordinator may permanently remove a joined or disabled member from that tenant.

1. The action is available only to an enabled Coordinator in the same tenant. It refuses self-removal and refuses removal of the last enabled Coordinator. Coordinator administration writes are serialized per tenant.
2. Removal is serialized with verified OIDC account lookup and with the member's in-flight requests. It advances the server-side revocation watermark, ends active sessions, writes an immutable retired-user-ID record, anonymizes invitation-email history, and deletes the `production_account` membership mapping.
3. A retired user ID cannot be used again by application or direct database insert/update paths. The same Google email may be invited again with a new user ID; historical invite rows no longer retain that email.
4. Scope and retention: this is an explicit membership/access operation, not a general retention job. It retains private workspace and editor rows, session and revocation history, assignment/delegation provenance, stocktake records, conflict records, approved reports and audit history. No deletion job or bulk historical purge is introduced. The retired ID prevents retained per-user data or grants from being inherited by a replacement member.
5. This authorization is limited to `prod-pilot`. It does not authorize a `main` promotion or a separate release/deployment action.
