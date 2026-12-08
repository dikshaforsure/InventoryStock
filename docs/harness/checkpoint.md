# Current checkpoint

| Field | Current value |
|---|---|
| Checkout and writer | E:\SpectoV on main. H2-C second repair entered clean at 8fff9692434a7dbd28d3ac607be16582a41547ca. Codex is the designated writer under D-15. |
| Historical final documentation handoff entry | 5b40ffbdf79730160a9b44b5cfb2e3dc1eb15264 |
| Historical documentation correction entry | 5f73be24182728bc319a03fc045971f224ef4a7a |
| Historical D-13 documentation entry | 5773f85c40f290ce9128e0f812150c85060df2f6 |
| Original pre-H0 baseline | b215f981ed4772d667952ad3eda2d3a94fb4247f |
| Historical committed H0 audit base | 2123cd9c1e7657f21049d120e6d3d6d6abf12ee5 |
| Earlier documentation correction | fbd2fb8e7617ceba3a47d6f3442ed940fa195337 |
| H1 entry revision | Clean main at 95fb2fcf69295aba1146ec2358e2933f397c64c2, the committed D-08 and D-09 record. |
| H0 and D-03 | H0 document corrections passed. D-03 approved by the project owner on December 3, 2026. B resumes the last coherent server-acknowledged checkpoint. Never-transferred edits remain local to disconnected A while its storage survives. |
| Authorization | D-15 authorizes H2-A through H2-E and H2-02 in order against the renewed D-08 and D-09 fingerprints below. D-13 governs. D-12 is historical and D-14 records the original H2-A-only scope. D-02, D-05, D-06 and D-07 remain deferred. |
| Last accepted candidate | Phase H2 accepted at 1c5aad5868e0c93d19f865ae9f66728f3393f1f9 by the project owner on December 3, 2026. Prior task receipts remain in the build log. |
| Historical H2-B clean full-SHA proof | Original gates passed at 60031287e5ccd6c780a949867117ead22181c215. The subsequent independent review returned RETRYABLE_FAILURE. |
| H2-B repair | Exact-SHA executable proof and independent review passed. See the build log and proof package. |
| H2-C | Repair attempt 2 passed clean full-SHA gates and independent review by /root/independent_h2c_final. Full Edge 18/18 and focused 10/10. See the build log. |
| H2-D | Independent product PASS at 576f22388b21cdc1ab34ef24e5bb533bb7f2d79c on the approved AC target. Physical clock PASS at 4d209a8da81c67b6ae1bc30fb791ca8251b20c1a. |
| H2-E | Independent PASS at 1c5aad5868e0c93d19f865ae9f66728f3393f1f9. |
| H2-02 | Independent technical PASS at frozen SHA 1c5aad5868e0c93d19f865ae9f66728f3393f1f9. Windows restart preserved both offline edits. Fresh authorized recovery restored them without uploads. |
| Phase H2 | Complete under D-15. Owner acceptance is recorded in the decision register. |

Approved exact bytes. D-08 SPEC.md SHA-256 4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2. D-09 PLAN.md SHA-256 268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb. H1 acceptance remains bound to the recorded H1 candidate.

## Historical D-14 H2-A handoff

D-14 authorized H2-A only. At base a67352dabc62254a9a84fd03999902cc6a2b1bbe, build, unit and browser developmental gates passed. The tested input manifest SHA-256 is f4e75595d316ff973c37ade2816917e58dd5c1b8a11f7deb24ea7012b5c73812. See the H2-A execution receipt.

H2-A acceptance is BLOCKED pending independent read-only review and clean full-SHA candidate proof. This handoff supersedes earlier pending-authorization wording above. The separate H2-B authorization gate remains.

This is the historical D-14 status. The later H2-A exact-SHA PASS receipt and D-15 govern current H2 status and subsequent authorization.

## Current H3 checkpoint

H3-01 authorized on h3-record-count at 1c5aad5868e0c93d19f865ae9f66728f3393f1f9. Codex owns product changes. See the H3 decisions above the next implementation gate in the decision register. H3-02 requires independent H3-01 PASS.

### H3-01 qualification checkpoint

Product candidate c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b on h3-record-count. Focused and external proof passed. Inspect the final full-suite receipt before its disposition. Physical fixture preflight requires restoring AC power to match the accepted H2 envelope. Qualify the candidate's offline queue, locked Edge reopen, exact recovery and explicit delivery, then obtain the separate H3-01 disposition. H3-02 requires H3-01 PASS.

Independent exact-SHA automated verification complete. Full Edge 34/34, focused Edge 1/1 and unit 5/5. H3-01 final acceptance is pending candidate-bound physical evidence and independent disposition. Local physical runner is work/run-physical-h301.ps1 in the Codex workspace.

H3-01 independently passed at c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b. H3-02 entry conditions met. Implement versioned conflicts and explicit delegated resolution from that candidate.

## Current H3-02 checkpoint

Product candidate 03aadbad88f1fec6af7e463fa951bb15a38be276 on h3-record-count (work/h3 clean). Independent executor and fresh read-only reviewer returned technical PASS on the sandbox evidence. Bounded repairs exhausted. Next action: run work/h302-qual/RUN-H3-QUALIFICATION.cmd on AC power, then bind its proof to the H3 receipt and stop for owner acceptance. No push or deployment is authorized.

## Current H3 checkpoint after run 1796329071

Frozen product candidate b70df82093c9d3bec7c487ca023ac8ec214baaa6 on h3-record-count (work/h3 clean). Next: run work/h302-qual/RUN-H3-QUALIFICATION.cmd on AC power, then a separately launched read-only review using INDEPENDENT-REVIEW-BRIEF.md, then owner acceptance. No push or deployment.

## Current H3 checkpoint after remediation

Frozen product candidate 303ad2ec841adc770f47143707d1737e5be513b4 on h3-record-count (work/h3 clean). Next: run work/h302-qual/RUN-H3-QUALIFICATION.cmd on AC power, then a separately launched read-only review using INDEPENDENT-REVIEW-BRIEF.md.

## Current H3 checkpoint after draft-lifecycle remediation

Frozen product candidate 2b98e25198db2ad3a6041a8826f2a7a7c2364623 on h3-record-count (work/h3 clean). Next: run work/h302-qual/RUN-H3-QUALIFICATION.cmd on AC power (expects 1, 20 and 54), then a freshly launched read-only review using INDEPENDENT-REVIEW-BRIEF.md, then owner acceptance. No push or deployment.

## Current H3 checkpoint after two-tab remediation

Frozen product candidate 4e457e7e215a412701dae8b2e71b6dc7a00e1e72 on h3-record-count (work/h3 clean). Next: run work/h302-qual/RUN-H3-QUALIFICATION.cmd on AC power (expects 1, 21 and 55), then a freshly launched read-only review using INDEPENDENT-REVIEW-BRIEF.md, then owner acceptance.

## Current H3 checkpoint after sibling guard remediation

Frozen product candidate 647ee3a1db3c395e03e0ddded9a8fbb75c0e280f on h3-record-count (work/h3 clean). Next: RUN-H3-QUALIFICATION.cmd on AC power (expects 1, 23 and 57, then physical), then a freshly launched read-only review, then owner acceptance.

## Current H3 checkpoint after defect-class remediation

Frozen product candidate c787f7e0eddaca1580542def3971c75cedddf92b on h3-record-count (work/h3 clean). Next: RUN-H3-QUALIFICATION.cmd on AC power (expects 1, 33 and 67, then physical), then a freshly launched read-only review, then owner acceptance.

## Current H4 checkpoint

H3 accepted by owner exception at 7ef3609e89e300f39c80737907727b3ca93ca6d3, LATER CHECK REQUIRED (see decisions). H4-01 and H4-02 authorized. Writer: Claude. Product branch h4 in work/h3, base 7ef3609. Current step: slice 0. No push or deployment.

H4 slice 0 committed at 3f0d205de582c8772ec09dc1bbe2038b45d8cb10 on h4. Browser gates not run. Next: slice 1.

H4 slice 0 gates at 3f0d205 (developmental, Windows Edge): build exit 0, unit 13/13, full browser 73/73. No regression. Next: slice 1.

H4 slice 1 committed at 05189c4 on h4 (migration 008, lifecycle, commands, authorization). Developmental: unit 23/23, test:db 6/6, full browser 73/73. Next: slice 2.

H4 slice 2 committed at e9e2aef on h4 (setup, assignment, My Counts; announcement-order fix). Developmental: unit 23/23, test:db 6/6, full browser 76/76. Next: slice 3.

H4 slice 3 committed at b43ff66 on h4 (count sheet, reasons, discrepancies, readiness). Developmental: unit 24/24, test:db 6/6, full browser 78/78. Next: slice 4.

H4 slice 4 committed at bbdd7f7 on h4 (sheet navigation restore, reason in drafts as checkpoint schema 4). Developmental: unit 28/28, test:db 6/6, full browser 80/80. Next: slice 5.

H4 slice 5 committed at 24f6cf0 on h4 (Submit, Return, Approve with receipts and lost-reply recovery). Developmental: unit 28/28, test:db 6/6, full browser 83/83. Next: slice 6.

H4 slice 6 committed at 528e2b9 on h4 (four-state paused draft recovery, final report, selected-item recovery). Developmental: unit 28/28, test:db 6/6, full browser 86/86. Next: slice 7.

H4 slice 7 committed at 35dec4c on h4 (self-audit fixes, H4 kit in work/h4-qual). Developmental: unit 28/28, test:db 6/6, full browser 87/87, H3 and H4 invariants true. Preflight FAILED: port 55455 held by the leftover H3 kit fixture, and the kit anchors (7ef3609 and older) are missing after a history rewrite in E:/SpectoV (tree-identical equivalents found). Owner decisions needed before qualification. Not run: H4 kit, physical gate, independent review.

Kits re-anchored (owner approved) to tree-verified rewritten anchors afa3fde, 8370658, 3adb086. H4 preflight PASSED at 35dec4c (27/27, exit 0) after the owner stopped the leftover fixture on 55455. Next: owner runs work/h4-qual/RUN-H4-QUALIFICATION.cmd on AC power, then a fresh read-only independent review. Not a passed qualification yet.

H4 at 35dec4c: automated qualification COMPLETE (run-1796379438, full 87/87) and physical COMPLETE (physical-1796380368, after restoring display brightness to the accepted 70%). Next: fresh read-only independent review, then owner acceptance.

Independent review of 35dec4c: PASS (work/h4-qual/INDEPENDENT-REVIEW-35dec4c.md), no BLOCKING; 4 SHOULD-FIX and 13 NOTEs logged. S1 (database immutability of approved counts is partial) may be read as BLOCKING by the owner. Next: owner acceptance.

S1 fixed at 188c642 (008 immutability triggers; developmental: test:db 8/8, full 87/87, invariants true). Kit launcher retargeted to 188c642. Next: owner runs RUN-H4-QUALIFICATION.cmd on AC power, then a fresh independent review of 188c642, then owner acceptance.

188c642 qualified (run-1796381995, physical-1796382502); its review PASS with S-A and S-B, both fixed at 2ecf87e (developmental: test:db 9/9, full 87/87). Kit retargeted to 2ecf87e. Next: owner runs the kit, then a fresh review, then owner acceptance.

2ecf87e qualified (run-1796384346, physical-1796384922) and its review PASS; one SHOULD-FIX S-1 (unlocked existing-row pass-through, concurrent direct SQL only) and N-1 (uncommitted edits on main in E:/SpectoV, not by this writer). Next: owner decides on S-1, then acceptance.

H4 ACCEPTED by owner at 2ecf87e (see decisions). Follow-up (independent chat): S-1 fix on h4-s1-followup b140646 needs qualification and review; H2-B intermittent hang with H4 client code needs root cause. H5 may start from 2ecf87e in a new worktree.

## Current H5 checkpoint

H5 decisions 1 to 9 approved (see decisions). Writer: Claude. Branch h5 in work/h5 from accepted H4 2ecf87e. Slices 0 and 1 committed at ae619ca and cca5a83 (developmental: full 93/93). Next: H5-01 slice 2 (API matrix). No push or deployment.

H5-01 slice 2 committed at c922cd3 (API matrix A2-A14, cross-origin guard). Developmental: H5 spec 14/14; full 101/101, and 100/101 with only the known H2-B hang. Slice 1's test:db record is corrected in the build log. Next: slice 3.

H5-01 slice 3 committed at 251941b (decision 1, N6 lock, S4 tests; full 105/105). Decision 6 returned to the owner (see build log). Next: slice 4 (delegation management), after the owner's answer on decision 6.

H5 decision 6 revised by the owner (per-tenant approved-report snapshots) and implemented at 836c40c (migration 010; full 106/106; H4 invariants true). H2-E:45 intermittent timeout, also present at 2ecf87e, passed to the H4 follow-up. Next: slice 4 (delegation management).

H5-01 slice 4 committed at fb16623 (delegation management, migration 011; full 110/110; H4 invariants true). Next: slice 5 (client handling of sign-out, switching and revocation; D-05 discard).

H4 follow-up candidate 1bbecad (h4-s1-followup: S-1 and the H2-B test fix) passed its developmental gates. The kit is retargeted and its preflight passed. H2-E:45 is recorded as a known environmental limitation that predates H4. Next: the owner runs RUN-H4-QUALIFICATION.cmd on a quiet machine, then a separately launched read-only review, then owner acceptance. h4 stays at the accepted 2ecf87e.

H5-01 slice 5 committed at 893dbdc (sign-out, account and tenant switching with a server scope fence, D-05 discard; full 115/115; H4 invariants true). Next: slice 6 (the H5 browser suite B1 to B10).

H4 follow-up candidate 1bbecad is qualified (automated run-1796409944; physical rerun physical-1796410875) and independently reviewed (INDEPENDENT-REVIEW-1bbecad.md: PASS). Next: owner acceptance of the follow-up, and the owner's decision on SF-1 (an approval race that predates this candidate). h4 stays at 2ecf87e.

H4 follow-up accepted by the owner at 1bbecad (December 5, 2026). SF-1 is deferred as a direct-SQL database-hardening issue. h4 is fast-forwarded locally to 1bbecad, and the tags h4-accepted-2ecf87e and h4-followup-accepted-1bbecad mark both accepted points. h5 is still based on 2ecf87e. Next: H5 and the hackathon demonstration. No push or deployment.

H5-01 slice 6 committed at eb35efb (browser suite B1 to B10 and the retried sign-out; tests only; full 121/121; H4 invariants true). h5 does not yet contain the accepted follow-up 1bbecad. Next: bring 1bbecad into h5, then slice 7 (self-audit, kit, preflight).

h5 merged the accepted H4 follow-up 1bbecad at 5b2f4e4 (no conflicts; db 12/12, full 121/121; H4 invariants true). Next: slice 7 (self-audit, kit, preflight).

H5-01 slice 7: self-audit done and the work/h5-qual kit built; preflight PASS and developmental dry run complete at candidate 5b2f4e4 (not owner evidence). Open: the owner's D-05 (c) retention deadline value. Next: the owner-launched kit run (RUN-H5-QUALIFICATION.cmd), the physical step, then an independent review.

H5-01 owner kit run at 5b2f4e4: automated gates complete (run-1796441665); physical step failed after the crash, with the offline shell not serving the reopened page (physical-1796442179; cause not established). Next: physical-step rerun (run-physical-h5.ps1). Still open: D-05 (c) retention value.

H5-01 second owner kit run at 5b2f4e4: automated complete again (run-1796443371); physical failed again (physical-1796443919). Diagnosis: the physical step fails under the load right after the automated run (Edge discards its service worker database after the crash, or the startup lease check fails); my standalone diagnostic physical run passed. Next: the owner runs the physical step alone on a settled machine.

H5-01 physical step passed (owner-launched, standalone): physical-1796446053 at 5b2f4e4. With automated runs run-1796441665 and run-1796443371, the candidate is qualified. Next: a separately launched, read-only independent review, then owner acceptance. Still open: D-05 (c) retention value.

H5-01 independent review of 5b2f4e4: RETRYABLE_FAILURE (B-1 BLOCKING: an unconfirmed sign-out leaves the account's other tabs unlocked; S-1 and S-2 SHOULD-FIX in sign-out settlement). 5b2f4e4 is not accepted. Next: a new candidate fixing B-1, S-1 and S-2, then the kit and a fresh review. Owner decisions open: D-05 (c) value or deferral; standalone physical rerun acceptability.

H5-01 review fixes committed at 3db00ef (B-1, S-1, S-2; developmental full 126/126, db 12/12, invariants true). Kit retargeted to 3db00ef; preflight PASS. Next: the owner runs RUN-H5-QUALIFICATION.cmd, then a fresh independent review, then acceptance. Open: D-05 (c) value or deferral; standalone-physical acceptability.

H5-01 candidate 3db00ef qualified by the owner kit run: automated run-1796449657 complete (full 126/126) and physical-1796450249 complete in sequence. Next: a fresh independent review of 3db00ef, then owner acceptance. Open: D-05 (c) value or deferral.

H5-01 independent review of 3db00ef: HUMAN_DECISION_REQUIRED (0 BLOCKING, 0 SHOULD-FIX; B-1, S-1, S-2 fixed; evidence complete). Acceptance waits on the owner's D-05 (c) retention value or explicit deferral. Notes R-1 to R-4 are for H5-02 or later.

D-05 (c) retention deadline explicitly deferred by the owner (no server deletion; any deletion job needs separate authorization). H5-01 at 3db00ef awaits only the owner's acceptance.

H5-01 ACCEPTED by the owner at 3db00ef (December 5, 2026). Notes R-1 to R-4 and N-4/N-5/N-6/N-8 are known and non-blocking. D-05 (c) and SF-1 are deferred; H3 is LATER CHECK REQUIRED. Next: H5-02 from 3db00ef. No push or deployment.

H5-02 slice plan revision 2 approved by the owner (December 5, 2026; work/H5-02-slice-plan.md, SHA-256 1702e4e5…). Writer Claude on h5 from 3db00ef. Next: slice 0 baseline, then slices 1 to 6. No push or deployment.

H5-02 slice 0: baseline reproduced at 3db00ef (build; unit 30, routes 2, db 12; full 126/126; invariants 14/14). Next: slice 1, the API window matrix.

H5-02 slice 1 committed at 3f7b5ba (D-06 window matrix, tests only; h5-02-api 5/5; full 131/131; invariants 14/14; 7 mutations detected). Next: slice 2 (31-day return in the browser).

H5-02 slice 2 committed at 702819d (31-day browser return; disclosed product change: expired-unconfirmed no longer blocks a new Record Count; h5-02 2/2; unit 31; full 133 passed; invariants 14/14; 5 mutations detected). Next: slice 3 (7-day return, four states and rebase).

H5-02 slice 3 committed at ce57649 (7-day return and rebase; disclosed product changes: snapshot after reauthentication (Q2), Q4 wording, and the paused view now shows an earlier-revision draft instead of saying none; full 138 passed; invariants 14/14; 6 mutations detected). Next: slice 4 (migration suite).

H5-02 slice 4 committed at 7186b09 (migration suite and Q8 notice; disclosed product changes: VersionError shows the update message, storage-loss notice with Find drafts on request; full 141 passed; db 14/14; invariants 14/14; 7 mutations detected; one failed full run and one stalled mutation batch recorded). Next: slice 5 on the owner's word.

H5-02 slice 5 committed at 1176222 (offline sign-out Q6, R-1 fix incl. `ended`, R-2 test, R-4 wording, Q7 discard with identity proof, N-8 counts; disclosed: /api/session/grant returns scope and lease; one slice 3 assertion changed for the Q7 button; full 146 passed; unit 33; invariants 14/14; 10 mutations caught). Next: combine into main and push (owner instruction), then slice 6 on the owner's word.

### Hosted branch handoff · 2026-12-08

Self-service registration targets `prod-pilot`. Keep `COORDINATOR_REGISTRATION` off until the
compatible release is ready and the Google audience is configured. The owner will exercise the
live workflow before any separate main-branch promotion. Deployment and flag instructions are
in [the production guide](../../production/README.md#open-registration).


### Permanent member removal · 2026-12-08

Feature 1 was implemented and pushed to `prod-pilot` by Diksha Anand at
`94c494a21657eadd9ae90e6b0f27be92123b81a8`. People and roles now provides
confirmation-gated permanent removal for joined and disabled members. The operation revokes
sessions, anonymizes the removed member's invitation email, removes the live account mapping,
and retires that user ID against reuse. It refuses self-removal and removal of the last enabled
Coordinator. Private workspace/editor state and stocktake, delegation, report, session and audit
history remain in place.

Verification completed locally: the focused account-removal unit checks passed 9/9; Node syntax
checks passed for the helper, unit test and Playwright browser spec. The Playwright/PostgreSQL
integration scenario and migration 019 have been added but not executed here because this runtime
has no PostgreSQL service/client or the application's installed dependencies. Run migration 019,
the production test suite and the new browser spec on the staging test environment before treating
the feature as fully qualified. No CI workflow ran for this commit. `main` remains unchanged at
`876b393194859e1df1eb53c05e8dfed03bd57d41`; no main-branch promotion is included.


Follow-up test-fixture correction pushed at `4460e4af220574464869dbb36fe95106e518ebab`:
the Playwright spec refreshes the Coordinator's People page after members are provisioned by the
test harness, before it locates and acts on their rows. Removal implementation unchanged.
