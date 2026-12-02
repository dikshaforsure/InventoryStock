# Decision register

| ID | State | Decision or question | Recommended disposition | Blocks |
|---|---|---|---|---|
| D-01 | Approved | May H0 create the eight local Markdown files? | Project owner approved H0 document creation only in E:\SpectoV. Scope is the eight-file manifest in the chat and build log. | — |
| D-02 | Deferred | Does viewing a stale row require re-verification? | Show a changed-since-viewed indicator. Mandatory re-verification would add a workflow gate. | H3-02, H4-01 |
| D-03 | Approved | H1 cross-device recovery boundary | Project owner approved on December 3, 2026. While A is disconnected, B can restore the last coherent server-acknowledged checkpoint. Until transfer, never-transferred edits are unavailable on B and locally confirmed edits remain recoverable only on A while its storage survives. Reopen scope and architecture separately if organizers require stronger recovery. | — |
| D-04 | Deferred | What are the offline lease rights and duration? | Trusted profiles with a 24-hour lease for cached reads, drafts, and queued recordings. | H2-01, H5-01 |
| D-05 | Deferred | How are pending work, revocation, sign-out and deletion handled? | Lock revoked data, protect sole-copy pending work, offer deliberate discard, and set a deletion and backup deadline. | H5-01, H5-02 |
| D-06 | Deferred | What are the history and expired-command rules? | Use proposed 30-day server windows and enforce command expiry server-side. Reconcile before issuing a fresh command. | H3-01, H5-02 |
| D-07 | Deferred | Which devices and conditions qualify published performance claims? | Name a physical pair and use AC-12 with disclosed samples and failures. | H6-01 |
| D-08 | Approved | Specification approval | Project owner approved on December 3, 2026, for exact SPEC.md SHA-256 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3. Scope includes the MVP, proposed architecture, recovery guarantees, approved D-03 boundary and acceptance criteria. D-02 and D-04 through D-07 are deferred to their respective implementation phases. | — |
| D-09 | Approved | Implementation plan approval | Project owner approved on December 3, 2026, for exact PLAN.md SHA-256 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07. Scope includes the phases, dependencies, H1-A through H1-E, H1-01 stop/go milestone and H6 demonstration sequence. | — |
| D-10 | Open | Authorize H1 implementation? | After D-08 and D-09, explicitly authorize H1-A through H1-E and the final H1-01 gate against both approved SHA-256 fingerprints. | H1-A, H1-01 |
| D-11 | Open | Accept the demonstration candidate? | Review evidence, device envelope, and residual risks before public use. | H6-01 |
