# SpectoV implementation plan

**H2 revision candidate. Exact plan approval and task authorization are pending.**

[Specification and original requirement map](SPEC.md) · [Open decisions](docs/harness/decisions.md) · [Evaluation policy](docs/harness/evaluation-policy.md)

Judging weights are **T** Technical Implementation 25%, **I** Innovation & Originality 20%, **P** Problem Solving & Impact 20%, **U** User Experience 15%, **S** Scalability & Feasibility 10%, and **D** Presentation & Demonstration 10%. First listed is primary. These are evidence priorities.

| Task | Depends on | Requirement IDs | Acceptance IDs | Judging | Proposed executable gate and observable evidence |
|---|---|---|---|---|---|
| H0-01 | — | FR-01–FR-10, NFR-01–NFR-05 | AC-01–AC-15 | S, T | Git and Markdown audit. Check exact manifest, statuses, dependencies, IDs, decisions and coverage. See checkpoint. |
| H1-A | H0-01 | FR-02 | AC-02 | I, T, U | Scaffold the React/TypeScript/Vite client and Node.js/TypeScript/Express service, minimal PostgreSQL configuration, migration and repeatable seed, unit runner and Playwright setup. One stocktake, shelf and item: expected 30, frozen pack size 12. Enter 2 cartons and 3 loose units in the minimal editor. Assert preview 27 and blank official quantity. Preview portion only. Fixture identities provide no production authentication proof. |
| H1-B | H1-A | FR-04, NFR-03 | AC-04, AC-06, AC-13 | T, I | Local portions only. Preserve raw inputs and focus. Delay or abort the IndexedDB transaction around commit. Assert “Saved on this device” only after commit and reload exactly one complete generation. |
| H1-C | H1-B | FR-06, FR-09 | AC-06, AC-09 | T, I | Publication and access portions only. Delay prerequisite acknowledgment and verify no premature publication. Acknowledge only the exact eligible generation, distinct from local confirmation. Authorize from a verified server-side principal. Treat client-supplied user and tenant IDs as untrusted input and never as proof of identity. In the test environment, use isolated users and tenants to verify that forged IDs grant neither listing nor direct private reads. Exclude any test-only authentication adapter from the production build so it cannot be enabled there. This gate provides checkpoint authorization evidence. Production OIDC integration is outside this proof. |
| H1-D | H1-C | FR-04, FR-06, NFR-03 | AC-04, AC-06, AC-13 | U, I | Restoration and branch portions only. B selects the acknowledged parent and restores item, calculator mode, raw operands and semantic focus. Save B as a child branch. Advance both sources independently and assert both heads survive. |
| H1-E | H1-D | FR-02, FR-04, FR-06, FR-09, NFR-03 | AC-02, AC-04, AC-06, AC-09, AC-13 | I, T, P, U | Integrate the preceding partial proofs in two isolated profiles. Compare blank versus zero, alter catalog pack size, keep disconnected A’s new edits local while B resumes acknowledged 27. Check server isolation, independent branch heads, and database quantity and event count. |
| H1-01 | H1-E | FR-02, FR-04, FR-06, FR-09, NFR-03 | AC-02, AC-04, AC-06, AC-09, AC-13 | I, T, P, U | Single stop/go milestone. Review all five subtask proofs on the same candidate revision. B restores acknowledged preview 27 and edits it to 28. A and B retain independent private branches. Query the database for blank official quantity and zero Record events. |
| H2-A | H1-01 | FR-05, NFR-01 | AC-05, AC-11 | T, U, S | Serve the compiled versioned static shell. Verify warm offline navigation, cold bootstrap, and a failed upgrade that leaves the previous complete shell usable. Inspect Cache Storage for static assets only. |
| H2-B | H2-A | FR-04, NFR-01, NFR-03 | AC-04, AC-06, AC-11, AC-13 | T, P, U | Use persistent fixture profiles with v1 active and archived heads. Hold or abort a write, inject quota failure, interrupt an upgrade and kill the browser. Confirm only on transaction completion. Verify whole generations, intact archives, preserved incompatible records and exact latest confirmed bytes independently of the unlock UI. |
| H2-C | H2-B | FR-04, FR-06, NFR-03 | AC-04, AC-06, AC-13 | T, P, U | Race a duplicated editor, save and takeover in both orders. Check owner token, epoch, source and generation transactionally. Exercise stale archive activation and wake. Verify independent forks, no changes from a rejected writer, and read-only fallback when ownership is uncertain. |
| H2-D | H2-C, D-04, D-13 | FR-05, NFR-01, NFR-03 | AC-05, AC-11, AC-13 | T, P, U | Confirm two offline edits under a valid fixture lease. Test delayed grants and timers, expiry and rollback. Record the physical Windows device, OS and Edge builds and results for sleep, hibernation and restart. Require verifiable elapsed time before enabling protected offline editing. Verify locked startup and shell-only access on unqualified configurations. |
| H2-E | H2-D, D-03, D-13 | FR-04, FR-05, FR-06, FR-09 (partial), NFR-01, NFR-03 | AC-04, AC-05, AC-06, AC-09 (partial), AC-11, AC-13 | T, P, U | With two profiles, exercise fresh fixture reauthentication, each required server check, denial and stale responses. Restore only eligible work and preserve original pending bytes and IDs. Verify zero automatic uploads, explicit sync, exact acknowledgment, and only acknowledged 27 on B while A holds private 28. Confirm production protected recovery fails closed. FR-09 and AC-09 evidence is limited to fixture-backed reconnect revalidation for protected recovery and explicit sync. H5-01 owns the broader permissions matrix. |
| H2-02 | H2-A through H2-E | FR-04, FR-05, FR-06, NFR-01, NFR-03 | AC-04, AC-05, AC-06, AC-11, AC-13 | T, P, U, S | Stop/go on one clean full SHA. Rerun all H2 gates and H1 regressions, including NULL official quantity and zero Record events. Bind physical-device evidence, check production artifact and routes for fixture and fault controls, obtain independent read-only review, record the build log and checkpoint, then stop for owner review. |
| H3-01 | H2-02 | FR-02, FR-06, FR-08, NFR-03 | AC-06, AC-08, AC-13 | T, P, S | Transaction and sync integration tests. Duplicate Record Count produces one durable effect. Drafts and reads produce zero. |
| H3-02 | H3-01 | FR-07, FR-08, NFR-03 | AC-07, AC-08, AC-13 | P, T, I | Database concurrency and browser test. Two same-row observations survive, then converge after one explicit resolution. |
| H4-01 | H3-02 | FR-01, FR-02, FR-03, FR-04 | AC-01, AC-02, AC-03, AC-04 | P, U, T | Domain unit and browser workflow suite. Show frozen baseline, discrepancy reasons, filtered Back navigation, and blocked submission. |
| H4-02 | H4-01 | FR-03, FR-04, FR-08, FR-09 | AC-03, AC-04, AC-08, AC-09 | T, P, I | Review and lost-response integration/browser suite. One audited Submit, Return or Approve effect, valid fallback, and final report. |
| H5-01 | H4-02 | FR-05, FR-09, NFR-04 | AC-05, AC-09, AC-14 | T, P, S | Role and tenant API matrix plus browser lease, revocation, switch, sign-out, and stale-worker tests. Complete the broader FR-09 and AC-09 permissions matrix beyond H2-E reconnect revalidation. Cover direct private reads across users and tenants, revocation, downgrade, account and tenant switching, sign-out and old-worker fencing. Show correct lock or preservation. |
| H5-02 | H5-01 | FR-06, FR-08, FR-09, FR-10, NFR-01, NFR-03 | AC-06, AC-08, AC-09, AC-10, AC-11, AC-13 | S, T, P | Controlled-clock, migration and expiry suite. Show protected pending work after authorized rebase and no expired replay. |
| H6-01 | H5-02 | FR-01–FR-10, NFR-01–NFR-05 | AC-01–AC-15 | D, T, U, S | Full regression, keyboard flow, timing runs and three physical-device rehearsals. Show revision-bound proof and actual timings. |

## H1 authorization prerequisites

H1-A may begin only when all five conditions hold. The task table lists technical dependencies separately.

1. H0-01 passed its document gate.
2. D-03 was approved by the project owner on December 3, 2026. B can restore the last coherent server-acknowledged checkpoint while A is disconnected. Never-transferred changes are unavailable to B and locally confirmed changes survive only on A until transfer, subject to local storage survival. Stronger organizer requirements require a separate scope and architecture decision.
3. D-08 requires explicit project-owner approval of the exact SPEC.md SHA-256.
4. D-09 requires explicit project-owner approval of the exact PLAN.md SHA-256.
5. D-10 requires the project owner to explicitly authorize H1-A through H1-E and H1-01, referencing both approved fingerprints.

## H2 authorization prerequisites

H2-A through H2-E and H2-02 are the active H2 roadmap. The historical H2-01 record below is non-executable. H1-01 remains the verified entry milestone. The owner must separately approve the revised SPEC.md and PLAN.md SHA-256 fingerprints and authorize each successor task in sequence. Bind commands, fixture, target and expected evidence before starting the authorized task. Physical qualification gates live offline editing in H2-D.

## Historical H2 authorization

H2-01 is historical and non-executable. D-13 supersedes it for future execution. The original scope below records the task bound to [D-12](docs/harness/decisions.md#d-12-h2-01-implementation-authorization).

| Task | Depends on | Requirement IDs | Acceptance IDs | Judging | Proposed executable gate and observable evidence |
|---|---|---|---|---|---|
| H2-01 | H1-01 | FR-04, FR-05, FR-06, NFR-01, NFR-03 | AC-04, AC-05, AC-06, AC-11, AC-13 | T, P, U | Browser offline, forced process termination, quota/abort and tab-claim suite. Show a warmed A restores local edits while B has only the acknowledged draft. |

## Phase boundaries and approval

- **H0** establishes the eight documentation files. The build log records verification and the checkpoint records the next authorized action.
- **H1** ends at the unfinished-editor proof. Wider stocktake development depends on H1-01 passing.
- **H2** adds offline persistence and browser resilience. D-13 limits H2 to an application-level lock and fixture-backed recovery. Preserve checkpoints and existing pending records. H2 ends at H2-02. **H3** owns explicit Record Count command creation, delivery, receipts, idempotency and conflict resolution after the applicable decisions. **H4** completes stocktake and review workflows. **H5** hardens privacy, retention and long-absence recovery. Each task observes the blocking decisions in the decision register.
- **H6** verifies the demo candidate. Keep the fault adapter external to production and verify its absence from the production artifact and route inventory. Use two isolated persistent profiles if the tablet fails, or a prior recording labeled with its tested revision. Deployment and publication require separate approval.

Product gates are specified now. Bind exact executable commands and fixtures in the task record when the relevant test runner exists. Task completion requires the evaluation policy and applicable human approval.

## H6 demonstration sequence

1. On A, open the stocktake and calculate preview 27.
2. Save and synchronize the private checkpoint. Wait for server acknowledgment of that coherent generation.
3. Disconnect A from the network.
4. Change A’s preview to 28 and explicitly select Record Count. Persist the recording command locally as pending.
5. Close all browser windows normally on A.
6. Still offline, reopen the same persistent profile on A and show the locked static shell. Explain that confirmed work is retained pending online reauthentication.
7. Connect B and restore the last acknowledged private checkpoint showing preview 27.
8. On B, explicitly select Record Count for 27 online against the same underlying row version.
9. Reconnect A, reauthenticate and revalidate current access. Restore the eligible pending recording and explicitly deliver it with its original operation ID.
10. Show both explicit observations in a conflict with their provenance.
11. Resolve explicitly in favour of 28 against the current conflict version.
12. Explain the variance, meet eligibility checks, submit the revision and have the reviewer complete review and issue Approve.
13. In the demo environment drop the approval response after the transaction commits.
14. Recover the outcome by original operation ID. Retry the identical approval command and query the database for exactly one durable approval effect.
15. Display the immutable approved report and final audit evidence.
