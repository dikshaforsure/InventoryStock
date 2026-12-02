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

## Approved H1 handoff boundary

**D-03 — APPROVED** by the project owner on December 3, 2026. While A is disconnected, B can restore the last coherent server-acknowledged checkpoint. Until transfer, never-transferred edits are unavailable remotely and locally confirmed edits are recoverable only on A while its local storage survives. Any organizer requirement for a stronger guarantee requires a separate product-scope and architecture decision. In the editor show “Saved on this device” after the IndexedDB transaction commits and “Synced and available on other devices” only after the service acknowledges the exact coherent generation. Neither confirmation creates a Record event.

## Compatibility and consistency

Inspect the schema version before opening a checkpoint for edits. Read supported versions directly or migrate a known older version transactionally with its dependent local data. On failure abort the migration, retain the last readable checkpoint and pending outbox, and require a compatible client or retry. An older client encountering an unknown newer schema preserves the bytes and prevents lossy saves or publication. Prompt for a compatible update. Test a newer checkpoint on an older client and interrupt migration before commit.

A count snapshot at cursor C includes every accepted change through C and none after C. Obtain both in one consistent database read. Pull strictly after C and verify the batch continues from the expected cursor for that count. Apply a contiguous batch and advance its cursor in one local transaction. A gap or expired cursor triggers an authorized fresh snapshot and rebase. An aborted apply retains the prior cursor. Snapshot replacement preserves pending commands and private branches. Test by racing a write with snapshot acquisition, interrupting a pull, and comparing B’s final rows and cursor with the service at quiescence.

## Resuming a private workflow

| Current status | Permitted recovery after current access checks |
|---|---|
| Open | Resume the private step. Compare changed rows before recording a draft against the reviewed revision. |
| Submitted | Show submitted revision and review actions allowed by role. Keep an authorized owner's invalidated draft private and inspectable, outside the submission. |
| Returned | Show the return reason. Revalidate assignment, row revision and correction step. Present stale inputs for an explicit decision. |
| Approved | Open the immutable report. Keep any retained authorized draft separate. Restoring it cannot edit or reopen the approved count. |

Exercise the same paused variance-reason draft against all four states. Assert its disposition, displayed revision, focus or explained fallback, and allowed commands.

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
| AC-03 | Block missing counts, unexplained variances, and open conflicts. Return with reason, correct, resubmit, and approve the exact eligible revision. Reject stale approval. Reopen the same paused private draft in Open, Submitted, Returned and Approved, and assert the four recovery outcomes specified above. |
| AC-04 | Restore raw inputs, selected row, calculator mode, logical focus/caret, private step, filter, sort, anchor, and Back destination. Exercise narrow/wide layouts, closure and forced termination. Verify blank is distinct from zero and the official row stays unchanged. |
| AC-05 | Reopen a warmed profile offline and persist two edits through restart. A fresh offline profile explains the bootstrap requirement. Exercise expiry, reconnect validation, and revocation once applicable. |
| AC-06 | Delay local commit and remote acknowledgment separately. A only confirms committed generations. B sees the last acknowledged coherent generation. Resume that exact source, then independently advance A and B. Both heads survive. Delay prerequisite shared changes and verify coherent publication. |
| AC-07 | Merge independent rows. Deliver two competing explicit recordings in both orders. Keep both and resolve against the current version. Reject stale resolution. Reads and private drafts create no competing observation. |
| AC-08 | Drop responses after Record, Resolve, and review commands. Check original IDs, identical retry, changed payload rejection, concurrent duplicate handling, and a single database effect. An absent receipt stays unknown. Expired execution windows cannot be replayed automatically. |
| AC-09 | Deny direct private reads across users/tenants. Test revocation, downgrade, switching, sign-out and old-worker fencing. A previously valid checkpoint cannot grant current access. |
| AC-10 | Advance seven days, expire session and cursor, change a row, and retire the selected item. Reauthenticate, rebase, retain permitted pending work, and explain the fallback. Exercise checkpoint expiry, unsupported newer schemas, interrupted migration, and browser-data clearing. Verify a failed migration preserves the last readable checkpoint and outbox. |
| AC-11 | Inject quota failure, local transaction abort, and missing remote acknowledgment. Keep visible input and show truthful status and retry. |
| AC-12 | Proposed targets are p95 ≤2 s warmed editable restore and ≤5 s foreground convergence with 500 lines, 100 pending edits, and a 100 ms network round trip for convergence. Thirty samples are exploratory. Use at least 200 runs per reported device/browser/scenario for pilot p95 and disclose failures. |
| AC-13 | Repeat and reorder delivery, interrupt pull before cursor commit, duplicate a tab, and suspend a stale owner. Race snapshot acquisition with a write. Compare the recovered rows and cursor on B to the authoritative snapshot at quiescence. Verify receipts, independent branch generations, and no stale writes. |
| AC-14 | Run tenant and role checks across snapshot, journal, private checkpoint, conflict, receipt, and session APIs. Exercise cache isolation and CSRF controls. Inspect logs for leaked fixture secrets or drafts. |
| AC-15 | Complete counting and resolution by keyboard on a narrow layout. Verify focus, readable save announcements, and a diagnostic event without draft content. |

## Original challenge traceability

Every row is mapped. Design status applies only to the stated scope. No product implementation is verified. See the [task plan](PLAN.md) for task gates and evidence.

| ID | Challenge item | Design status | Requirements | Acceptance | Tasks | Planned proof |
|---|---|---|---|---|---|---|
| O1 | State capture | Complete | FR-04, NFR-03 | AC-04, AC-06, AC-13 | H1-B, H2-01 | Abort around local commit and compare whole generations. |
| O2 | State synchronization | Partial | FR-06, FR-08, NFR-03 | AC-06, AC-08, AC-13 | H3-01, H5-02 | Race snapshot and write, interrupt pull, then compare B’s rows and cursor. |
| O3 | Conflict resolution | Partial | FR-07, FR-08 | AC-07, AC-08 | H3-02 | Permute recordings, retry resolution and count effects. |
| O4 | Cross-device recovery | Partial | FR-04, FR-06, FR-10 | AC-04, AC-06, AC-10 | H1-D, H1-E, H5-02 | Restore the chosen acknowledged branch and exclude A’s never-transferred edit. |
| O5 | Offline/online transition | Partial | FR-05, FR-09, NFR-01 | AC-05, AC-09, AC-11 | H2-01, H5-01 | Compare warm and cold offline launches and validate before draining. |
| O6 | Unfinished workflow restoration | Partial | FR-03, FR-04, FR-08, FR-10 | AC-03, AC-04, AC-08, AC-10 | H4-01, H4-02, H5-02 | Restore paused work across all four statuses and reconcile pending commands. |
| S1 | UI position | Complete | FR-04 | AC-04 | H1-D, H1-E | Assert visible row, focused field and valid selection at both widths. |
| S2 | Unsaved work | Partial | FR-04, FR-06, FR-09 | AC-04, AC-06, AC-09 | H1-B, H1-C, H1-E, H4-01 | Restore raw fields and partial reason text, deny cross-user reads and query official row. |
| S3 | Workflow stage | Partial | FR-03, FR-04, FR-10 | AC-03, AC-04, AC-10 | H4-02, H5-02 | Inspect private editor step and current server state independently. |
| S4 | Selected components | Complete | FR-04, FR-10 | AC-04, AC-10 | H1-D, H5-02 | Rename, reorder and remove selected item. Check stable ID or safe parent. |
| S5 | Temporary calculations | Complete | FR-02, FR-04 | AC-02, AC-04 | H1-A, H1-B, H1-E | Check frozen operands, blank versus zero, preview and untouched official row. |
| S6 | Navigation state | Complete | FR-04 | AC-04 | H4-01 | Use Back after handoff and compare filter, sort and selection. |
| S7 | Permissions | Partial | FR-09, NFR-04 | AC-09, AC-14 | H5-01 | Deny direct reads and writes after revocation or tenant switch. |
| S8 | Partially completed actions | Partial | FR-08, NFR-03 | AC-08, AC-13 | H3-01, H3-02, H4-02, H5-02 | Drop responses and retry across receipt expiry. Inspect database effect counts. |
| I1 | Device switching | Complete | FR-06 | AC-06 | H1-E, H6-01 | Repeat isolated profile handoff on physical laptop and tablet. |
| I2 | Network disconnection | Partial | FR-05, FR-06, NFR-01 | AC-05, AC-06, AC-11 | H2-01 | Disconnect A only. Compare local 28 and acknowledged 27 before reconnection. |
| I3 | Browser closure | Complete | FR-04, FR-05 | AC-04, AC-05 | H2-01 | Normally close all windows and reopen same persistent profile offline. |
| I4 | Tab switching | Complete | FR-04, NFR-03 | AC-04, AC-13 | H2-01 | Switch live tabs, duplicate, suspend and resume. Assert both routes and fenced saves. |
| I5 | Application crashes | Complete | FR-04, NFR-03 | AC-04, AC-13 | H2-01 | Kill process after save confirmation and recover exact durable generation. |
| I6 | Returning after days | Partial | FR-09, FR-10, NFR-03 | AC-09, AC-10, AC-13 | H5-02 | Advance seven days and check reauthentication, snapshot rebase and draft disposition. |
