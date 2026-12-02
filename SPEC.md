# SpectoV product specification

**DRAFT — awaiting separate product specification approval.**

## Product and scope

SpectoV helps equipment-room teams resume unfinished stocktake work on another device or after an interruption. Coordinators create and assign counts. Counters record observations and explain variances. Reviewers return or approve a specific revision. The MVP has My Counts and Setup, Count Sheet, Discrepancies, Review and Report, and Recovery and Devices. An approved report closes the stocktake. Inventory ledger updates, scanning, media uploads, and general-purpose continuity tooling are outside MVP scope.

## Proposed architecture and guarantees

Use React, TypeScript and Vite with one Express service and PostgreSQL. Managed OIDC and an HTTPS single-origin deployment are proposed defaults. IndexedDB keeps an account-and-tenant-scoped working set, private checkpoints, and outbox. A versioned service worker caches the application shell. Shared snapshots and per-count cursors come from a consistent database boundary. Commit accepted mutations, journal entries, and receipts together. Apply pulled changes and advance the local cursor atomically. Rebase pending work on a fresh snapshot when a cursor expires.

A checkpoint records schema version, source, tab, generation, parent checkpoint, shared row version and operation dependencies, raw inputs, private workflow step, route and return context, item, row anchor, active field, and applicable text selection. Publish a coherent checkpoint after its prerequisites are acknowledged. Explicit handoff forks a new source from the selected checkpoint. Per-source compare-and-set publication prevents stale generations from replacing newer ones. Browser tab identity is a hint. Duplicate tabs fork after transactional IndexedDB claim checks. Fence writes with owner token and epoch, and revalidate on wake. Restore semantic position across layouts and pixel offsets on a best-effort basis.

A read updates private context only. An unfinished draft can be confirmed locally and then acknowledged privately by the server. Only explicit Record Count creates a business recording, which stays pending offline. When a still-private draft encounters a changed row, show the difference and require the user to choose before recording against the new revision. If an explicit pending recording arrives against a stale row and is still authorized, preserve both competing observations, their reasons and provenance. Resolve explicitly against the current conflict version. An invalidated command cannot reopen a closed count. Device handoff always fetches authorized state and current capabilities. For a removed item, restore its authorized parent. For a submitted or approved count, show its current review or report. For a returned count, show the reason and revalidate the correction step.

Assign stable IDs, canonical payload fingerprints, and receipts to all consequential mutations, including setup, assignment, recordings, conflict resolution, review, and session revocation. An identical retry within its valid command window returns the same outcome. A changed payload under that ID is rejected. An absent receipt means unknown while delivery remains possible. The proposed server-enforced expiry rejects late execution and requires reconciliation before a fresh command. Keep deduplication through the whole valid window.

Show local confirmation only after the transaction commits and remote availability only after server acknowledgment. A warmed profile can recover locally confirmed work if its storage survives. An authorized online tablet can recover the last acknowledged coherent checkpoint while the source is offline. Never-transferred edits require surviving source data and a separate transfer. A crash before local confirmation can lose input. A new offline profile cannot bootstrap.

The proposed trusted-profile lease permits cached reads, private drafts, and queued recordings for up to 24 hours. Setup, resolution, and review remain online. Revalidate identity, session, assignment, and status before reconnect uploads. Fence old workers during account changes and reject their late responses. Revocation locks data once known. A disconnected device cannot learn revocation immediately. Clear private memory on sign-out and resolve pending work explicitly. The proposed 30-day server windows and deletion policy require approval. Retain sole-copy pending drafts until acknowledged, deliberately discarded, or subject to an approved deletion rule. Quota failure preserves visible input and shows failure. Eviction, clearing, or deletion can destroy the sole copy. See the [decision register](docs/harness/decisions.md) for pending policy choices.

## Functional and quality requirements

| ID | Requirement | Gate |
|---|---|---|
| FR-01 | Create and assign a stocktake with a frozen baseline. | AC-01 |
| FR-02 | Record whole-unit observations and calculate variances. | AC-02 |
| FR-03 | Reconcile, submit, return, and approve eligible revisions. | AC-03 |
| FR-04 | Restore private drafts and editor context. | AC-04 |
| FR-05 | Reopen and edit authorized cached work offline. | AC-05 |
| FR-06 | Synchronize and resume acknowledged device branches. | AC-06 |
| FR-07 | Preserve and resolve competing recorded observations. | AC-07 |
| FR-08 | Recover interrupted consequential commands. | AC-08 |
| FR-09 | Enforce current roles and isolate accounts and tenants. | AC-09 |
| FR-10 | Restore work after absence, expiry, or obsolete context. | AC-10 |
| NFR-01 | Show accurate durability and recovery status. | AC-11 |
| NFR-02 | Keep routine restoration and convergence responsive. | AC-12 |
| NFR-03 | Preserve consistency across retries and crashes. | AC-13 |
| NFR-04 | Protect access, cached data, and telemetry. | AC-14 |
| NFR-05 | Make recovery accessible and diagnosable. | AC-15 |

## Acceptance gates

| ID | Required observation |
|---|---|
| AC-01 | Create and assign a count. Change the catalog and confirm baseline and pack size stay frozen. Deny an unassigned user. |
| AC-02 | Preview 27 from two cartons of 12 and three loose against 30. Record to obtain variance −3. Blank, zero, negative, and fractional inputs follow distinct validation rules. |
| AC-03 | Block missing counts, unexplained variances, and open conflicts. Return with reason, correct, resubmit, and approve the exact eligible revision. Reject stale approval. |
| AC-04 | Restore raw inputs, selected row, calculator mode, logical focus/caret, private step, filter, sort, anchor, and Back destination. Exercise narrow/wide layouts, closure and forced termination. Verify blank is distinct from zero and the official row stays unchanged. |
| AC-05 | Reopen a warmed profile offline and persist two edits through restart. A fresh offline profile explains the bootstrap requirement. Exercise expiry, reconnect validation, and revocation once applicable. |
| AC-06 | Delay local commit and remote acknowledgment separately. A only confirms committed generations. B sees the last acknowledged coherent generation. Resume that exact source, then independently advance A and B. Both heads survive. Delay prerequisite shared changes and verify coherent publication. |
| AC-07 | Merge independent rows. Deliver two competing explicit recordings in both orders. Keep both and resolve against the current version. Reject stale resolution. Reads and private drafts create no competing observation. |
| AC-08 | Drop responses after Record, Resolve, and review commands. Check original IDs, identical retry, changed payload rejection, concurrent duplicate handling, and a single database effect. An absent receipt stays unknown. Expired execution windows cannot be replayed automatically. |
| AC-09 | Deny direct private reads across users/tenants. Test revocation, downgrade, switching, sign-out and old-worker fencing. A previously valid checkpoint cannot grant current access. |
| AC-10 | Advance seven days, expire session and cursor, change a row, and retire the selected item. Reauthenticate, rebase, retain permitted pending work, and explain the fallback. Exercise checkpoint expiry, failed migration, and browser-data clearing. |
| AC-11 | Inject quota failure, local transaction abort, and missing remote acknowledgment. Keep visible input and show truthful status and retry. |
| AC-12 | Proposed targets are p95 ≤2 s warmed editable restore and ≤5 s foreground convergence with 500 lines, 100 pending edits, and a 100 ms network round trip for convergence. Thirty samples are exploratory. Use at least 200 runs per reported device/browser/scenario for pilot p95 and disclose failures. |
| AC-13 | Repeat and reorder delivery, interrupt pull before cursor commit, duplicate a tab, and suspend a stale owner. Verify final rows, cursor, receipts, branch generations, and no stale writes. |
| AC-14 | Run tenant and role checks across snapshot, journal, private checkpoint, conflict, receipt, and session APIs. Exercise cache isolation and CSRF controls. Inspect logs for leaked fixture secrets or drafts. |
| AC-15 | Complete counting and resolution by keyboard on a narrow layout. Verify focus, readable save announcements, and a diagnostic event without draft content. |

## Original challenge traceability

Every row is mapped. Design status applies only to the stated scope. No product implementation is verified. See the [task plan](PLAN.md) for task gates and evidence.

| ID | Challenge item | Design status | Acceptance | Task |
|---|---|---|---|---|
| O1 | State capture | Complete | AC-04 | H1-01 |
| O2 | State synchronization | Partial | AC-06, AC-08, AC-13 | H3-01, H5-02 |
| O3 | Conflict resolution | Partial | AC-07, AC-08 | H3-02 |
| O4 | Cross-device recovery | Partial | AC-06, AC-10 | H1-01, H5-02 |
| O5 | Offline/online transition | Partial | AC-05, AC-09 | H2-01, H5-01 |
| O6 | Unfinished workflow restoration | Partial | AC-03, AC-04, AC-08, AC-10 | H4-01, H4-02, H5-02 |
| S1 | UI position | Complete | AC-04 | H1-01 |
| S2 | Unsaved work | Partial | AC-04, AC-06, AC-10 | H1-01, H5-02 |
| S3 | Workflow stage | Partial | AC-03, AC-08 | H4-02 |
| S4 | Selected components | Complete | AC-04, AC-10 | H1-01, H5-02 |
| S5 | Temporary calculations | Complete | AC-02, AC-04 | H1-01 |
| S6 | Navigation state | Complete | AC-04 | H4-01 |
| S7 | Permissions | Partial | AC-09, AC-14 | H5-01 |
| S8 | Partially completed actions | Partial | AC-08 | H3-01, H3-02, H4-02, H5-02 |
| I1 | Device switching | Complete | AC-06 | H1-01 |
| I2 | Network disconnection | Partial | AC-05, AC-06 | H2-01 |
| I3 | Browser closure | Complete | AC-04 | H2-01 |
| I4 | Tab switching | Complete | AC-13 | H2-01 |
| I5 | Application crashes | Complete | AC-04, AC-13 | H2-01 |
| I6 | Returning after days | Partial | AC-10 | H5-02 |
