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
