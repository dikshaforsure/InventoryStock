# SpectoV implementation plan

**DRAFT — awaiting separate implementation plan approval.** Product work requires explicit authorization.

[Specification and original requirement map](SPEC.md) · [Open decisions](docs/harness/decisions.md) · [Evaluation policy](docs/harness/evaluation-policy.md)

Judging weights are **T** Technical Implementation 25%, **I** Innovation & Originality 20%, **P** Problem Solving & Impact 20%, **U** User Experience 15%, **S** Scalability & Feasibility 10%, and **D** Presentation & Demonstration 10%. First listed is primary. These are evidence priorities.

| Task | Depends on | Requirement IDs | Acceptance IDs | Judging | Proposed executable gate and observable evidence |
|---|---|---|---|---|---|
| H0-01 | — | FR-01–FR-10, NFR-01–NFR-05 | AC-01–AC-15 | S, T | Git and Markdown audit. Check exact manifest, statuses, dependencies, IDs, decisions and coverage. See checkpoint. |
| H1-A | H0-01 | FR-02, FR-04 | AC-02, AC-04 | I, T, U | Seed one authorized count, shelf and line. Verify operands, pack size 12, preview 27 and blank official quantity. Only the preview portion of AC-02 belongs to H1. |
| H1-B | H1-A | FR-04, NFR-03 | AC-04, AC-06, AC-13 | T, I | Delay or abort capture. Reload a complete locally confirmed generation with its raw inputs and focus. |
| H1-C | H1-B | FR-06, FR-09 | AC-06, AC-09 | T, I | Delay publication prerequisites and acknowledgment. Verify exact generation and deny other users and tenants direct read and listing. |
| H1-D | H1-C | FR-04, FR-06 | AC-04, AC-06 | U, I | Restore the selected item and active field on B. Fork from the named parent, advance A and B independently, and verify both heads survive. |
| H1-E | H1-D | FR-02, FR-04, FR-06, FR-09 | AC-02, AC-04, AC-06, AC-09 | I, T, P, U | Run integrated two-profile trace with blank operand, changed catalog, disconnected source and access checks. Query official row and Record events independently. |
| H1-01 | H1-E | FR-02, FR-04, FR-06, FR-09 | AC-02, AC-04, AC-06, AC-09 | I, T, P, U | Single stop/go milestone. Review H1-A through H1-E on one candidate. B continues 27 to 28. Database shows blank official quantity and zero Record events. |
| H2-01 | H1-01 | FR-04, FR-05, FR-06, NFR-01, NFR-03 | AC-04, AC-05, AC-06, AC-11, AC-13 | T, P, U | Browser offline, forced process termination, quota/abort and tab-claim suite. Show a warmed A restores local edits while B has only the acknowledged draft. |
| H3-01 | H2-01 | FR-02, FR-06, FR-08, NFR-03 | AC-06, AC-08, AC-13 | T, P, S | Transaction and sync integration tests. Duplicate Record Count produces one durable effect. Drafts and reads produce zero. |
| H3-02 | H3-01 | FR-07, FR-08, NFR-03 | AC-07, AC-08, AC-13 | P, T, I | Database concurrency and browser test. Two same-row observations survive, then converge after one explicit resolution. |
| H4-01 | H3-02 | FR-01, FR-02, FR-03, FR-04 | AC-01, AC-02, AC-03, AC-04 | P, U, T | Domain unit and browser workflow suite. Show frozen baseline, discrepancy reasons, filtered Back navigation, and blocked submission. |
| H4-02 | H4-01 | FR-03, FR-04, FR-08, FR-09 | AC-03, AC-04, AC-08, AC-09 | T, P, I | Review and lost-response integration/browser suite. One audited Submit, Return or Approve effect, valid fallback, and final report. |
| H5-01 | H4-02 | FR-05, FR-09, NFR-04 | AC-05, AC-09, AC-14 | T, P, S | Role and tenant API matrix plus browser lease, revocation, switch, sign-out, and stale-worker tests. Show correct lock or preservation. |
| H5-02 | H5-01 | FR-06, FR-08, FR-09, FR-10, NFR-01, NFR-03 | AC-06, AC-08, AC-09, AC-10, AC-11, AC-13 | S, T, P | Controlled-clock, migration and expiry suite. Show protected pending work after authorized rebase and no expired replay. |
| H6-01 | H5-02 | FR-01–FR-10, NFR-01–NFR-05 | AC-01–AC-15 | D, T, U, S | Full regression, keyboard flow, timing runs and three physical-device rehearsals. Show revision-bound proof and actual timings. |

## Phase boundaries and approval

- **H0** establishes the eight documentation files. The build log records verification and the checkpoint records the next authorized action.
- **H1** requires separate specification, plan and implementation approvals. Under proposed D-03, B restores only the last coherent server-acknowledged checkpoint while A is disconnected. A stronger organizer requirement needs a separate scope decision. Fix one count, shelf and line, expected 30, frozen pack size 12. On A, enter cartons 2 and loose units 3. Restore preview 27, item, mode, operands and active field on B after acknowledgment. Editing B to 4 previews 28. Test a blank operand, a catalog change, local save timing, isolation and independent branches. Query the database for a blank official quantity and zero Record events. Wider business development starts only after this gate passes and the evidence is reviewed.
- **H2** adds offline persistence and browser resilience. Offline capability needs the lease decision before it is enabled. **H3** adds shared writes and conflict resolution after the relevant conflict and retry decisions. **H4** completes stocktake and review workflows. **H5** hardens privacy, retention and long-absence recovery. Each task observes the blocking decisions in the decision register.
- **H6** verifies the demo candidate. Show A acknowledge 27, disconnect and restore local 28 after closure, then show B recover acknowledged 27. Explicitly record each value from the same base, reconnect A, resolve to 28, and recover a submission after a lost response. End with one audit effect and the approved report. Keep the fault adapter external to production and verify its absence from the production artifact and route inventory. Use two isolated persistent profiles if the tablet fails, or a prior recording labeled with its tested revision. Deployment and publication require separate approval.

Product gates are specified now. Bind exact executable commands and fixtures in the task record when the relevant test runner exists. Task completion requires the evaluation policy and applicable human approval.
