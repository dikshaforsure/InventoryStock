# Build and improvement log

## H0-01 · PASS

- **Scope:** The project owner approved local creation of AGENTS.md, SPEC.md, PLAN.md, and the evaluation policy, approval policy, decision register, checkpoint, and build log under docs/harness.
- **Candidate:** Local Windows checkout on main, baseline HEAD `b215f981ed4772d667952ad3eda2d3a94fb4247f`. The documents are untracked working-tree additions. The hashes below identify the audited content.
- **Command and fixture:** Read-only inline Python assertions over the eight Markdown files, using `git --no-optional-locks status --porcelain --untracked-files=all` and `git --no-optional-locks rev-parse HEAD` for repository evidence. The expected manifest and original challenge IDs were explicit fixtures.
- **Expected and actual:** Exactly eight additions, intact baseline, two draft markers, valid document links, all 20 challenge items traceable to task gates, 15 unique requirement IDs, 15 acceptance IDs, 10 ordered tasks, six judging weights summing to 100%, and 10 open decisions pointing to existing tasks. All checks passed with exit code 0.
- **Evidence scope:** Document audit only. No product gates ran. Product review and implementation authorization remain pending. No repair attempts used.

### Audited document fingerprints (SHA-256)

| File | SHA-256 |
|---|---|
| AGENTS.md | `b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464` |
| PLAN.md | `9acfc4ca2a30b7fa047b315b2dbe515a95f4e6df6ba705a63328c55e5f274cfe` |
| SPEC.md | `ec2fc3bfacf5e4244aac5b251f74ed47aff5f3cf3523fd69b2e7323324c77ac3` |
| docs/harness/approval-policy.md | `1c42809b71476b39b978268453eb9ba5dba15b22c0019f4fab3e36cf2267a4b7` |
| docs/harness/decisions.md | `c34fe4d607bd3cda8561fbe7f07d913adb9bcf7e5fa1b8dca580f8a218fa7f8a` |
| docs/harness/evaluation-policy.md | `cd49de073adf1be162d712808ac4bab5ada0f97a6e66ebc63586de3aae98b8e7` |

## Second documentation audit

Audit base for the corrections is 2123cd9c1e7657f21049d120e6d3d6d6abf12ee5. Its parent b215f981ed4772d667952ad3eda2d3a94fb4247f is the original pre-H0 baseline. The prior PASS above describes the original uncommitted document check. The candidate adds the H1 subtask chain, direct semantic mappings and planned assertions, compatibility and recovery contracts, and fingerprint-bound approvals. Product tests have not run. H1 authorization and the proposed D-03 boundary are pending.

Document verification used git status --porcelain --untracked-files=all, git cat-file blob, git rev-parse HEAD, and inline Python assertions over row IDs, dependency order, semantic mapping references, draft markers, decision states, local links and both digest columns. The initial candidate audit passed these checks. Final verification is repeated against this manifest. The independent reviewer identified inconsistent approval wording in D-08 through D-10. The writer aligned the register with the fingerprint policy and regenerated the manifest. Review scope is documentation only.

### Candidate manifest

SHA-256 uses exact bytes. The committed column hashes Git blobs from the audit base. For the candidate build log only, replace exactly its own 64 lowercase hexadecimal digits in the candidate column below with 64 ASCII zeroes, then hash all bytes, including the complete historical receipt and final newline. Reject a missing or duplicate row. The checkpoint points here and is hashed in full. Approval fingerprints for SPEC.md and PLAN.md always use full bytes.

| File | Committed SHA-256 | Candidate SHA-256 |
|---|---|---|
| AGENTS.md | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 |
| PLAN.md | 9acfc4ca2a30b7fa047b315b2dbe515a95f4e6df6ba705a63328c55e5f274cfe | 28d03333ea967dd33b1c4aea674001243bf09b429ecf3593adc24042de0dd9fc |
| SPEC.md | ec2fc3bfacf5e4244aac5b251f74ed47aff5f3cf3523fd69b2e7323324c77ac3 | 56ad46380b12d80544ecf8b8e3757c0fda0aada093af569321f0469f0ebad6c8 |
| docs/harness/approval-policy.md | 1c42809b71476b39b978268453eb9ba5dba15b22c0019f4fab3e36cf2267a4b7 | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 |
| docs/harness/build-log.md | ab68431ad9d934ce231cb2a6829a5adb16af2ffc3a59549c848a986a5b200435 | 33166ba2222b22c783e5e709fc83f2496f8b87fb55e4b7b60468652dde479911 |
| docs/harness/checkpoint.md | e3075084be4e59a97a7790852ce4a86dc3613a42cc012b4b934403bbd5a14678 | ab1506bd2ac2a3c3f93493c953a4107fe8a730ee9e9d9d95ccaec572860ede11 |
| docs/harness/decisions.md | c34fe4d607bd3cda8561fbe7f07d913adb9bcf7e5fa1b8dca580f8a218fa7f8a | 88752b0325752d2618e34dda8e62ec2f858710abe3cc1122d26f28156c5f4ac6 |
| docs/harness/evaluation-policy.md | cd49de073adf1be162d712808ac4bab5ada0f97a6e66ebc63586de3aae98b8e7 | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 |

## December 3 approval candidate

Base commit fbd2fb8e7617ceba3a47d6f3442ed940fa195337. Candidate is uncommitted on main and identified by the manifest below. Only SPEC.md, PLAN.md, docs/harness/decisions.md, docs/harness/checkpoint.md and docs/harness/build-log.md changed. Earlier log bytes are preserved.

The project owner approved D-03 on December 3, 2026. B restores the last coherent server-acknowledged checkpoint while A is disconnected. Never-transferred edits remain unavailable on B and locally confirmed edits are recoverable on A only while its storage survives. Any stronger organizer requirement needs a separate scope and architecture decision. D-01 and D-03 are approved. D-02 and D-04 through D-11 are open.

Entry checks: git rev-parse HEAD, git branch --show-current, git --no-optional-locks status --porcelain --untracked-files=all and git log -3 --oneline identified the expected clean main at fbd2fb8, preceded by 2123cd9 and b215f98. Documentation checks use git diff --check HEAD, git cat-file blob, and inline Python assertions over exact-byte digests, historical prefix, changed paths, draft markers, IDs, dependencies, phase-specific proof portions, H1 authorization prerequisites and the ordered 15-step H6 demonstration. No product gates ran.

Results: the entry checks, git diff --check HEAD, git diff --numstat HEAD and inline python - document audit exited 0. All 20 challenge rows link to valid requirements, acceptance criteria and tasks. Fifteen requirement IDs, fifteen acceptance IDs and fifteen dependency-ordered task/milestone entries were checked. Six judging weights total 100%. H1-A through H1-E have bounded proof portions on one candidate for H1-01, with H2 gated on H1-01. H6 specifies 15 ordered steps, two explicit recordings from one base, one resolution and an identical approval retry with exactly one durable approval effect. SPEC and PLAN are drafts. Implementation evidence is zero.

Independent read-only reviewer /root/candidate_review inspected the exact candidate diff (SHA-256 b1d1f2a8fd3b323838a8469ce9bb9bf09168c2edc833ef51e3666f2cbc06f946, pre-receipt self digest 0b97a13a99d53b4651d1aa853d7b715ef4d16051008f0f8132fd801357ff7492), final SPEC and PLAN, scope and proof contracts, decisions, and all 16 digest entries. Disposition PASS with no blockers. The reviewer requested clarity on self-hashing: zero only the designated candidate digest of the build-log row in this latest manifest. Hash every prior manifest byte verbatim. Reject a missing or duplicate field. All other files use exact bytes. This receipt is the only change since that review; rerun the document audit and verify the resealed manifest.

| File | Committed SHA-256 | Candidate SHA-256 |
|---|---|---|
| AGENTS.md | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 |
| PLAN.md | 28d03333ea967dd33b1c4aea674001243bf09b429ecf3593adc24042de0dd9fc | 358e7ef4717d7d8360eaa1747f5bf25e19deaefba382446e33c68ea7be4bd4ea |
| SPEC.md | 56ad46380b12d80544ecf8b8e3757c0fda0aada093af569321f0469f0ebad6c8 | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 |
| docs/harness/approval-policy.md | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 |
| docs/harness/build-log.md | de7a64d6ecfade660cae6f793e5dc923d5f24d1d2abbefcdcafcba8f2301f4ed | 6f317d8a71ad8d03bf639d12014821522f7bd5ab3d769a7a3b1224a6cf1760e7 |
| docs/harness/checkpoint.md | ab1506bd2ac2a3c3f93493c953a4107fe8a730ee9e9d9d95ccaec572860ede11 | 1324003044d058221f6bd0bc02106c4f9e900fa36f82e8fe92051ae44ddeec98 |
| docs/harness/decisions.md | 88752b0325752d2618e34dda8e62ec2f858710abe3cc1122d26f28156c5f4ac6 | 49484e4b624b5885e685a60fd44be1a5abe82e292b2f2781444fc06293df807d |
| docs/harness/evaluation-policy.md | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 |

## Approval-readiness audit

The previously audited candidate was committed as 82dc5e93ef66fcaf4be6f705da3b67e1cdae2d5b on main. Its parent is fbd2fb8e7617ceba3a47d6f3442ed940fa195337. Git diff --name-only between those commits lists the five expected approval-candidate documents. Git cat-file blob and inline Python SHA-256 checks matched all eight committed documents to the prior candidate manifest, including the build log under its self-digest convention. HEAD and working-tree checks found the expected clean checkout at entry. The prior PLAN and SPEC fingerprints matched.

The current uncommitted candidate updates PLAN.md, docs/harness/checkpoint.md and docs/harness/build-log.md. Git status --porcelain --untracked-files=all and git diff --check HEAD plus inline Python assertions verified the authorized paths, 20 requirement mappings, references, judging weights, approval conditions, H1-C proof, checkpoint, links, historical prefix and manifest. These document checks exited 0. Product implementation evidence remains zero.

Independent read-only reviewer /root/candidate_review returned PASS for binary diff SHA-256 48541515b2bf3ed09d5a1f74a8803414d55e40ff0575ac30d9658754bbafc5ea. The reviewer independently verified approval prerequisites, H1-C principal and isolation proof, the checkpoint, the historical prefix and both manifests, with no blocking findings. After review, the writer clarified the earlier revision label in the checkpoint, recorded this receipt and reran the audit.

The committed column hashes exact Git blob bytes at 82dc5e9. Candidate entries hash exact working-tree bytes. For the latest build-log candidate self-digest only, zero the 64 ASCII hexadecimal digits of its designated row before hashing. Require exactly one latest row and preserve all historical bytes verbatim.

| File | Committed SHA-256 | Candidate SHA-256 |
|---|---|---|
| AGENTS.md | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 |
| PLAN.md | 358e7ef4717d7d8360eaa1747f5bf25e19deaefba382446e33c68ea7be4bd4ea | 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07 |
| SPEC.md | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 |
| docs/harness/approval-policy.md | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 |
| docs/harness/build-log.md | bda5a7192c0fbbaa6ba7c1900526d242966403d34190e89367df019c9f284926 | 17e604d31aa365c0995514d377e0cdb9ebe8f4a2f00cc0c91e5ebeca833a4302 |
| docs/harness/checkpoint.md | 1324003044d058221f6bd0bc02106c4f9e900fa36f82e8fe92051ae44ddeec98 | c14ec271b69a21eb38c7cab72a0e7e2a5bb7e6afe712cc86cfd81c86af412ea4 |
| docs/harness/decisions.md | 49484e4b624b5885e685a60fd44be1a5abe82e292b2f2781444fc06293df807d | 49484e4b624b5885e685a60fd44be1a5abe82e292b2f2781444fc06293df807d |
| docs/harness/evaluation-policy.md | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 |

## Owner approval receipt

On December 3, 2026 the project owner explicitly approved D-08 for SPEC.md SHA-256 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 and D-09 for PLAN.md SHA-256 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07. The decision register records each scope and the deferral of D-02 and D-04 through D-07. D-10 remains open.

The approval record is uncommitted on main at 19ae0db3f02534d256125ae407b19d486c492097. Git status and inline Python SHA-256 verification confirmed a clean checkout at entry, exact approved fingerprints, and three unstaged harness document edits. Product implementation verification is 0 of 20.

The committed column hashes exact blobs at the approval-record base. The candidate column hashes exact local bytes. For the build-log candidate only, replace the 64 hexadecimal digits of its designated self-digest in this latest manifest with 64 ASCII zeroes before hashing. Preserve all prior entries verbatim.

| File | Committed SHA-256 | Candidate SHA-256 |
|---|---|---|
| AGENTS.md | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 |
| PLAN.md | 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07 | 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07 |
| SPEC.md | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 |
| docs/harness/approval-policy.md | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 |
| docs/harness/build-log.md | f13dbc426e6707250e9a41dce026d87c4dd24967fda0746482ebf1d817f7467f | ffe82cfbe9e69596b43755a751b90f2f9f7e8a5fe2b4c78caa61cba4058dff1f |
| docs/harness/checkpoint.md | c14ec271b69a21eb38c7cab72a0e7e2a5bb7e6afe712cc86cfd81c86af412ea4 | 15bbf110ec169e023014bdc5043852f270f4ceb125cd67e9f606d951a2f9c9dd |
| docs/harness/decisions.md | 49484e4b624b5885e685a60fd44be1a5abe82e292b2f2781444fc06293df807d | 7cb349aeecb2f0ebc16e8a8cd61da979861900a4431978c95342a86b74570937 |
| docs/harness/evaluation-policy.md | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 |

## H1 entry and H1-A gate

The project owner granted D-10 on December 3, 2026. Entry was clean at `95fb2fcf69295aba1146ec2358e2933f397c64c2`. Exact-byte SHA-256 checks matched D-08 and D-09 before product changes. See the decision register for scope and both digests.

H1-A covers FR-02 and the preview portion of AC-02. Run `npm run build`, `npm run db:seed` twice, `npm run test:unit` and `npm run test:browser -- -g H1-A` with an isolated PostgreSQL database in `DATABASE_URL` and an installed Playwright browser. The fixture is one stocktake, shelf and item, expected 30 and frozen pack size 12. The browser must show 27 for two cartons and three loose units. The displayed and stored official quantities must remain blank.

Environment setup: sandboxed npm initially returned ENOTCACHED, PostgreSQL startup failed to create a restricted token, and Vite and the unit worker returned spawn EPERM. Registry download and the isolated PostgreSQL startup succeeded with command approval. Node's in-process unit runner with type stripping passed (exit 0). The local fixture was seeded successfully (exit 0). These are developmental checks.

### H1-A · PASS

Clean candidate `b55b314b951e73e70e026333d67c4aad3855cdb7`. Windows, Node 22.16, PostgreSQL 17 loopback fixture, headless Edge. Build, two seed runs and the unit suite (1/1) exited 0. The first browser launch exited 1 because the PowerShell npm shim dropped Playwright switches. The corrected direct command `node node_modules/@playwright/test/cli.js test --grep H1-A --reporter=list,json` exited 0 (1/1). Observed preview 27, blank UI quantity, and PostgreSQL NULL. Local report `.local/h1-a-b55b314.json` SHA-256 `588e1f4afa56f72cb602a99fbcd63908963b582844563eafb01fa92148bcf5f3`.

Independent read-only reviewer `/root/h1_review` returned PASS with no blockers. The reviewed diff from H1 entry has binary diff SHA-256 `9cb300d0f9cb6b8ff6f87d521a5a94abcf627ea20f294c8dafb00c00833ce935`. The reviewer verified the report, unit output, database fixture in a read-only transaction and exact approved document bytes. The stale checkpoint prose was corrected at handoff.

### H1-B gate

FR-04, NFR-03 and the local portions of AC-04, AC-06 and AC-13. Save raw operands and semantic focus in one IndexedDB generation. Hold the write transaction open and check that local confirmation is absent, then allow commit and verify exact reload. Abort a later write and verify that the previous complete generation survives. Use an external Playwright init script to control the transaction and inspect local state.

Initial candidate `c65c9769ed4b6bc1302fd4aba6b84bdfd9d48631`: build, seed and unit exited 0. Browser suite exited 1 before exercising the save because the calculator label included the select's options and conflicted with the loose units field. Repair 1 associates the select with its own text label. Failed report `.local/h1-c65c976.json` SHA-256 `6b7c82fb3250d30bedb6dbd26ce31c89acfb07ef7540d7d1e3a114b2d0c8bbca`.

### H1-B · PASS

Clean candidate `db0a4466cc3ef63c2e713e9918d753e438c829cc`. Build, seed, unit (1/1), and direct Playwright CLI (2/2, H1-A and H1-B) exited 0 in the H1-A environment. Held writes did not confirm. Commit restored exact operands and caret. A later aborted overwrite left one complete generation. Report `.local/h1-db0a446.json` SHA-256 `97784755a341c1d42f2ec06de94b509756f04175089dd4100a205412adf6d6cf`.

Independent read-only reviewer `/root/h1_review` returned PASS. Exact binary diff from H1-A candidate SHA-256 `dd5902d2978e7c93b04b8fd5f6690a0e0f6183a0f7bc5716fe6855ea603765fe`. Reviewer verified original failure, corrected source, executable proof, clean candidate and both approved digests.

### H1-C gate

FR-06, FR-09 and checkpoint portions of AC-06 and AC-09. Hold the authenticated prerequisite receipt response after local commit and assert zero publications until release. Verify the returned checkpoint source and generation, and reject cross-account and cross-tenant list and direct reads with forged claims. Exercise the built production entry point with fixture credentials and inspect `dist` for the test adapter. Production OIDC is outside this proof.

### H1-C · PASS

Clean candidate `e694b9ba2c1217cb242657b73ff7547ffdf27cbc`. Build, fresh PostgreSQL database seed, unit (1/1) and Playwright (4/4) exited 0. The held prerequisite produced zero publications. The exact first generation was acknowledged. Other-user and other-tenant requests returned empty lists and 404 for direct reads. The built entry point returned 401 for fixture credentials and no adapter was in the artifact. Report `.local/h1-e694b9b.json` SHA-256 `a5e2be96fd7c184e237fdd3c3b38260773d9fc3767b64619d744fff4bce7d2cd`.

Independent read-only reviewer `/root/h1_review` returned PASS. Binary diff from the H1-B candidate SHA-256 `b40db0aedffe1f74e6cee0ca668f9a57eb811872c5ac8e5a0f3fe25672e0f3c6`. No blockers. Reviewer suggested an additional direct request without the scoped receipt to exercise the SQL guard.

### H1-D gate

FR-04, FR-06, NFR-03 and restoration/branch portions of AC-04, AC-06 and AC-13. Use two isolated authenticated browser contexts. Create and acknowledge A's draft. In B, choose the exact acknowledged generation, then verify its item, mode, raw operands and semantic focus. Save a child source, advance both sources independently and read both final heads and A's original parent.

### H1-D · PASS

Clean candidate `ac80d763d6688c9dbf090f7be1d5346a840d7a06`. Build, fresh PostgreSQL fixture, unit (1/1) and Playwright (5/5) exited 0. Both heads independently reached generation 2, the original parent remained readable, and an older publication returned 409. The additional H1-C request with an invalid prerequisite receipt returned 409. Report `.local/h1-ac80d76.json` SHA-256 `6bac5de575c2c1da05206b6af3f4176cc1b40226ccfe8e54cfc377de568b4265`.

Independent read-only reviewer `/root/h1_review` returned PASS. Binary diff from H1-C candidate SHA-256 `0de80931d4cf9f1ce643d4f106e27e963630b075684017bd4d0a7e2be606af7a`. Reviewer verified exact parent/history, source separation, stale-generation rejection, executable proof and both approved fingerprints.

### H1-E and H1-01 gates

FR-02, FR-04, FR-06, FR-09, NFR-03 and AC-02, AC-04, AC-06, AC-09, AC-13 in the H1 scope. Run the full H1 browser suite, unit tests, build and repeatable seed on one clean revision. In two isolated contexts, distinguish blank from zero, change the catalog pack size, retain the frozen pack size, disconnect A and save a new local generation. B must restore acknowledged preview 27 and edit it to 28. Verify the untransferred A generation stays local while disconnected, both private heads survive, unrelated identities cannot access either head, and PostgreSQL returns NULL official quantity and zero Record events. Use separate read-only review on the same final candidate.

### H1-E and H1-01 · PASS

All five subtask proofs ran on the same clean candidate `f66cd178c157f4025b2129ffb8ffba01b884f85c`. Windows, Node 22.16.0, PostgreSQL 17 on loopback, Edge 158.0.4370.45 headless, Playwright 1.65.2. Gates: `npm run build`, `npm run db:seed` twice against fresh fixture database `h1_f66cd17_30124`, `npm run test:unit` and `node node_modules/@playwright/test/cli.js test --reporter=list,json`. All commands exited 0. The unit suite passed 1/1 and the browser suite passed 6/6 with zero skipped, unexpected or flaky results. Build bound the browser to the compiled client and server. Both approved SHA-256s and clean status were checked on the candidate. Report `.local/h1-f66cd17.json` SHA-256 `5688ad786c7a77a55b315d17770547785f0f853b839e121e041152b54c54c43c`.

Blank and zero rendered distinctly. The live catalog pack size changed to 20 and the frozen size was 12. While A was disconnected, its newly saved raw operand `04` did not publish. B resumed A's acknowledged preview 27, edited it to 28, and saved its own private child with raw operand `4`. After A explicitly synced again, both heads survived and unauthorized fixture identities could not list or read them. The final read-only PostgreSQL query returned NULL official quantity and zero Record events.

Independent read-only reviewer `/root/h1_review` returned PASS for H1-E and H1-01 with no blockers. Exact binary diff SHA-256 `3ca1b847d8a37b9e0f8304aa242f5c8fdfeca8b46e1da0e50c9684e0c978ac25` from H1-D and `840a2c2074269115ee9abe6691ffcd1233b2baa74904c7c4fe5f1ad861222a32` from H1 entry. Reviewer verified all six browser results, artifact separation, both approved digests, and the database quantities, Record event count, and independent heads in a read-only transaction.

D-10 ends at H1-01. Await separate project-owner authorization before H2 or any later implementation, deployment or publication.

## December 3, 2026 D-04 owner approval receipt

The project owner approved [D-04 offline lease rights and duration](decisions.md#d-04-offline-lease-rights-and-duration) on December 3, 2026. The approval covers a 24-hour, server-authoritative offline lease, locking and preserving pending work on expiry, and online reauthentication and server-side revalidation before eligible work can synchronize. D-05 and D-06 remain deferred. H2-01 requires separate project-owner authorization.

Entry checks found a clean Windows checkout on main at 7b4b89b56d41e3f6ec9cb9644b42c50ede2d12f3. Its local origin/main and GitHub's live main matched HEAD, with zero commits ahead or behind. Working-tree bytes matched the committed D-08 and D-09 approval fingerprints. H1-01 remains the last verified product milestone.

This documentation candidate is unstaged. The audit checks the exact three-file diff, the historical build-log byte prefix, and both approved fingerprints. The committed column hashes exact Git blobs at the entry revision. The candidate column hashes exact working-tree bytes. To verify the build-log candidate, replace only the 64 hexadecimal digits of its candidate self-digest in the table below with 64 ASCII zeroes. Hash the complete resulting file, including all prior receipts and the final newline. Require exactly one build-log row in this receipt.

| File | Committed SHA-256 | Candidate SHA-256 |
|---|---|---|
| AGENTS.md | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 | b44a254321ec3abdd922676a509e67ffad7f707082af3736237de8f9a1c22464 |
| PLAN.md | 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07 | 82ded35b04cb3b6f9d7592981ed05739742472e40378cb33abd09f8948a17c07 |
| SPEC.md | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 | 8c3715282ed52fc45f3c80bf962173ef69cc9db9cad3a7744be9a02f6f84a8c3 |
| docs/harness/approval-policy.md | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 | 9737c47c20d84f1045b6024215b4ea1f35151a774d32cc0d7e483f3ffb9acd98 |
| docs/harness/build-log.md | b690e00cbe568156cd7e33d38d2cec3edb2b590a75e37609702e4fdfd3608a98 | f71f3a06df5f80153c3a86c1f453e857e178f40589e8614f9dfb5e3dcc572076 |
| docs/harness/checkpoint.md | 275bc0b843f436889eafcd394677921090205e73ef901da3be55fcb3c4bfc0d7 | 8e9a8572546ab2159e110fb86a9f09efc75ed03c3ad217941f9a6abf83658ced |
| docs/harness/decisions.md | 69b1e4a510d6025a67d61d254bb612243cf393dba755c120e59e4f6095f9a158 | 3fa0394efc66647dbd63c48fc219decb41d6c8fc1e8b1f28758dbb5a91e66580 |
| docs/harness/evaluation-policy.md | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 | 6933d6f22a7c3b3c7790e17cf6074ac8ab7b8ad89cd6e730b26df6a65255ccd9 |

## H2-01 · HUMAN_DECISION_REQUIRED

On December 3, 2026, the project owner granted [D-12](decisions.md#d-12-h2-01-implementation-authorization). The local checkout was clean on main at `2faa7ecec2857bcd8169c878e3be0ebef9bfa8b5`. Local origin/main and GitHub live main matched. The exact working-tree SPEC.md and PLAN.md SHA-256 values matched D-08 and D-09 before edits.

AC-05 and the H2-01 termination gate require the warmed profile to reopen offline after the browser process has exited. D-04 requires expiry based on a server-authoritative 24-hour deadline and prohibits extension by an unverified device clock. The server can issue the deadline. Checking it offline after a restart still needs trusted elapsed time. A browser monotonic clock covers one browser execution, and a timestamp stored in IndexedDB cannot establish how much time passed while the browser was closed. See [W3C High Resolution Time, Clocks](https://www.w3.org/TR/hr-time-3/#sec-clocks).

The owner needs to approve a trusted time source and supported environment for offline restart, or explicitly revise the guarantee. Locking on every offline restart would prevent the current AC-05 recovery proof. Accepting a normal system clock on restart would make local expiry dependent on an unverified clock. No product candidate or new executable proof was produced. H1-01 remains the last verified milestone.

## December 3, 2026 D-13 decision and documentation candidate

The project owner approved D-13 and the successor roadmap direction at clean main `5773f85c40f290ce9128e0f812150c85060df2f6`. The local tracking ref and GitHub live main matched. D-13 resolves the restart policy question recorded above. The authorized writer revised SPEC.md, PLAN.md, the decision register, this log and the checkpoint. Historical H1 acceptance and the original D-08, D-09 and D-12 receipts retain their original scope.

Candidate exact-byte SHA-256 for separate owner review:
- SPEC.md `215603dfdda4129af36927fcdbb5d711e00b14bc604ae27c9d3efd68ebf2382f`
- PLAN.md `25c95b088975f3516f6e7a68d8a618f57b51908ec4095754dec9ef9b9f7c3f1f`

Proposed successor authorization, awaiting the owner: authorize Codex for H2-A only against the two fingerprints above after their separate approval. Deliver and test the versioned static shell under the H2-A gate, run affected H1 regressions, record revision-bound evidence, obtain independent read-only review and stop. Protected caching, lease issuance and later tasks require their own authority. No product gate ran for this documentation revision.

## December 3, 2026 final H2 documentation candidate handoff

Verified a clean local checkout on main. Local HEAD, origin/main and GitHub main matched at 5b40ffbdf79730160a9b44b5cfb2e3dc1eb15264, with zero divergence. The working files mirror the committed SPEC.md and PLAN.md blobs byte for byte. Both representations use LF line endings. The hashes below use the raw bytes without normalization.

| Pending renewal | File | Exact SHA-256 |
|---|---|---|
| D-08 | SPEC.md | 4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2 |
| D-09 | PLAN.md | 268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb |

The checkpoint already listed these fingerprints. This handoff binds them to the verified committed revision. The earlier D-13 candidate fingerprints above describe the superseded candidate at 5f73be24182728bc319a03fc045971f224ef4a7a and remain historical. SPEC.md and PLAN.md were frozen for owner review. H1-01 remains the last verified product milestone.

D-08 and D-09 renewals await explicit approval of the exact fingerprints above. D-12 is historical. Any successor H2-A authorization requires a separate owner decision after both renewals. This receipt records documentation verification only.

## December 3, 2026 D-08 and D-09 renewal receipt

On December 3, 2026, the project owner explicitly renewed D-08 and D-09 for the exact bytes below. The working files and committed blobs matched at approval recording entry a67352dabc62254a9a84fd03999902cc6a2b1bbe.

- D-08 approved SPEC.md SHA-256 `4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2`.
- D-09 approved PLAN.md SHA-256 `268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb`.

These approvals cover the identified document bytes. D-12 remains historical. Successor authorization for H2-A awaits a separate owner decision.

The document approval gate is recorded. The H2-A product gate awaits separate authorization.

## H2-A entry and gate

D-14 authorizes H2-A only. Both approved hashes matched at entry. The three existing unstaged governance files were snapshotted before authorized additions. Run npm run build, npm run test:unit and the Playwright suite against the compiled servers and isolated PostgreSQL fixture. Exercise real service-worker installation and update, offline bootstrap and static cache contents. Record exact candidate evidence and stop for independent review.

### H2-A execution evidence

Base HEAD a67352dabc62254a9a84fd03999902cc6a2b1bbe. Tested working-tree inputs are identified by SHA-256 f4e75595d316ff973c37ade2816917e58dd5c1b8a11f7deb24ea7012b5c73812 of the sorted JSON file-hash map in the H2-A evidence manifest. Exact approved SPEC.md and PLAN.md hashes rechecked. Review requires the candidate diff plus this manifest. The candidate has no commit because the owner prohibited committing. The evaluation policy requires a clean full-SHA candidate and independent read-only review for PASS.

Windows 10.0.26200, Node 22.16.0, Vite 6.4.6, PostgreSQL 17.5, Playwright 1.65.2 and headless Edge 158.0.4370.45. Fixture database spectov_h2a on loopback port 55434. Commands and outcomes:

- npm run build — exit 0. Compiled client and server and emitted shell-worker.js.
- npm run test:unit — exit 0, 1/1 passed.
- npm run db:seed — exit 0 against the disposable fixture.
- node node_modules/@playwright/test/cli.js test --reporter=list,json with H1_BROWSER_CHANNEL=msedge — exit 0, 8/8 passed. H1 6/6 and H2-A 2/2 with zero skips or flakes. Raw JSON receipt SHA-256 3624d00ce91440dbab2bc9db0216c935dcf92982d18ab7ea0fe4a0e741155e5f.

AC-05 and AC-11 shell evidence. Warm navigation rendered connection guidance without protected content. A fresh disconnected context received the browser offline error and loaded online after connectivity returned. The actual cache spectov-shell-ad345e32305500a8a3eb0ba3ef769d6bc7e35e5f0e0bbfd5feab3b2246c7c07d held exactly /assets/index-B-QZ9cu8.js, /assets/index-Pco_VpZ-.css, /index.html after authenticated item and private checkpoint operations. Offline API fetch failed. A test HTTP server supplied a mismatched compiled asset with HTTP 200. The replacement worker became redundant and the previous shell still loaded offline. A complete replacement waited while an old client remained, then activated after it closed.

Assessment is BLOCKED for acceptance pending independent read-only review and a clean full-SHA proof candidate. Developmental gates passed. Physical restart, storage eviction and deployed-origin behavior were outside the executed browser tests. H2-A awaits review. H2-B remains outside D-14.

## December 3, 2026 D-15 authorization and H2-A proof plan

The owner authorized VS Code Codex for H2-A, H2-B, H2-C, H2-D, H2-E, and H2-02 in sequence. Entry status was clean. Local HEAD, origin/main, and live GitHub main matched `07d27fa22457a06bceb323c1455857ed58efa780`. Exact working-file SHA-256 matched D-08 `4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2` and D-09 `268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb`. D-13 remains governing. D-14 is the historical H2-A-only authorization.

H2-A covers FR-05 and NFR-01, with the static-shell portions of AC-05 and AC-11. On an isolated clean checkout of the full candidate SHA, use a fresh loopback PostgreSQL 17 fixture and headless Edge. Run `npm run build`, `npm run test:unit`, `npm run db:seed`, and `node node_modules/@playwright/test/cli.js test --reporter=list,json` with `H1_BROWSER_CHANNEL=msedge`. Expect exit 0 for every gate, unit 1/1, H1 browser 6/6, H2-A browser 2/2, zero skips or flakes, and shell-only warm navigation, cold bootstrap, failed update preservation, waiting activation, and static-only shell cache contents. Preserve exact candidate identity and evidence for separate read-only review. H2-B requires documented H2-A PASS. D-15 stops at H2-02 for owner acceptance.

### D-15 H2-A exact-SHA execution

Candidate `07d27fa22457a06bceb323c1455857ed58efa780`, base `a67352dabc62254a9a84fd03999902cc6a2b1bbe`, binary diff SHA-256 `8a482958a3a591e72754bbe325f59515f58e98cdb826310fc2a0d122f8bee42b`. The isolated checkout was clean before and after the corrected run. Both exact approved document hashes matched. Windows 10.0.26200, Node 22.16.0, Vite 6.4.6, PostgreSQL 17.5, Playwright 1.65.2 and headless Edge 158.0.4370.45. The fixture used a newly created `spectov_h2a_d15_prod` database on isolated PostgreSQL at `127.0.0.1:55435`. The fixture stopped after verification.

Setup and initial attempt. The sandbox blocked local clone and process startup. Command approval allowed a clean local clone, offline dependency installation and fixture startup. The initial PostgreSQL launcher remained attached while the server was listening, so the gate ran in a separate invocation. The initial browser run exited 1 with H1 6/6 and H2-A 0/2 after the runner set `NODE_ENV=development`, which excluded worker registration from the compiled bundle. Both tests timed out waiting for `navigator.serviceWorker.ready`. The initial report SHA-256 is `4b82600ba6c7a10632bf8e72990c70ed4773a94eb5b47dc72e76ba5ecba7b285`, under `.local/d15-h2a-07d27fa/evidence/`. The launcher released when the fixture shut down and its pending create attempt then found the fixture offline. The corrected run used the normal Vite production build settings and a fresh database. No product repair was applied.

Corrected proof. `npm run build`, `npm run test:unit`, `npm run db:seed`, and `node node_modules/@playwright/test/cli.js test --reporter=list,json` all exited 0. The unit suite passed 1/1. The browser suite passed 8/8, with H1 6/6 and H2-A 2/2, zero unexpected results, skips or flakes. Both the warm/cold static-only shell test and the failed-update preservation and waiting-activation test passed. A separate read-only PostgreSQL transaction observed `official_quantity IS NULL` and zero `record_event` rows.

Evidence directory `.local/d15-h2a-07d27fa/evidence-production/`. SHA-256 values follow.

| Artifact | SHA-256 |
|---|---|
| `playwright.json` | `a0d550e1e02a49e4ae0f5663bbecb23f1478b195979c426642e824a6c8a4f69` |
| `build.log` | `1dea288b55ee5349195b0846b96e91e8d918c3384ad97aa87513cee14373c0b3` |
| `unit.log` | `7ce767521ff4544b28d137990c58797bbaacc9910e13b2a41e692a7cdd7e333a` |
| `seed.log` | `de082904b6e2ac704a0f5f99a0603647487bca80809b4122ba886a31070afe43` |
| `db-assert.log` | `d929eb5dda5ff94d89eb05c190f10f0b0345d2e56fbc49b9bb4386edb1b1ebea` |

### H2-A · PASS

Independent read-only reviewer `/root/h2a_review` returned PASS on December 3, 2026 for base `a67352dabc62254a9a84fd03999902cc6a2b1bbe` to candidate `07d27fa22457a06bceb323c1455857ed58efa780`. The reviewer independently verified the clean checkout and status receipts, both approved document hashes, the candidate diff, all three manifest hashes against compiled assets, all eight corrected browser results, the build, unit and seed gates, and the read-only database assertion. The reviewer verified the preserved initial timeouts and the corrected production artifact. The trailing blank line in `tests/h2-a.spec.js` was nonblocking. Review covers the static shell. Protected recovery and physical qualification belong to later H2 gates. D-15 permits H2-B to begin.

### D-15 H2-B gate

Scope FR-04, NFR-01 and NFR-03, with the durable checkpoint portions of AC-04, AC-06, AC-11 and AC-13. Run build, unit, fresh-fixture seed, the full Edge Playwright suite and a read-only database assertion. Use an isolated persistent browser profile with v1 active and archived records and an incompatible record. Compare committed records directly from IndexedDB across a held write, quota failure, transaction abort, interrupted upgrade and forced browser termination. Verify confirmation after transaction completion, whole generations, intact archives and incompatible payloads. Require a clean full-SHA candidate and independent read-only review for PASS. H2-C depends on documented H2-B PASS.

### H2-B · BLOCKED for acceptance

December 3, 2026. H2-B adds strict-durability IndexedDB writes, transaction rollback for failed writes, collision-safe archiving, and a compatibility notice for archives that the current editor cannot open. The v1 store layout is unchanged. Fault injection and forced browser termination are external to product code. The browser test holds and releases a write, injects quota and abort faults, then interrupts a synthetic version upgrade by crashing its isolated Edge process. A separate same-origin probe confirms the complete latest checkpoint, archive, and incompatible record survived. The editor restores the confirmed raw input and focus, then successfully switches to the archived head. The probe compares the serialized IndexedDB values independently of the editor UI.

Developmental run on base `07d27fa22457a06bceb323c1455857ed58efa780` plus the three H2-B product/test files `client/checkpoint.ts`, `client/main.tsx`, and `tests/h2-b.spec.js`. Verified the tested overlay matches the primary checkout's file bytes. Environment matches the corrected H2-A proof. The database was a fresh `spectov_h2b_dev` on isolated PostgreSQL at `127.0.0.1:55435`. The build, unit, seed, Playwright and read-only SQL commands from H2-A all exited 0. Unit passed 1/1, H1 browser 6/6, H2-A browser 2/2 and H2-B browser 1/1, with zero skips, unexpected results or flakes. The SQL assertion returned `official_quantity IS NULL` and zero Record events. The disposable PostgreSQL instance stopped successfully.

Evidence is under `.local/d15-h2b-development/attempt-1/`. The tested input manifest `inputs.sha256` has SHA-256 `ebe1d8b44a6b2beb54ce2402963ee8ca8c666d6af00902ea186911f4a09c7bd8`. The Playwright receipt `playwright.json` has SHA-256 `ba7388d59723c65fd15a0b3f1a7d7afdb10e017b3a948893e4d8318fbe195daa`. The directory also contains the build, unit, seed, SQL, exit-status and input status receipts. Both approved document fingerprints still match.

Owner action required. D-15 reserves commits for separate instruction. The H2-B overlay is uncommitted and its proof is developmental. Resume when the owner supplies or authorizes a local H2-B candidate commit. Rerun the stated gates on that clean full SHA and give a separate read-only reviewer the exact base and candidate diff, approved hashes, and fresh evidence. Record the disposition. H2-C may begin only after documented H2-B PASS.

### December 3, 2026 H2-B clean-candidate receipt · BLOCKED pending independent review

The owner supplied committed candidate `60031287e5ccd6c780a949867117ead22181c215`, with parent `07d27fa22457a06bceb323c1455857ed58efa780`. This supersedes the previous blocker about the missing candidate commit. At entry, local main, local origin/main and live GitHub main matched that SHA. The primary index and working tree were clean, with no non-ignored untracked files. The isolated checkout remained clean before and after execution. All 35 tracked inputs matched their exact Git blob bytes. D-08 SPEC.md SHA-256 `4bb67873f493378f2a4ac6c1ba1dea334d1f91f4227fbd82ad5ad755569357f2` and D-09 PLAN.md SHA-256 `268ee124d4ddc94d04be39498cfc9409e625ddfd73cf65e49b477951d30c12cb` matched in both checkouts.

Windows 10.0.26200.0, Node 22.16.0, npm 10.9.2, Vite 6.4.6, PostgreSQL 17.5, Playwright 1.65.2 and headless Edge 158.0.4370.45. With `NODE_ENV` unset, Vite used its production default. `H1_BROWSER_CHANNEL=msedge`, `CI=1` and one Playwright worker. `npm run build`, `npm run test:unit`, `npm run db:seed` against fresh loopback database `spectov_h2b_6003128`, and `node node_modules/@playwright/test/cli.js test --reporter=list,json` all exited 0. Unit passed 1/1. Browser passed 9/9 with H1 6/6, H2-A 2/2 and H2-B 1/1, zero skips, unexpected results, flakes or retries. The fixture stopped successfully. The production compile included worker registration and the artifact scan found no fixture-authentication or H2-B fault-control markers.

The H2-B test verified strict write durability, a held write with no premature confirmation, visible input and unchanged committed data after quota and explicit abort faults, and a complete confirmed generation. A separate same-origin IndexedDB probe verified the confirmed and archived records, including the incompatible payload, survived an interrupted synthetic version upgrade and a forced Edge crash. The editor restored input and focus and activated the compatible archive. The probe confirmed all three records remained intact across the branch swap. A separate read-only PostgreSQL transaction returned `t|0` for `official_quantity IS NULL` and `record_event` count.

The synthetic synchronous quota throw covers the transaction callback's failure and rollback behavior. Native quota exhaustion and asynchronous quota error delivery remain unexercised. `schemaVersion` distinguishes known and unknown versions, but does not validate malformed v1 data or key/payload consistency. The probe compares serialized logical keys and values rather than browser storage files. The test covers a rolled-back synthetic upgrade on a browser-process crash, with no claim for power loss or completed migration. It checks focus after crash and caret data in the probe, and does not exercise an archive-key collision. The review package gives details.

Two runner setup errors were corrected without product changes. The first PowerShell wrapper failed to parse before creating a checkout. A subsequent artifact scan incorrectly interpreted an array of six `False` results as a match and stopped before seeding or browser testing. The corrected scan looked for actual matching lines. The partial run's artifacts are retained in `.local/h2b-6003128-proof/review/`.

The review handoff and exact commands, outputs, exit codes, and hashes are in `.local/h2b-6003128-proof/verified/review/`. `candidate.diff` SHA-256 `d100cd863e97e7a76b124c434a141c381a1e88f7b802f873d8432e68827a9744`. `inputs.json` SHA-256 `7e9d84e864f6e8ad0512e449411040495b93b2e9d1f3750e8d0ca1e8a91719b0`. `playwright.json` SHA-256 `e984bb09832cda0edcc0700ab4a6cb2b4c0b6b4fa2f3e5078c6c5193d0a55fc1`.

Clean executable proof is complete. H2-A remains PASS. H2-B acceptance stays BLOCKED until a separate read-only reviewer records PASS for this candidate. This handoff stops before H2-C.

### December 3, 2026 H2-B repair attempt 1

Independent read-only reviewer /root/independent_h2b_review returned RETRYABLE_FAILURE for 60031287e5ccd6c780a949867117ead22181c215. Archive activation could commit a wrong-item v1 record before the editor rejected it. Startup swallowed the compatible-update message for unsupported active data. The original receipt and handoff in .local/h2b-6003128-proof/verified/review/ remain historical.

Repair under D-15. Validate the checkpoint shape, item, and stored key or selected source and generation before any archive mutation. Guard active reads and saves, preserve unsupported values, and surface the compatible-update message. Regressions compare all logical keys and records across rejected activation and archive collisions. They also check unsupported and malformed active heads, legacy v1 compatibility, and post-crash caret restoration. No store schema or approved document changed.

Developmental proof at base 648951b11f60ed9f046e938ac66c28d0af792330 with the H2-B product and test changes applied. Tested input manifest SHA-256 c06871ab5b9e37471c62b509551933ac57eafc738d3a255dd95bfdfa5a9bf3cd. Playwright JSON SHA-256 c2b191a7389dc5df603c4c1fd6733d0b38f4c787ef0ee1c50e575dafaa579cdb. The first local build exposed a TypeScript narrowing error, corrected within this repair attempt. Final npm.cmd run build, npm.cmd run test:unit (1/1), npm.cmd run db:seed on fresh loopback PostgreSQL database spectov_h2b_repair, and node node_modules/@playwright/test/cli.js test --reporter=list,json all exited 0. On headless Edge with H1_BROWSER_CHANNEL=msedge and CI=1, H1 6/6, H2-A 2/2 and H2-B 5/5 passed with no skips, unexpected results or flakes. The read-only SQL assertion returned t|0 for official quantity NULL and zero Record events. Production artifacts did not contain the checked fixture or fault markers.

H2-B acceptance is BLOCKED pending a clean full-SHA repair candidate, exact-SHA rerun and separate independent read-only review. Native quota exhaustion, asynchronous quota errors and physical power loss remain untested. D-15 requires separate instruction before committing or pushing. H2-C remains gated.

### H2-B clean repair proof at 1836b47

The owner supplied repair candidate 1836b4719ee5ea0430b7efa3c264ace793b88955. Local main, origin/main and live GitHub main matched. The primary checkout was Git-clean, with mixed working-tree line endings in tests/h2-a.spec.js. A separate checkout with LF verified all 35 working files against the committed blobs before and after proof. Both approved D-08 and D-09 fingerprints matched. The proof base for the diff is 07d27fa22457a06bceb323c1455857ed58efa780.

Build and unit gates passed with npm.cmd run build and npm.cmd run test:unit (1/1). Fresh PostgreSQL 17.5 fixture spectov_h2b_1836b47_short on loopback passed npm.cmd run db:seed. Headless Edge 158.0.4370.45 ran node node_modules/@playwright/test/cli.js test --reporter=list,json --output with a short temporary profile path. H1 6/6, H2-A 2/2 and H2-B 5/5 passed, with zero skips, unexpected results or flakes. The read-only SQL gate returned t|0 for NULL official quantity and zero Record events. The fixture stopped. The production artifact scan found none of the checked fixture or fault markers.

The initial proof run failed to open IndexedDB in the persistent profile under the longer checkout path. With the shorter path and a fresh database, the full suite passed on the same candidate bytes. The initial failure and setup wrapper logs are preserved in the proof package. Native quota exhaustion, asynchronous quota errors and physical power-loss durability were outside the executed proof.

Evidence package .local/h2b-1836b47-proof.zip. Candidate diff SHA-256 b99cf312c3fa3d8322a82b440575609cce6fe111ef80f0becc06d29da2b41179. Input manifest SHA-256 01571304c9bd5bb804687e9f5591c34dc362bbbbf5e4ff1c570717835ed4120b. Successful Playwright receipt SHA-256 07138084f042afb9a92f25e6ca05ebf1ed4899fceb24d5bfe561471544257c03.

Independent read-only reviewer /root/independent_h2b returned PASS for 1836b4719ee5ea0430b7efa3c264ace793b88955. Verified the binary diff, all 35 clean-checkout inputs, approved hashes, executable receipts, SQL t|0, and artifact scan. The reviewer confirmed in-transaction validation precedes archive mutation and checked preservation, compatibility and caret regressions. No blocking findings. Test helper indentation was nonblocking.

### H2-C developmental proof and candidate handoff

D-15 H2-C follows the independent H2-B PASS at 1836b4719ee5ea0430b7efa3c264ace793b88955. Scope is FR-04, FR-06 and NFR-03 and the H2-C portions of AC-04, AC-06 and AC-13. The existing v1 heads store is preserved when v2 adds a separate claims store. A tab holds a browser-managed liveness signal. IndexedDB transactions fence writes with token, epoch and expected head. A duplicate starts read-only and can fork explicitly or take ownership. The editor revalidates ownership on wake and before publication. The existing server acknowledgment and H1 publication boundaries still apply.

Developmental proof ran npm.cmd run build, npm.cmd run test:unit, npm.cmd run db:seed on fresh loopback fixture spectov_h2c_dev1, and node node_modules/@playwright/test/cli.js test --reporter=list,json --output with a short temporary profile path. Final build and seed exited 0, unit passed 1/1, and headless Edge passed H1 6/6, H2-A 2/2, H2-B 5/5 and H2-C 4/4. No skips, flakes or unexpected results. The read-only SQL gate returned t|0 for NULL official quantity and zero Record events. Production artifacts contained none of the checked fixture or fault markers. An initial build reported possibly missing Web Locks query data. The corrected candidate stays read-only in that circumstance.

H2-C browser evidence covers duplicate isolation and both save-versus-takeover orderings, stale archive refusal, exact preserved heads, and read-only fallback. The wake test dispatches a lifecycle event. Physical sleep or OS suspension was outside the proof. The server publication path rechecks ownership before sending and still uses normal server acknowledgment semantics for requests already sent.

Developmental input manifest SHA-256 a8f73c2d319ede32c75cdcb351599f43550e73d9bf14558cf70de2d7f1bc86c1. Playwright JSON SHA-256 413b960af2d59af068ca9de1ecb6cfc816794a88d293da4fe3eb0a9215a742c4. H2-C acceptance is BLOCKED pending an owner-supplied or separately authorized clean commit, exact-SHA rerun and independent read-only review. H2-D remains gated.

### H2-C repair attempt 1

Independent reviewer /root/independent_h2c_review returned RETRYABLE_FAILURE for 0e4353563c83da7f17ffa8bb9af616e44776e8df. The prior proof and reviewer handoff remain in .local/h2c-0e43535/proof/. The findings were a lost unpublished fork parent, unsaved input stranded after takeover, and a race between the final ownership check and publication dispatch.

The repair retains the exact local parent with the independent fork. Explicit sync retains any missing prerequisite generations through the existing authenticated checkpoint endpoint in history-only mode. The server checks assignment, item revision, receipt and ancestry, rejects conflicting generation content, and leaves a newer published head in place. A stale editor adds its own slot and claim without mutating the previous owner’s state. A shared Web Lock orders takeover against the final IndexedDB ownership check and publication dispatch. Requests dispatched first can finish after takeover. No storage schema or approved document changed.

Developmental proof against 0e4353563c83da7f17ffa8bb9af616e44776e8df plus the repair. Build, unit 1/1, fresh fixture seed, headless Edge browser 18/18 (H1 6/6, H2-A 2/2, H2-B 5/5 and H2-C 5/5), and read-only PostgreSQL assertion passed. Zero skips, unexpected results or flakes. The SQL gate returned t|0 for NULL official quantity and zero Record events. Production artifact marker scan passed. Tests verified both branches remain syncable when the fork parent was unpublished, history-only replay preserves exact content, a stale editor saves its unsaved input to an independent fork, and both publication-versus-takeover orderings.

Input manifest SHA-256 f3084a50966632d4d83f4d8abc08525411ffce093617f31898b50ea087488342. Final Playwright JSON SHA-256 ea0a42054cc60425113d98f8b0c657fcf65884d4bd7b551e390c9641f195f9b4. H2-C acceptance is BLOCKED pending a clean full-SHA repair candidate, exact-SHA proof and separate independent review. H2-D remains gated. Previously missing parent snapshots cannot be reconstructed from an already advanced head. Wake coverage remains synthetic.

### H2-C repair attempt 2

Clean candidate 8fff9692434a7dbd28d3ac607be16582a41547ca passed 17/18 Edge tests. The focused stale-fork test failed once in six repetitions. Failed receipts remain in .local/h2c-8fff969/proof/. Its assertion depended on UUID key order.

The test now finds the fork by parent lineage, checks its distinct source and stale input, and checks all three heads including the exact archive and the current owner's saved head. Developmental proof on that base plus the test change is in .local/h2c-order-repair-2/. Production build, unit 1/1, static marker scan, full headless Edge 18/18 and focused repetitions 10/10 passed. Each browser run used a fresh seeded PostgreSQL 17 fixture, zero retries and a read-only SQL check returning t|0. Full and focused Playwright JSON SHA-256 values are 757e2cc87c05ab84a49eeef5a6e62ff085cd8ad495b58cb83f2dfc2959ea5c8a and efeb276b538ed8b0fe1c85791302dcd7eee08c3ccb4479de32207b26f103a21f. The owner authorized one local commit. Acceptance requires exact-SHA evidence and separate review.

### H2-C clean candidate and independent PASS

Candidate f5f67b3f7c46277dcf2d2706e15c5abacfbcb037 on parent 8fff9692434a7dbd28d3ac607be16582a41547ca. Isolated checkout matched all 36 Git blobs before and after the full suite. Both approved document hashes matched. Commands and evidence are in .local/h2c-f5f67b3/commands.ps1, recheck.ps1 and proof/. Input manifest SHA-256 00b99c29144bddf30641af0e2eba9fdde4bcb3865d801e9dbf1bb5a0f37b034c.

Production build, fresh fixture seeds, unit 1/1 and six-file production artifact scan exited 0. Headless Edge 158.0.4370.45 passed H1 6/6, H2-A 2/2, H2-B 5/5 and H2-C 5/5. The formerly failing case passed 10/10 additional repetitions on a second fresh database. Zero retries or skips. Both read-only SQL checks returned t|0. Full Playwright JSON SHA-256 c497ae89cfcd6ae0b5e19ad34bc8e5629df83c58b60c4323c1a4afaf15a1dbba. Focused JSON SHA-256 7ccdd655f80ad9fd885c3fa0b0ca731b9cb66f443e9640c5cc2c8db05bde3bc3.

Separate read-only reviewer /root/independent_h2c_final compared both diffs with Git and verified exact inputs and receipts. Disposition PASS for H2-C (FR-04, FR-06, NFR-03; AC-04, AC-06, AC-13). Review confirmed fork lineage and archive preservation, stale input recovery, parent publication and both takeover/dispatch orderings. Wake coverage is synthetic. Physical suspension, sleep and OS restart remain unverified. H2-D is eligible under D-15.

### H2-D initial candidate

Owner approved the remaining H2 runbook with SHA-256 ee2e6fa7f7559eb54c40ffb7c70dc4ff776d9aa02823c423399c9949e12c176c and authorized local task commits. Entry main f5f67b3f7c46277dcf2d2706e15c5abacfbcb037 includes the prior independently accepted H2-C implementation. Preserve its acceptance receipts. Implement server-limited live grants, permanent lock on discontinuity, gated editor and storage operations, and an observation-only power-transition probe. Playwright models qualification only through its isolated fixture server. No physical target is enrolled. Build and unit (3/3) passed developmentally. Exact candidate gates and operator qualification remain pending.

### H2-D prequalification QA and bounded repair 1

Exact-SHA automated gates on 7f252a3b9deb54f8903b409c620b4731a073b010 passed (build, seed, unit 3/3, Edge 22/22, production marker scan, SQL t|0). See .local/h2d-7f252a3/proof/. Separate read-only QA /root/h2d_qa identified an abandoned upgrade that could alter the v1 schema after lock and late protected replies requiring a final authority check. New candidate aborts abandoned/expired upgrades, tracks the upgrade transaction, and rechecks private results after async boundaries. Regression cases cover delayed startup, blocked upgrades and a late picker response with the timer held. This is prequalification evidence only.

Read-only inventory covered a Windows laptop running Windows 25H2 build 26200.9974 and Edge 158.0.4370.45 under the Balanced power plan. `powercfg /a` reports S0 network-connected standby and hibernation disabled. No power transition or system setting change. The default authority enrolls no physical devices. Only isolated Playwright simulates a qualified profile. The unqualified fixture editor currently stays locked even online. Fixture-backed reauthentication and eligible recovery remain H2-E work.

### H2-D bounded repair 2

Exact SHA f1848284fd57257f5c63fee3b541ed336e649b40 passed 25/25 headless Edge, unit 3/3, build, seed, artifact and SQL gates. Independent prequalification reviewer confirmed its diffs and receipts. The writer found that repeated item reads could rebase the maximum deadline. Pin issue time to the authenticated fixture session and compute the remaining duration from the server observation and original expiry. Add response-age and immutable deadline assertions, graceful Edge process restart preserving two edited operands, and idempotent transaction abortion. Earlier evidence remains in .local/h2d-f184828/proof/. Physical qualification remains outstanding.

### H2-D clean candidate awaiting physical qualification

H2-D BLOCKED pending physical qualification. Candidate 4d209a8da81c67b6ae1bc30fb791ca8251b20c1a. Independent read-only reviewer /root/h2d_prephysical_review verified both Git diffs, all 41 tracked blobs and identical input manifests. Unit 3/3 and Edge 26/26 (H1 6, H2-A 2, H2-B 5, H2-C 5, H2-D 8) passed with no skips, flakes or unexpected results. Production build, fresh seed and marker scan passed. SQL returned t|0. Graceful process restart retained both edited operands and reopened locked. Repeated authenticated reads left the original expiry unchanged. No physical device enrolled; unqualified default fixture stays locked even online. Actual sleep, hibernation and Windows restart, scope-bound physical enrollment, protected-editor verification and final H2-D independent PASS remain pending. H2-E and H2-02 remain gated.

Evidence: .local/h2d-4d209a8/proof/ (commands.ps1, hashes.sha256, physical-worksheet.md). Playwright JSON SHA-256 3c096ea9d12536ab7f5f00ef65df22ed2cbea21f1278e64dc968a692fdb50735. Input manifest SHA-256 be451219bad0467dce1e5579756eb11f87a11b32e398fef8b6793b1844a6bbed. Clock-only loopback probe smoke passed on this SHA. Windows inventory reports hibernation disabled. No power settings changed.

## H2-D physical fixture enrollment handoff

Writer Codex, entry 7b1ba9bed00d38e80751311ff4965f36cd972b5c. H2-D FR-05, NFR-01/03, AC-05/11/13. Reproduced by source inspection: the loopback fixture had only header authentication and a process-wide model switch. Added a physical fixture mode using a per-run cookie in the dedicated Edge user-data directory. The fixture checks the full Edge version, origin and local configuration fingerprint before authenticating API requests. Developmental gates: npm run test:unit passed 4/4, including wrong profile token, origin, version, target and unavailable inventory. npm run build passed after retry with subprocess access (initial esbuild spawn EPERM). Product evidence and independent review pending.

From the clean candidate root, build and run `node tests/serve.mjs --identify-physical`. Record the digest with the clock-only worksheet. Use the reported Edge executable and user-data directory for the clock probe at 127.0.0.1:4185. The fingerprint covers the candidate, machine, firmware, Windows and stable Edge builds, dedicated profile path, fixture origin and power configuration. Recheck the digest after the worksheet observations. Treat a changed digest as a different target. The digest identifies a configuration. The completed clock observations and QA decision establish qualification.

Only after clock qualification, close the dedicated profile and run `node tests/serve.mjs --physical-qualified-clock <qualified-digest>` with DATABASE_URL set for the disposable seeded database. The fixture opens the profile briefly to install the credential, closes it, then prints the PowerShell command for the ordinary Edge session at 127.0.0.1:4173. Stop the server to disconnect the running editor. Preserve the profile directory through exit and restart. A new server run replaces the session credential. Keep the profile, credential and raw observations local.

## December 4, 2026 repository audit handoff

The owner authorized an uncommitted documentation and ignore-rule update on main at `b623ffb3b0f0be2e4937366204bb11a4797a8cdf`. Codex updated the README and ignore rules and generalized local checkout and hardware details in this log. The audit used the existing installation with Node.js 22.16.0, npm 10.9.2 and an isolated PostgreSQL 17 fixture. Both approved SPEC and PLAN fingerprints matched.

`npm.cmd run build` exited 0 on the approved retry after the sandbox blocked esbuild with `spawn EPERM`. `npm.cmd run test:unit` passed 4/4. `npm.cmd run db:seed` exited 0 twice on the same fresh loopback database. An approved smoke check of the compiled normal server returned 200 for the shell and 401 for the protected item endpoint after the sandboxed loopback attempt could not reach it.

`npm.cmd run test:browser -- --output=.local/audit-pw` exited 1 before running tests because the configured loopback port 4173 was occupied. Existing listeners were preserved and the disposable database server was stopped. Diff and ignore checks passed. The audit is developmental and did not change milestone acceptance. H2-D remains blocked on physical qualification and independent acceptance.

### H2-D AC enrollment and application evidence before Windows restart

Candidate 576f22388b21cdc1ab34ef24e5bb533bb7f2d79c, FR-05, NFR-01/03, AC-05/11/13. The independent AC enrollment review accepted fingerprint 7cfde108f676e1067badbad101e03217180899eae83d45e8ebce800853dd5e3d. Both complete fingerprint inputs reproduce their SHA-256 values. The older fingerprint was captured on battery. Only the power source and the DC PERFEPP and PERFEPP1 values differ. Both AC values remained 45. The eight accepted physical clock observations on 4d209a8da81c67b6ae1bc30fb791ca8251b20c1a retain their PASS. The existing AC clock transfer applies. See .local/h2d-576f223/proof/independent-ac-enrollment-review.md.

The unmodified physical authority enrolled the dedicated profile. Edge received a qualified grant with a 24-hour maximum. After stopping the loopback server the editor confirmed two saves, generations 1 and 2, preserving both operands. All dedicated Edge processes exited. A fresh Edge process opened the generic locked shell with identical heads and claims, zero application IndexedDB opens or transactions and only the item bootstrap GET. A separate authenticated run confirmed generation 2 and both operands. A 7.520-second measured renderer interruption triggered the continuity lock with unchanged storage and no further protected storage or synchronization activity. The earlier lifecycle-freeze attempt timed out and remains in the evidence directory. Physical deadline coverage comes from the short clock probe and deterministic application expiry coverage from the exact-SHA gates. The physical editor received its ordinary 24-hour grant.

Fresh clean exact-SHA proof in .local/h2d-576f223/g-154705/ passed the production build, artifact scan, unit 4/4, Edge 26/26, separate focused H2-D 8/8, and SQL t|0. Both browser runs had zero skips, unexpected results or flakes. The physical fixture SQL also returned t|0. Independent pre-restart reviewer /root/fingerprint_equivalence confirmed these results. Product disposition remains BLOCKED pending the operator's Windows restart, the offline same-profile storage comparison and final read-only product review. The final pre-restart storage hash is cd0d3027ee0db4a15232b262f62d1c3bf857d79e341d72556fa1144a3422275d. Raw observations and prior failed attempts remain local. H2-E remains gated.

### H2-D final independent product PASS

Read-only reviewer /root/fingerprint_equivalence returned PASS for 576f22388b21cdc1ab34ef24e5bb533bb7f2d79c on AC fingerprint 7cfde108f676e1067badbad101e03217180899eae83d45e8ebce800853dd5e3d. The operator restarted Windows on December 3, 2026. Windows recorded a new boot at 16:01:13 UTC. The same dedicated profile reopened the offline locked shell with no protected controls and zero application IndexedDB opens or transactions. Only the item bootstrap GET was attempted with the fixture stopped. The complete storage hash matched the generation-2 pre-restart snapshot. The prior clock-probe attestation remains attributed to the clock qualification.

The reviewer confirmed the full and focused exact-SHA receipts and matching input manifests. No blocking findings. Evidence in .local/h2d-576f223/proof/ includes product-after-restart-1796313772571.jsonl (SHA-256 ce45266a24739d5dd26b4f123a4bc55b7a8d6fcf422f5c2fccbaba0e9ff7b547) and independent-final-product-review.md. The H2-E entry gate is met.

### H2-E exact candidate and independent PASS

Independent read-only reviewer /root/fingerprint_equivalence returned PASS for 1c5aad5868e0c93d19f865ae9f66728f3393f1f9. H2-E covers FR-04/05/06 and partial FR-09, NFR-01/03, AC-04/05/06/11/13 and partial AC-09. Physical enrollment is exchanged for an in-memory recovery key scoped to the authorized item and revision. The assigned row, current target and unconsumed credential are checked before private item fields or the bounded lease are returned. Earlier candidates 5175854, 4e3c5d9 and 83553b5 remain in local history with their evidence. The owner explicitly authorized the additional recovery-exchange repair after the 83553b5 review.

Exact candidate receipts in .local/e-f-162735/ and .local/e-a-162835/ passed build, production marker scan, unit 5/5, focused Edge 7/7, unfiltered Edge 33/33, and read-only SQL t|0. Zero skipped, unexpected or flaky tests. Before and after source manifests matched. Supplemental observations checked response order in both directions and identical acknowledgment, head and history rows across reconnect with zero write requests. The actual production entry served the static shell and denied protected routes. The physical-style exchange test used a simulated target checker. H2-02 is eligible and requires separately bound Windows and Edge integration evidence.

### H2-02 pre-restart integration evidence

Frozen SHA 1c5aad5868e0c93d19f865ae9f66728f3393f1f9. Fresh reviewer /root/h2_02_independent approved AC-only clock evidence transfer for fingerprint 61b54b66f0e3faa20800bc311c8916f16d66ed53fae6db3f56166863d2fd1e36. The clock code and probe match the original physical PASS. The prior AC configuration and this target have identical hardware and power inputs. The candidate and dedicated profile path account for the fingerprint change.

The enrolled application received a qualified grant through the fresh exchange, confirmed offline generations 1 and 2, and locked after a measured 7.522-second interruption. Full Edge exit and reopen preserved the exact profile storage hash and showed the locked shell with zero application storage opens or transactions. The isolated database returned t|0. Evidence and resume commands are under .local/e-a-162835/h2-02/. The fixture is stopped. The operator-initiated Windows restart, offline storage comparison and fresh online recovery remain pending, followed by final independent review and owner sign-off.

### H2-02 final independent technical PASS

Fresh read-only reviewer /root/h2_02_independent returned PASS for 1c5aad5868e0c93d19f865ae9f66728f3393f1f9 on AC fingerprint 61b54b66f0e3faa20800bc311c8916f16d66ed53fae6db3f56166863d2fd1e36. The operator restarted Windows on December 3, 2026. A new boot was recorded at 16:55:20 UTC. The offline locked shell reopened with zero application IndexedDB opens or transactions, and the complete storage hash matched the pre-restart snapshot. Fresh online recovery restored generation 2 with both saved operands and issued no checkpoint writes. The acknowledgment, head, history and Record event counts remained zero and official quantity remained NULL. The fixture stopped.

The reviewer verified the H2-A through H2-E entry records, exact manifests, 5/5 unit, 7/7 focused and 33/33 unfiltered Edge tests, both response orders, the production entry and artifact checks, and the physical receipts. See .local/e-a-162835/h2-02/independent-final-integration-review.md. Final project-owner acceptance remains pending under D-15.

### Phase H2 owner acceptance

On December 3, 2026, the project owner explicitly accepted the frozen integration candidate 1c5aad5868e0c93d19f865ae9f66728f3393f1f9 in the Codex chat. The H2-02 technical PASS and the owner's decision complete Phase H2 under D-15. See the decision register and the local owner acceptance receipt.

## H3 entry

Fresh isolated product checkout at the accepted H2 SHA matched the approved raw SPEC and PLAN digests. Owner authorized sequential H3-01 and H3-02 with separate testing and independent review.

### H3-01 candidate attempts

- Initial candidate 37dcbdf3e21790e147c046fdf8a6c7181ec4a851 received independent RETRYABLE_FAILURE. Successive recordings could accumulate dependencies that blocked revision advancement. An expired command could incorrectly allow a replacement while its outcome remained unknown.
- Repair 4cd3f7596ad6fe9040bec653602af91a697f3a0e scopes each queued generation to its operation and selected parent, and blocks replacement when the prior outcome is still inconclusive. Focused Edge and independent API and IndexedDB checks passed. The full suite's 33 legacy cases passed. Its H3 case failed on a global private-head count because the preceding legacy cases left 10 valid heads.
- Candidate c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b scopes the assertion to the attempted generation. Fresh focused Edge passed with 2 observations, 2 journal changes and 2 receipts. Independent external proof passed duplicate and changed-payload cases, authorization isolation, deadline crossing, snapshot/write ordering, aborted queue, forced Edge termination, locked offline reopen, exact queue recovery without delivery and aborted shared apply. Exact evidence is in the local work/test-proof/h301r2/proof directory.
- Physical qualification preflight compared the exact candidate with the accepted H2 clock-target inputs. The clock, probe and dependency lockfile are unchanged. The current device is on battery, while the accepted configuration is on AC. The power plan and sleep-state inventory match. Physical queue qualification and final independent disposition must be recorded before authorizing H3-02.

Independent exact-candidate executable result for c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b. Build, 5/5 unit, 1/1 focused Edge and 34/34 unfiltered Edge passed. No skips, unexpected outcomes or flakes. Before and after 49-blob manifest SHA-256 8aca9755bbf0033db9ce3a1715b005384a59dc2dbb0208a503904393f43f2773. Full Playwright JSON SHA-256 48689b3927ce25ebcd4a34925f61ac33766da79340429cde9df4fb9018c7eb1e. Hash index SHA-256 2c44fbd44e917702e1bf65c8d8445f4f70c46d2fa1c88da4719b60ffbec3c027. New production routes returned 401 and no-store under fixture headers. The model evidence does not supply the outstanding enrolled physical check.

Independent H3-01 PASS on December 4, 2026 at c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b. Reviewer acceptance verified the clean automated record and physical receipt SHA-256 1c3190e900aa0c65e395842c9e4cc06479f7c5fe96f3adbfcbc16e32bdf44514. Exact AC fingerprint 37a55197f29fc763c97a4301e562519e505c0bed8a37a993db372f7b29bc3bb1 matched the accepted envelope after substituting candidate and profile. The original offline command survived Edge termination and recovered under fresh authority with zero effects until an explicit send produced one observation, one journal change and one receipt. The first physical attempt timed out at startup and remains in the local proof history.

### H3-02 candidate attempts

Entry verified on December 4, 2026: h3-record-count at c2eb54ba36ff231d1bbc6651fbdb678cb6677b8b, h3-governance at cf707967d17aacc6fb570d57d9e845091528e130, physical receipt SHA-256 1c3190e900aa0c65e395842c9e4cc06479f7c5fe96f3adbfcbc16e32bdf44514 matched work/physical-h301-1796323215/physical.log, SPEC and PLAN digests matched D-08 and D-09. Writer for this session: Claude, instructed by the project owner in the H3 completion chat as sole designated implementation writer (owner confirmation requested, see G1 below).

- Preservation 2c605d3c: the five uncommitted H3-02 changes found in work/h3 (client/checkpoint.ts, scripts/seed.mjs, server/app.ts, server/recordings.ts, untracked db/007-conflicts.sql) committed byte for byte. Blob equality with the working files was verified before the branch moved.
- Initial candidate 23c20afcfb93a3e351d561eed31d93bfbc764e10 (migration preflight and backfill, conflict UI, durable resolution outbox, D-02 stale-draft review, H3-02 tests). Independent executor: no defect. Independent read-only reviewer: RETRYABLE_FAILURE. S1 resolutions ignored the closure fence. S2 a stale-revision refusal made a queued command unsendable. S3 resolver authority also required an item assignment. S5 test gaps. S6 refusals not persisted.
- Bounded repair 1 at 060ea87794ae90ac9349e17f95319e17f15da255 repaired S1, S2, S3, S6 and notes N1 to N3 and added tests. Executor rerun clean. Fresh reviewer: technical PASS with SF1 (cross-tenant selection not exercised) and SF2 (second migration preflight branch untested).
- Bounded repair 2 at 03aadbad88f1fec6af7e463fa951bb15a38be276 orders participant and membership refusals before any receipt and selects a real other-tenant observation. SF2 added to the qualification kit. Reviewer: technical PASS. Repair budget for H3-02 is now exhausted.

Developmental evidence in the Linux sandbox (PostgreSQL 16.15, system Chrome, esbuild stand-in for vite build): unit 5/5, focused H3-02 10/10, focused H3-01 1/1, full 43 passed and h2-b.spec.js:47 failing identically on untouched c2eb54b in that sandbox only, nine database invariants true, H3-01 and H3-02 external probes passed. This is not Edge or release proof.

Candidate-bound Windows qualification is pending: work/h302-qual/RUN-H3-QUALIFICATION.cmd runs qualify-h3.ps1 (clean clone at 03aadba, npm ci offline, real vite build, unit, artifact scan, migration compatibility including ambiguous and orphan stops, H3-01 and H3-02 external probes, production routes, focused Edge 1/1 and 10/10, full Edge 44/44 with zero skips, invariants) and run-physical-h3.ps1 (the H3-01 physical scenario rebound to 03aadba on AC power). H3-02 changes client code on the offline queue and recovery path, so the c2eb54b physical receipt does not transfer.

Owner items: G1 confirm the writer designation for these commits. Reviewer independence: both reviewers were fresh agents launched from the implementer's session, not separately launched sessions. S4 delegated_by provenance is unchecked and no delegation API exists; resolver rights come only from fixture seed or SQL. N-g no resolver surface for unassigned reviewers.

### Windows qualification run 1796329071 at 03aadbad88f1fec6af7e463fa951bb15a38be276

Preserved evidence: work/h302-qual/run-1796329071/proof, 45 files hashed in work/h302-dev/run-1796329071-evidence.sha256 (SHA-256 518f3ff0a9432e933c002f85093d7247920cefc95ec9fcf5346ecb505e7f4b61). Passed: identity and matching input manifests (3f7dc184...), offline dependencies, real Vite 6.4.6 build, unit 5/5, production artifact scan, migration compatibility (backfill, rerun, ambiguous and orphan stops with rollback, legacy event), H3-01 API probe, H3-02 expiry probe. Failed: local-qa at check-local.mjs:51. After an aborted queue transaction the store held one extra [key,['shared']] cache entry written by the pre-queue feed check added in repair 1; no command or checkpoint was written. Classified as a product behaviour change, not a harness fault; owner decision recorded. Not reached: production routes, focused and full Edge, invariants, physical. Harness fault: transcript.log was hashed before Stop-Transcript; corrected in the kit by stopping the transcript before hashing and writing the completion marker before the hash step.

### H3 candidate b70df82093c9d3bec7c487ca023ac8ec214baaa6 (owner-authorized N-g and Failure A fix)

Built on 03aadba. Adds GET /api/review and client/review.tsx for delegated Reviewers without an item assignment, and makes the pre-queue feed comparison read-only. Sandbox evidence (development only): unit 5/5, focused H3-02 12/12, full 45 passed with sandbox-only h2-b.spec.js:47, invariants 9/9, H3-01 and H3-02 API probes, production routes 401 including /api/review. The unchanged H3-01 check-local.mjs probe, run with only its browser channel switched to Chrome, reproduced Failure A at 03aadba line 51 and passed completely at b70df82. Kit as run in 1796329071 preserved in work/h302-dev/kit-as-run-1796329071. Updated kit expects focused 1/12 and full 46 with zero skips and stops the transcript before hashing. Pending: Windows qualification and physical run at b70df82, then the separately launched read-only review (work/h302-qual/INDEPENDENT-REVIEW-BRIEF.md).

### Run 1796329982 and physical 1796330173 at b70df82, and independent review

Run 1796329982 passed every automated gate (59 proof hashes; focused 1 and 12, full 46, zero skips; invariants; migrations; probes; production routes). Physical 1796330173 failed: /api/recovery-exchange returned 403 after /api/item 428 (log SHA-256 43200b7a736ca840c4ed25b6db72bad92a095e28473fdab81a486ff8e83091a8). The separately launched review (session_01GCQXQSL7uHh4SjuVVGgaM1, work/h302-qual/INDEPENDENT-REVIEW-b70df82.md) returned HUMAN_DECISION_REQUIRED: B1 physical failure; S1 continued draft not restored after reload; S2 compare-and-choose could discard unsaved input; S3 closed or expired resolution intent blocks its version; notes N1 to N8.

Physical diagnosis: authentication passed (a credential failure returns 401), so the 403 came from assignedRow, qualifiedProfile, verifyTarget or beginRecovery. Edge, Windows, model and power source matched the accepted envelope. The physical profile work/h3/.local/h2d-physical-edge was reused from the H3-01 physical run and still held its IndexedDB and service worker, which would also break the scenario's single queued command assertion. verifyTarget spawns a cold child that imports Playwright, runs git, PowerShell with Add-Type and three CIM queries and two powercfg calls under a 4.5 second limit, immediately after a full Edge run; the first H3-01 physical attempt also failed at startup. The log cannot distinguish a timeout from a digest change, so the remediation adds failure-reason diagnostics with the timing correction.

### Remediation candidate 303ad2ec841adc770f47143707d1737e5be513b4

Owner-authorized remediation on b70df82. S1: a continued stale draft becomes the head of the current revision slot and is restored after reload. S2: compare-and-choose shows unsaved input and only offers to continue it while unsaved. S3: a closed or expired resolution intent may be replaced by a fresher grant; the refused attempt is kept as history; same-session refusals are not replaced. N2 and editor: unavailable conflicts and lapsed delegations show a clear state without locking the session or implying a send. N4: an online changed-since-viewed refusal reloads the row. Physical: tests/physical-fixture.mjs loads Playwright only for enrollment, bounds the per-request inventory at 30 s and logs verify-target and recovery-exchange refusal reasons; digest and credential checks unchanged. Kit: run-physical-h3.ps1 moves the previous profile aside and runs work/h302-qual/physical-h3.mjs (waits only differ from physical-h301.mjs); qualify-h3.ps1 writes its completion marker after the after-run identity and manifest checks and expects focused 1 and 15 and full 49. Kit as run for b70df82 preserved in work/h302-dev/kit-as-run-b70df82.

Sandbox evidence (development only): unit 5/5; focused H3-02 15/15; focused H3-01 1/1; full 48 passed with sandbox-only h2-b.spec.js:47; invariants 9/9; check-conflicts, check-recordings, check-local (channel switched to Chrome only) and production routes passed. Pending: Windows qualification and physical run at 303ad2e, then a separately launched read-only review.

### Historical qualification of 303ad2ec841adc770f47143707d1737e5be513b4 (accepted as historical evidence)

Owner-reported and preserved: work/h302-qual/run-1796354578/proof (H3-01 Edge 1/1, H3-02 Edge 15/15, full Edge 49/49, unit 5/5, invariants 9/9, migration, API, local persistence and production checks passed) and work/h302-qual/physical-1796354892/physical.log (SHA-256 67ddee38a3ce72685bca2f0a7c3acae8eb26e681e66a681fa00a17f6726d9a5e, AC-powered recovery complete). The owner accepted these as valid historical evidence for 303ad2e only; they do not qualify any later candidate. The independent reviews INDEPENDENT-REVIEW-303ad2e.md and INDEPENDENT-REVIEW-FINAL.md found the draft-lifecycle defect (B1, S1 and scenarios A to C) at 303ad2e. The final review also reported 2b98e25 absent, because it had not yet been transferred while the desktop connection was down.

On December 4, 2026 the remediation 2b98e25198db2ad3a6041a8826f2a7a7c2364623 was transferred by Git bundle and h3-record-count was moved from 303ad2e (compare-and-swap). work/h3 is clean at 2b98e25. The kit as run for 303ad2e is preserved in work/h302-dev/kit-as-run-303ad2e.

### Targeted draft-lifecycle remediation 2b98e25198db2ad3a6041a8826f2a7a7c2364623

Under the owner's additional remediation authorization (H3 owner authorization for final remediation; owner instruction of December 4, 2026 for the draft lifecycle). Windows runs 1796332115 and 1796332397 and physical runs 1796332304 and 1796332588 passed at 303ad2e (bound logs, matching hashes). The review of 303ad2e (INDEPENDENT-REVIEW-303ad2e.md) found B1: a draft confirmed as saved disappeared from the editor and the draft picker after continue, record, edit, save and reload; and S1: an earlier draft became unreachable after saving new input instead of continuing.

Root cause: recovery located the active head by slot name (the current revision slot, then the base slot), while a head in a revision-named slot can advance to a newer revision through a confirmed recording, a reviewed continuation and later saves, which left it unreachable. The draft picker listed only sibling array slots, and drafts from earlier revisions were offered only while no current draft existed. The recovery-by-name path is inherited from accepted H3-01.

Fix: recovery finds a current head by content across the base and revision-named slots, which also recovers drafts already stored in this state. Find drafts lists every current draft except the open one, whatever its slot. Earlier drafts stay available on request beside a current draft. Continuation never replaces a current draft: it becomes a sibling whenever one exists, keeping at most one current head in the named slots. A closed tab's claim no longer blocks continuation. A local save is reported as saved only when the saved head is confirmed reopenable. Superseded resolution attempts show as settled history. An active-pointer design was tried and rejected because it changed the accepted H1-B storage shape; the H1-B assertion is unchanged.

Sandbox evidence (development only): focused H3-02 20/20 including four lifecycle cases (the reviewer's exact sequence through discover, reopen and exact value; new input instead of continuing; graceful close and browser termination with restart; a pending command across a revision change with no automatic delivery); full 53 passed with sandbox-only h2-b.spec.js:47; invariants 9/9; check-conflicts, check-recordings, check-local (channel only switched to Chrome), production routes, unit 5/5. Pending: Windows qualification (expects 1, 20 and 54) and physical run at 2b98e25, then a freshly launched read-only review.

### Qualification of 2b98e25 and two-tab remediation 4e457e7e215a412701dae8b2e71b6dc7a00e1e72

Owner-run qualification at 2b98e25198db2ad3a6041a8826f2a7a7c2364623 completed: work/h302-qual/run-1796356419/proof (AUTOMATED QUALIFICATION COMPLETE, full Edge 54/54) and physical-1796356709 (SHA-256 f29c80b79cfc39c3ffd5842d178ff0cd0df03808744370da533a83cba703e9a2, previous profile preserved as .local/h2d-physical-edge.before-physical-1796356709). These results are preserved for 2b98e25 only.

The freshly launched review (INDEPENDENT-REVIEW-2b98e25.md) returned RETRYABLE_FAILURE: BLOCKING, a continuation validated at revision R could reach its local write after another tab advanced the current-revision slot to R+1, saved a newer draft and closed, and overwrite it; SHOULD-FIX, Find drafts listed the open sibling. Under the owner's remediation authorization, 4e457e7 makes a continuation write nothing when any stored draft for the item is newer than its revision, never write into an occupied slot of any revision (sibling instead), and excludes the open sibling from Find drafts. A deterministic two-tab test holds the continuation between server validation and the local write; on 2b98e25 it reproduces both the picker listing and the overwrite ("Draft moved to revision 2"), and it passes on 4e457e7.

Sandbox evidence (development only): focused H3-02 21/21, H3-01 1/1, full 54 passed with sandbox-only h2-b.spec.js:47, invariants 9/9, check-conflicts, check-recordings, check-local (channel only), production routes, unit 5/5. Kit as run for 2b98e25 preserved in work/h302-dev/kit-as-run-2b98e25; updated kit expects 1, 21 and 55. h3-record-count moved from 2b98e25 to 4e457e7 (compare-and-swap); work/h3 clean.

### Qualification of 4e457e7 and physical harness correction

work/h302-qual/run-1796357468/proof at 4e457e7e215a412701dae8b2e71b6dc7a00e1e72: AUTOMATED QUALIFICATION COMPLETE (focused H3-01 1/1, focused H3-02 21/21, full Edge 55/55, zero skipped, unexpected or flaky; invariants; migrations; probes; production routes). Physical physical-1796357814 failed with exit 13 after the offline-queued stage (previous profile preserved as .local/h2d-physical-edge.before-physical-1796357814). Diagnosis: a harness defect inherited from physical-h301.mjs masked the real error. On Windows a killed fixture reports exitCode null with a signalCode, so the cleanup stopFixture waited for an exit event that had already fired; the top-level await never settled (Node exit 13) and the failing step's error was never printed. The masked failure lies between offline-queued and offline-locked (forced Edge crash and locked offline reopen); 4e457e7 does not change that path, which passed at 303ad2e and 2b98e25, and its cause is not yet established. Correction in the kit copy physical-h3.mjs only: Windows-correct exit detection, and the failing stage, error and page text are logged before cleanup. Every assertion is unchanged. Kit as run preserved in work/h302-dev/kit-as-run-4e457e7. RUN-H3-PHYSICAL.cmd reruns only the physical gate for 4e457e7.

### Physical rerun of 4e457e7, its review, and remediation 647ee3a1db3c395e03e0ddded9a8fbb75c0e280f

physical-1796358247 at 4e457e7 passed every stage (offline-queued, offline-locked, authorized-recovery, delivered-once); physical.log SHA-256 722c365950077bbf8be2b0020259a6603b745adb1047ad220be91c55d18bada6 matches physical.sha256 (previous profile preserved as .local/h2d-physical-edge.before-physical-1796358247). This and run-1796357468 are preserved for 4e457e7 only.

The freshly launched review (INDEPENDENT-REVIEW-4e457e7.md) returned RETRYABLE_FAILURE. Its physical BLOCKING item referred to the earlier failed physical-1796357814, since superseded by the passing rerun. Genuine findings: BLOCKING, the continuation guard scanned only base, revision-named and destination slots, so a newer draft in a sibling slot was missed and a stale continuation still wrote a sibling and claim (nothing overwritten); SHOULD-FIX, the race test did not prove it reached its wait point or compare full stores; SHOULD-FIX, Refresh kept an inspected conflict no longer listed. 647ee3a scans every stored draft of the item and writes nothing when any is newer, adds a wait-point signal and full heads and claims comparison to both two-tab tests plus a sibling-slot case, and clears unlisted conflicts on Refresh. Both new cases reproduce on 4e457e7 and pass on 647ee3a.

Sandbox evidence (development only): focused H3-02 23/23, H3-01 1/1, full 56 passed with sandbox-only h2-b.spec.js:47, invariants 9/9, probes, production routes, unit 5/5. Kit as run preserved in work/h302-dev/kit-as-run-4e457e7-physical-rerun; updated kit expects 1, 23 and 57. h3-record-count moved from 4e457e7 to 647ee3a (compare-and-swap); work/h3 clean. Pending: full Windows and physical qualification at 647ee3a and a freshly launched review.

### Qualification of 647ee3a, its review, and defect-class remediation c787f7e0eddaca1580542def3971c75cedddf92b

work/h302-qual/run-1796358861 (focused 1, 23; full Edge 57/57; zero skips; AUTOMATED QUALIFICATION COMPLETE) and physical-1796359115 (every stage through delivered-once; physical.log SHA-256 5808119d35cc12092f38a7d4ad9298668f9110f2da9eeb988a87049d7dd7890f matches physical.sha256; previous profile preserved as .local/h2d-physical-edge.before-physical-1796359115) qualified 647ee3a and are preserved for it only. The fresh review (INDEPENDENT-REVIEW-647ee3a.md) returned RETRYABLE_FAILURE: BLOCKING, queue completion could acknowledge input typed while it was pending, so it could later be discarded; SHOULD-FIX, nested archive keys outside the continuation scan, an empty claimed revision slot hiding the current base draft, unsaved first input lacking the D-02 comparison, and a missing receipt downgrading expired-unconfirmed.

Owner question "why does this keep happening": the last four reviews each found a further member of five recurring defect classes in client draft and outbox state (A stale asynchronous completions, B key-range scans missing key shapes, C recovery chosen by slot name, D staleness judged incompletely, E weaker outcomes overwriting known ones), because each remediation fixed the reported scenario rather than closing its class. 6c36475 closes each class at its root (monotonic input epoch for every acknowledging or replacing completion; one canonical item key range; base before an empty claimed revision slot; input revision for staleness; no downgrade by a missing receipt), with one regression per class reproduced on 647ee3a. An implementer-commissioned adversarial audit by a separate agent (work/h302-dev/pre-review-audit-6c36475.md) then found six further members, all reproduced in a browser; the root cause of its two blocking findings was overlapping draft operations in one tab. c787f7e serializes draft operations per tab (save, sync, queue or send, open, take over, continue), adopts queue and recording completions only into the unchanged view, advances a recorded draft only if its values equal the command, acknowledges sync only for its own epoch and view, gives shown drafts their saved revision for staleness, does not treat the user's own confirmed recording as a change, blocks only on a newer shared row, and never persists a 403 on resend as denied. Five audit regressions reproduce on 6c36475 and pass on c787f7e.

Sandbox evidence (development only): focused H3-02 33/33, H3-01 1/1, full 66 passed with sandbox-only h2-b.spec.js:47, invariants 9/9, check-conflicts, check-recordings, check-local (channel only), production routes, unit 5/5. Kit as run for 647ee3a preserved in work/h302-dev/kit-as-run-647ee3a; updated kit expects 1, 33 and 67. h3-record-count moved from 647ee3a through 6c36475 to c787f7e (compare-and-swap from 647ee3a); work/h3 clean.

### Automated qualification run-1796360803 at c787f7e0eddaca1580542def3971c75cedddf92b

Every gate passed: identity and manifests, offline dependencies, real Vite build, unit, artifact scan, migrations, H3-01 and H3-02 probes, local persistence, production routes, focused Edge 1/1 and 33/33, full Edge 67/67 with zero skipped, unexpected or flaky, invariants, and after-run identity, manifest and primary checks; the completion marker was written. The run then reported fixture-stop exit 1: pg_ctl waited its 15 s limit while the disposable PostgreSQL shutdown checkpoint took 16.2 s (10429 buffers); postgres.log records a clean shutdown at 10:43:10 and no postmaster.pid remains. Harness only: the stop limit is raised to 120 s. The physical gate did not start because the launcher stopped; RUN-H3-PHYSICAL.cmd runs it for c787f7e.

## H3 owner exception and H4 start (December 4, 2026)

H3 accepted by owner exception, LATER CHECK REQUIRED. Not a passed qualification. H4 plan approved; invariants I1-I8 and slices 0-7 as presented. Base 7ef3609.

### H4 slice 0 (3f0d205de582c8772ec09dc1bbe2038b45d8cb10)

Added client/draft-state.ts and client/outcome-state.ts and fixed the two logged H3 SHOULD-FIX defects. One H3-02 class E assertion expected the defective text (known expiry announced as unknown) and now asserts the known expiry. Developmental checks only: client and server typecheck exit 0; node unit tests for preview, lease, draft-state and outcome-state 11 of 11. The two new browser tests and the existing browser suite were NOT RUN (no express, pg or Playwright runtime available to Claude). The physical-fixture unit test was not run. Expected counts change: focused H3-02 gains 2 tests and unit gains 8.

### H4 slice 0 gates at 3f0d205de582c8772ec09dc1bbe2038b45d8cb10 (December 4, 2026)

Developmental run by Claude on the owner's Windows machine, clean worktree at the full SHA. Not a qualification run (the kit, artifact scan, probes, migrations and physical gate were not run). Node 22.16.0, Playwright 1.65.2, Edge 158.0.4370.45 (H1_BROWSER_CHANNEL=msedge, CI=1, one worker, retries 0), PostgreSQL 17.5 disposable cluster created by initdb on 127.0.0.1:55461 with database spectov_h4_s0_full, seeded by npm run db:seed, stopped cleanly afterwards.

- npm run build: exit 0 (typecheck, server compile, Vite build).
- npm run test:unit: 13 of 13 passed, exit 0, including the physical-fixture unit test.
- Full Edge browser suite: 73 of 73 passed, 0 skipped, unexpected or flaky, exit 0 (71 existing plus the 2 new H4 I2/I3 tests).

No slice 0 regression found. Not run: separate focused H3-01 and H3-02 runs on their own databases, the qualification kit, physical gate and independent review. SPEC.md and PLAN.md hashes unchanged (4bb67873, 268ee124).

### H4 slice 1 (05189c4)

Paths and tests. I3: record and resolve receipts now use server/commands.ts classify (order and 30/60-day bounds unchanged; existing H3 browser tests), count command grant binding, replay, mismatch and expiry (commands.test.mjs), one receipt and one audit row per ID (h4-schema.test.mjs). I4: legal transitions on the exact revision, stale approval and both race orders by revision, blockers for empty, missing, unexplained and conflict, nonblank Return reason (lifecycle.test.mjs); database refuses illegal transitions, revision jumps and any change to an approved count, its rows, observations or conflicts (h4-schema.test.mjs). I5: Submitted and Approved accept no recording and an H3-closed count cannot be submitted (lifecycle.test.mjs); Return keeps the closure fence stamp so older grants stay refused (h4-schema.test.mjs). I6: role matrix, decision 4 recorder exclusion, stale session and recovery principal refused (authorization.test.mjs); commit-time use arrives with the endpoints in slices 2 and 5. I7: baseline and pack size frozen against catalog and direct updates (h4-schema.test.mjs).

Developmental evidence on Windows (PostgreSQL 17.5 disposable cluster on 127.0.0.1:55461, Edge 158, Playwright 1.65.2, one worker, retries 0): build exit 0; unit 23 of 23; new npm run test:db 6 of 6; 008 applied twice over 7ef3609-seeded data with a recording, an open conflict and an H3-closed count, with rows, cursors, fences and event count unchanged; full Edge suite 73 of 73, 0 skipped, unexpected or flaky.

Logged, not blocking: H3 endpoints keep their own access checks and authorize() governs H4 paths only; the recording path does not call acceptsRecording because the constraint makes Submitted and Approved closed, so the unchanged fence is equivalent. Not run: kit probes, focused runs, physical gate, independent review. Kit counts to update in slice 7: unit 23, new test:db gate 6.

### H4 slice 2 (e9e2aef)

Paths and tests (tests/h4-01.spec.js unless noted). Create and Assign through the UI with frozen baseline shown and kept after a catalog change, direct baseline update refused, assigned counter sees the count in My Counts, unassigned counter sees nothing and is refused detail and grant (AC-01, AC-09). Lost Create reply: command committed, reply dropped, unknown announced, new setup commands blocked, reload keeps the unconfirmed command, Check outcome recovers one effect, identical retry replays, changed payload refused (AC-08). API: grant only for a Coordinator, borrowed grant refused, foreign-tenant catalog refused, Coordinator revoked after grant refused at commit with no effect, concurrent identical commands give one effect, foreign-tenant Coordinator cannot assign, lines outside the count refused, a command first presented after 30 days returns expired with no effect, assignment after Submit settles a replayable closed receipt, receipts are private to their actor and an absent receipt is unknown. Two tabs share the unconfirmed-command record under one per-scope lock; late replies are applied only within the live lease. Offline Create behaves as a lost reply.

Defect found and fixed: a full run failed H3-02 audit F1/F6 once (itemVersion 72 for 73). recording.tsx announced a confirmed recording before onConfirmed advanced the local draft, and the test reads IndexedDB on the announcement. Same order in the resolution path. Both now announce only after the local state is written. Not reproduced deterministically on the old order; cause established by reading the code. review.tsx writes before announcing and is unaffected.

Developmental evidence on Windows (fresh disposable databases, Edge, one worker, retries 0): build 0; unit 23 of 23; test:db 6 of 6 (role test now asserts exactly the seeded fixture Coordinators); focused h4-01 3 of 3; F1/F6 repeated 10 of 10; focused H3-02 39 of 39; full Edge 76 of 76, 0 skipped, unexpected or flaky. First full run before the fix: 75 passed, 1 failed (F1/F6), preserved in the scratch log only.

Logged, not blocking: there is no user directory, so a Coordinator assigns by user ID and the server checks only its format; unassignment is out of scope (no data deletion). Not run: kit probes, physical gate, independent review. Kit counts for slice 7: full browser 76, new focused h4-01 3.

### H4 slice 3 (b43ff66)

Paths and tests. Count sheet through the UI (tests/h4-01.spec.js): readiness lists uncounted lines; AC-02 preview 27 from two cartons of 12 and three loose, recorded without a reason, shows variance −3 and 'variance needs a reason'; the Discrepancies view shows only differing lines; recording again with a reason explains the variance on the official observation (decision 5); the last line matching makes the count ready; sort by largest variance; the database holds the reason only on the official observation. API: an unassigned user's selected item gives 404 and no grant; an empty selection is 400; a counter sees only its own lines while readiness covers every line; a reason over 512 characters is refused with no effect. Unit: recordingConfirmed advances the input only when the visible reason equals the sent reason, blank meaning none (draft-state.test.mjs). A recovery exchange returning a different item than the selected one stays closed (code path; recovery targeting the selected item is slice 6).

Developmental evidence on Windows (fresh disposable databases, Edge, one worker, retries 0): build 0; unit 24 of 24; test:db 6 of 6; focused h4-01 5 of 5; full Edge 78 of 78, 0 skipped, unexpected or flaky.

Logged, not blocking: the variance reason lives in the Record step and is durable once queued, but not before; the on-screen hint says it is not saved in drafts. Slice 4 adds it to the v4 checkpoint and must then include it in the sent-draft comparison in main.tsx. Not run: kit probes, physical gate, independent review. Kit counts for slice 7: unit 24, full browser 78, focused h4-01 5.

### H4 slice 4 (bbdd7f7)

Paths and tests. I8 navigation: client/navigation.ts owns the count sheet context (filter, sort, anchor) per scope and count. Restoring only reads, with no server write. Malformed context falls back to defaults, and a context with a newer schema version is read as nothing and never overwritten (navigation.test.mjs; AC-04/I8 browser test, which also checks official data is unchanged). AC-04 browser test: Back, reload, closing and reopening, and a narrow layout restore filter, sort and anchor, with focus returned to the anchored line. A partial reason survives reload in the draft. An anchor outside the current view is announced as not shown. I1/I2 reason in drafts: server/checkpoint-schema.ts owns versions 1, 3 and 4 and is shared by the client and server validators. A nonblank reason needs version 4. Drafts without a reason keep their H3 version, and unknown versions still raise IncompatibleCheckpointError (checkpoint-schema.test.mjs). The recorded-draft advance in checkpoint.ts and the sent-draft match in main.tsx now also compare the reason, normalised as sentReason (trimmed, blank meaning none). This closes the slice 3 note. The server recording path is unchanged.

Developmental evidence on Windows (PostgreSQL 17.5 disposable cluster on 127.0.0.1:55461, fresh databases per run, Edge 158, Playwright 1.65.2, one worker, retries 0): build 0; unit 28 of 28; test:db 6 of 6; focused h4-01 7 of 7; full Edge 80 of 80, 0 skipped, unexpected or flaky. SPEC.md and PLAN.md hashes unchanged (4bb67873, 268ee124).

Logged, not blocking: the caret and focus inside the reason field are not restored (focus restore covers the operands only). A reason of only whitespace, or one containing NUL, is not stored in drafts (it would not be sent as a reason). Not run: kit probes, physical gate, independent review. Kit counts for slice 7: unit 28, full browser 80, focused h4-01 7.

### H4 slice 5 (24f6cf0)

Paths and tests (tests/h4-02.spec.js unless noted). I3: Submit, Return and Approve run through runCommand with receipts. A lost Submit reply is recovered by Check outcome after reload. A lost Approve reply is recovered by Retry with the same command. An identical resend replays, and a changed revision under the same ID is refused as a payload mismatch. Refusals (blocked with blockers, reason-required, stale-revision, illegal-transition) settle replayable receipts. A command first presented after 30 days returns expired with no effect, and its ID reads as unknown. A receipt is private to its actor. I4: transitions are decided by lifecycle.decideTransition on the exact revision (lifecycle.test.mjs). Approve and Return raced on one revision always give one winner and one stale-revision (10 of 10 repeats). An approved count refuses Return and direct row changes. I5: a recording command prepared before Submit is refused as closed after Submit, after Return and after Approve; the grant endpoint refuses on a submitted count; the count sheet hides Count links unless counting is possible. I6 and decision 4: a Reviewer who recorded in the count, a counter, a Coordinator and an undelegated Reviewer cannot approve (an undelegated Reviewer gets no grant), and a delegation withdrawn after the grant is refused at commit with no effect. Decision 3: after Return, the counter's earlier session is refused, the sheet says a fresh sign-in is needed, and a fixture fresh sign-in (h4signin, model mode only) records with a reason and resubmits. The audit holds exactly one count_transition row per executed command.

Developmental evidence on Windows (fresh disposable databases, Edge 158, one worker, retries 0): build 0; unit 28 of 28; test:db 6 of 6; focused h4-01 plus h4-02 10 of 10 (first run 9 of 10: the decision 4 check called a grant helper for an undelegated Reviewer that is correctly refused a grant; the test now asserts that 403; no product change); race test repeated 10 of 10; full Edge 83 of 83, 0 skipped, unexpected or flaky. SPEC.md and PLAN.md hashes unchanged.

Logged, not blocking: decision 4 as written lets a user who is both counter and delegated Reviewer, and who recorded nothing, submit and then approve the same count. "Fresh sign-in" is implemented as a session that began after the count's latest closure. The final report and four-state paused-draft behaviour come in slice 6. Not run: kit probes, physical gate, independent review. Kit counts for slice 7: full browser 83, new focused h4-02 3.

### H4 slice 6 (528e2b9)

Paths and tests (tests/h4-02.spec.js). Four-state recovery (AC-03, O6): one paused variance-reason draft (9 units, partial reason) is reopened in each state. Open: the private step resumes with operands and reason, and Record Count is allowed. Submitted: the draft opens read-only, outside the submission, showing count revision 2 and the row revision. Focus starts at the draft heading with an explained fallback, and no commands are offered on the line. Returned: the return reason and count revision 3 are shown. The earlier session's Record Count is disabled with the sign-in notice, and after a fixture fresh sign-in the same draft values are editable and Record Count is enabled. Approved: the draft stays separate and read-only, and the immutable final report opens with the line, recorder and four-row audit. Throughout, the item has exactly one record event and official quantity 10, so the draft never entered a submission (I5). Restoring only reads IndexedDB (I8). Authorization (I6): the report is 409 not-approved before approval and 403 for an unassigned counter. The paused state is 404 for an unassigned counter, 400 for an empty selection and 403 for a recovery principal. Reading the report changes no data. Decision 6: an in-process physical-style recovery exchange with a selected item returns that item. The recovered session reaches only it (another assigned item 404, count detail 403). A selection assigned to someone else is refused (403), and an empty selection is 400.

Developmental evidence on Windows (fresh disposable databases, Edge 158, one worker, retries 0): build 0; unit 28 of 28; test:db 6 of 6; focused h4-01 plus h4-02 13 of 13 (first h4-02 run 5 of 6: a test locator matched both the draft section and its values list; the list now has its own label, no behaviour change); full Edge 83 plus 3 new = 86 of 86, 0 skipped, unexpected or flaky. SPEC.md and PLAN.md hashes unchanged.

Logged, not blocking: a counter whose assignment was withdrawn sees "Item unavailable" rather than the paused view, so the draft stays on the device unseen (current access checks first). Focus inside the reason field is still not restored. The decision 6 exchange is exercised in-process with the physical-style fixture, not on the physical device. Not run: kit probes, physical gate, independent review. Kit counts for slice 7: full browser 86, focused h4-02 6.

### H4 slice 7 (35dec4c): adversarial self-audit, H4 qualification kit, preflight

Self-audit found three defects, fixed by class, none BLOCKING. (1) I2: the count sheet, Assign, Setup and Report screens applied any reply, so a late reply for a replaced screen overwrote the newer one. They now apply only their newest load. Each count's screen is one instance per count, which also stops a restored filter, sort and anchor from being saved under the next count's key (I8). A new h4-02 test fails on the previous client code (the late reply replaced the newer sheet) and passes now. (2) I6: a recovery session, and the exchange that starts it, received count-level state (status, return reason) on its one item. It now receives none (decision 6 test extended). (3) The H4-01 closed-assignment case set a count to Submitted with a direct database update, bypassing the audit. It now assigns, records and submits through the real commands; the case's claim is unchanged and its effect counts reflect the real commands. Also checked, no change needed: conflict resolution, recording and transitions all take the count lock first; every H4 route refuses a recovery principal for count-level actions; production routes refuse forged fixture headers.

Developmental evidence on Windows (fresh disposable databases on 127.0.0.1:55461, Edge 158, one worker, retries 0): build 0; unit 28 of 28; test:db 6 of 6; focused h4-01 7 of 7 and h4-01 plus h4-02 14 of 14; full Edge 87 of 87, 0 skipped, unexpected or flaky. After the full suite, the H3 invariants were 9 of 9 true and the new H4 invariants 14 of 14 true. The production route probe for H3 and H4 routes passed, with the fixture sign-in route 404. The built client has no fixture markers. SPEC.md and PLAN.md hashes unchanged.

H4 kit in work/h4-qual (derived from h302-qual; the H3 kit is unchanged): RUN-H4-QUALIFICATION.cmd (target 35dec4c6c8b37db1f79e60a5ef7c34f21d233cb9), preflight-h4.ps1 (read only), qualify-h4.ps1, invariants-h4.sql (the H3 nine plus five H4), check-production-h4.mjs. Counts: unit 28, test:db 6, focused H3-01 1, H3-02 39, H4-01 7, H4-02 7, full 87. Added gates: migration 008 applied twice over data seeded at the H4 base with a snapshot comparison, test:db, focused H4-01 and H4-02, H4 invariants, H4 production routes and fixture markers. The physical step reuses h302-qual/run-physical-h3.ps1 with the H4 target.

Preflight at 35dec4c: FAILED, 3 checks. (a) Port 55455 is held by a PostgreSQL server started at 12:46 from h302-qual/run-1796368494/pg, the H3 kit's leftover fixture and the same blocker that stopped the H3 run. Not stopped: it is not this writer's process. (b) and (c) The H4 base 7ef3609 is not in E:/SpectoV, see the next entry. Ports 55457, 4173, 4174 and 4193 were free, AC power online, tools present. The kit has NOT been run. No qualification and no independent review have been done.

### Repository history rewritten (observed in slice 7)

Between about 14:35 and 15:01 IST on December 4, the history in E:/SpectoV was rewritten. Author identity changed from an earlier commit onward, so every later commit got a new SHA; the h4 and h3-governance reflogs start after the rewrite. Not done by this writer. Verified by tree equality with the H3 bundles (scratch repository only, E:/SpectoV untouched): H2 1c5aad5 = afa3fde (tree ed1fe61), H3-01 c2eb54b = 8370658 (tree 049764e), H3/H4 base 7ef3609 = 3adb086 (tree 2742485). The old objects are no longer in E:/SpectoV (d87deef is also missing). Product slice SHAs recorded above as written at commit time map by subject and position to: slice 0 3f0d205 = 5ff42dd, slice 1 05189c4 = 0683225, slice 2 e9e2aef = 982161c, slice 3 b43ff66 = ad2bc8c, slice 4 bbdd7f7 = 2bf52a5. Their trees cannot be compared because the old objects are gone. Slices 5 to 7 (24f6cf0, 528e2b9, 35dec4c) were committed after the rewrite and are unchanged. Governance commit messages were remapped to the new SHAs, but file contents still cite the old ones; they are left as written. Consequence: the H3 and H4 kits check ancestry against the old SHAs and fail. Re-anchoring needs an owner decision.

### Kits re-anchored after the history rewrite; H4 preflight passed

Owner approved re-anchoring on December 4, 2026 ("Yes, re-anchor"). Both kits now use the rewritten anchors and also require each anchor to have the exact tree of the originally accepted commit: H2 afa3fde (tree ed1fe61, was 1c5aad5), H3-01 8370658 (tree 049764e, was c2eb54b), H3/H4 base 3adb086 (tree 2742485, was 7ef3609). H4 kit: qualify-h4.ps1 and preflight-h4.ps1. H3 kit: qualify-h3.ps1 now checks that the candidate is present instead of importing the bundle (whose prerequisite d87deef no longer exists) and no longer fast-forwards work/h3; RUN-H3-*.cmd target 3adb086. The pre-rewrite H3 kit files are kept unchanged as *.pre-rewrite.*. The H3 physical step still requires work/h3 to be at its target, which no longer holds because work/h3 is on h4; the H4 kit covers the successor.

The owner stopped the leftover H3 fixture PostgreSQL (PID 8844, data directory h302-qual/run-1796368494/pg) gracefully; its data is kept. Verified: no listener on 55455 and PID 8844 gone. A preflight defect was found and fixed: on success the script inherited pg_isready's exit code 2, so the launcher would have reported failure. It now exits 0 explicitly. H4 preflight at 35dec4c, run as the launcher runs it: PASSED, 27 of 27 checks (candidate present and clean in work/h3, three anchors with accepted trees and ancestry, SPEC and PLAN bytes, ports 55455, 55457, 4173, 4174 and 4193 free, AC power online, Edge, offline npm cache, short drive letter, tools), exit 0. Not run: the H4 kit itself, the physical gate, independent review.

### H4 kit run 1796379279 stopped at clone: launcher defect, fixed

The owner ran RUN-H4-QUALIFICATION.cmd. Preflight passed; candidate-present, h3-clean and primary-before exited 0. The clone gate then stopped with NativeCommandError under Windows PowerShell 5.1.26100 (transcript). Cause: this writer generated the launcher through Git Bash, which rewrote ">nul" to ">/dev/null", so "where pwsh" always failed and the launcher fell back to Windows PowerShell 5.1. Version 5.1 turns git's stderr progress line into a terminating error. Earlier H3 kit runs used PowerShell 7.6.10. No gate tested anything and nothing outside the run folder changed. While diagnosing, this writer also ran the unmodified kit once under 5.1 by mistake (run-1796379335): it stopped at the same point after the same three read-only gates. Both run folders are kept.

Fix: the launcher was rewritten without the shell. It finds PowerShell 7 on PATH or at %ProgramFiles%\PowerShell\7\pwsh.exe, and otherwise stops before running anything; it no longer falls back to 5.1. qualify-h4.ps1 now starts with #Requires -Version 7.0. Verified: the lookup resolves to pwsh with the normal PATH and to the install path with pwsh removed from PATH. Windows PowerShell 5.1 refuses the script before any step and creates no run folder. The H3 launchers are not affected. Not run: the H4 kit, the physical gate, independent review.

### H4 qualification at 35dec4c: automated and physical complete; independent review pending

Automated run (owner-launched, PowerShell 7), work/h4-qual/run-1796379438: "H4 AUTOMATED QUALIFICATION COMPLETE for 35dec4c6c8b37db1f79e60a5ef7c34f21d233cb9". Every gate exited 0: unit, production artifact, the 007 compatibility branches, migration 008 twice over base-seeded data with unchanged snapshot, test:db, H3-01 and H3-02 external probes, production routes. Playwright reports, each with 0 skipped, unexpected or flaky: focused H3-01 1, H3-02 39, H4-01 7, H4-02 7, full 87. H3 invariants on the focused H3-02 database and H3 plus H4 invariants on the full database all true. Identity and manifest checks passed before and after.

Physical step, first attempt work/h302-qual/physical-1796379862: failed at the target fingerprint check before the browser started. The only changed input was display brightness, 70% at H2-02 acceptance and 100% now, on both AC and DC. The check was not changed. The owner set brightness back to 70% (AC and DC); this writer confirmed every other inventory input matched.

Physical step, rerun by this writer at the owner's request, work/h302-qual/physical-1796380368: "PHYSICAL QUALIFICATION COMPLETE for 35dec4c...". The log is bound to the candidate and target 12531dc1. It shows the offline lock, a 428 then 200 recovery exchange, authorized recovery, and one delivery of the queued recording (quantity 27). The log is hashed in physical.sha256. This run did not show the H3 open item 2 lock after a successful exchange; one pass does not establish that its cause is gone.

Not done: the fresh read-only independent review of 35dec4c. H4 is not accepted until that review and owner acceptance. Open H3 items remain logged, not resolved.

### Independent review of 35dec4c: PASS

A fresh, separately launched, read-only reviewer (a subagent of this writer's session with no earlier review context, using read-only git commands only, with no tests or processes run) reviewed 35dec4c against work/h4-qual/INDEPENDENT-REVIEW-BRIEF-H4.md. The report is work/h4-qual/INDEPENDENT-REVIEW-35dec4c.md (SHA-256 b78d070f4c3a234addefadfe299b5697e8e84eb3bbbcc937550a2ec3ced6dcad), the reviewer's only write. Disposition: PASS for H4-01 and H4-02, with no BLOCKING finding under decision 9.

The reviewer verified the following:
- The tree of each old anchor (1c5aad5, c2eb54b, 7ef3609) equals the tree of its rewritten anchor. The old commits were decoded from the work/h302-dev bundles in memory, without unbundling.
- The candidate descends from all three rewritten anchors.
- SPEC and PLAN hashes are unchanged at the base, at the candidate and in the worktree.
- Every gate in run-1796379438 has the expected exit code.
- The Playwright reports show 1, 39, 7, 7 and 87 tests, with 0 skipped, unexpected or flaky.
- The invariants are 9/9 and 14/14 true.
- All 74 proof files match the run's hashes.sha256. This writer re-checked that independently: 74/74 OK once CRLF is stripped.
- The physical log is bound to 35dec4c and matches physical.sha256.
- The physical fixture is unchanged from the base.

SHOULD-FIX, logged and not fixed:
- (S1) db/008-lifecycle.sql enforces approved-count immutability only in part. The shared_row trigger lacks INSERT, nothing guards stocktake_item or conflict_observation, and count_transition audit rows can be updated or deleted. No application route can do any of this. This writer confirmed it by reading the migration. The plan says I4 is "also enforced in the database", so a strict reading could make this BLOCKING; that reading is the owner's decision.
- (S2) Decision 4 as written lets one user who is both counter and delegated Reviewer, and who recorded nothing, submit and approve alone (server/authorization.ts:79-81).
- (S3) Focus and caret in the variance reason field are not restored (AC-04 partial).
- (S4) Open conflicts blocking Submit, and a conflict winner without a reason, are tested only at the unit level, with no API or browser test.

The reviewer also logged 13 NOTEs. Among them:
- The slice 7 late-reply test fails on 528e2b9 only through its saved-view check.
- 403, 404, count-exists and 422 refusals leave no receipt.
- The kit comment claims an open conflict that its migration data does not create.
- The kit asserts no unit or test:db counts and does not hash its own scripts.
- The re-anchoring approval is recorded in build-log.md, not decisions.md.
- There are minor accessibility points.

H3 remains accepted by owner exception, LATER CHECK REQUIRED. The physical recovery lock after a successful exchange is not resolved.

Not done: owner acceptance of H4. Nothing pushed or deployed.

### S1 fix: approved-count immutability in the database (188c642d8763521eae8098a056adaef80b9361cb)

The owner chose "Fix S1 first" on December 4, 2026. Only db/008-lifecycle.sql and tests/h4-schema.test.mjs changed. For an approved count, 008 now also refuses the following:
- any shared_row insert, update or delete, checked by the count on both sides of the change;
- any change to stocktake_item for a line in an approved count. Line IDs are global, so this applies whichever tenant's count is approved;
- a new stocktake_item filed under the ID of an approved count;
- any conflict_observation insert, update or delete.

count_transition is now append-only, with no update, delete or truncate, and approval must be its last entry for a count. The Approve command's own audit insert, which runs after the status change, is still accepted. The existing guards are unchanged, and no application code changed.

Developmental evidence on Windows, from the same dev cluster on 127.0.0.1:55461 with fresh seeded databases (Edge 158, one worker, retries 0):
- Build: exit 0.
- Unit tests: 28 of 28 passed.
- test:db: 8 of 8 passed (previously 6).
- The two new database tests failed on the 35dec4c trigger set. They were run against a database with 35dec4c's 008 applied and the new triggers dropped, and both reported "Missing expected rejection".
- Full Edge suite: 87 of 87 passed, with 0 skipped, unexpected or flaky.
- H3 invariants: 9 of 9 true. H4 invariants: 14 of 14 true.
- SPEC and PLAN hashes are unchanged.

The kit launcher now targets 188c642. The kit asserts no test:db count, so no count change was needed.

Not run: the qualification kit at 188c642, the physical step, and a fresh independent review. 35dec4c's qualification and review do not cover 188c642. S2 to S4 and the NOTEs remain logged. Nothing pushed or deployed.

### Qualification and independent review of 188c642; S1 completion at 2ecf87e62001e1ef0b5d2ff83123936b110a0169

The owner ran RUN-H4-QUALIFICATION.cmd at 188c642.
- Automated run work/h4-qual/run-1796381995: complete. Every gate exited 0 except the two migration refusals that are expected to fail. Playwright 1, 39, 7, 7 and 87, with 0 skipped, unexpected or flaky. test:db 8. Invariants 9 and 14 true. 74 of 74 proof hashes OK.
- Physical run work/h302-qual/physical-1796382502: complete. The log is bound to 188c642 and matches physical.sha256 (A6A55470…). The stage sequence is identical to the 35dec4c pass.

A fresh read-only reviewer then reviewed 188c642: work/h4-qual/INDEPENDENT-REVIEW-188c642.md (SHA-256 2eb541b01cacf6b74924afb73013ead439f5c48cf346e46273dc8d89a11492f3). Disposition: PASS, with no BLOCKING finding. It found two SHOULD-FIX items:
- S-A: S1 was not complete. TRUNCATE skips row triggers, including through CASCADE.
- S-B: a regression introduced by 188c642. Row BEFORE INSERT triggers fire before ON CONFLICT is decided, so re-running the 006 backfill or the seed upserts aborts once any count is approved.

It also logged 6 NOTEs.

This writer reproduced both findings with real runs on a fresh dev cluster:
- On 188c642's triggers, TRUNCATE stocktake_item CASCADE emptied an approved count's lines.
- The new test failed there with "An approved count is immutable".

The old dev cluster pg-h4-s0 would not start because its pg_notify directory was missing. It was left in place, and a new disposable cluster pg-h4-s9 was created on the same port.

Fixed at 2ecf87e. Only db/008-lifecycle.sql and tests/h4-schema.test.mjs changed.
- Statement triggers refuse TRUNCATE on shared_count, shared_row, stocktake_item, record_event, count_conflict and conflict_observation while any approved count exists.
- The row guards let through an insert of a row that already exists, which ON CONFLICT or the primary key then decides, and an update that changes nothing.

Developmental evidence on Windows:
- Build: exit 0.
- Unit tests: 28 of 28.
- test:db: 9 of 9.
- Full Edge suite: 87 of 87, with 0 skipped, unexpected or flaky.
- Invariants: 9 and 14 true.
- SPEC and PLAN hashes unchanged.

The kit launcher now targets 2ecf87e.

Still writable on an approved count, as logged in the review NOTEs: count_assignment, count_reviewer and count_change. A line shared across tenants freezes for every tenant once one tenant approves its count.

Not run at 2ecf87e: the kit, the physical step and a fresh independent review. Nothing pushed or deployed.

### Qualification and independent review of 2ecf87e

The owner ran the kit at 2ecf87e. Both runs completed, and this writer checked the evidence.

- **Automated run** work/h4-qual/run-1796384346:
  - Every gate exited 0, except the two migration refusals that are expected to fail.
  - Playwright 1, 39, 7, 7 and 87, with 0 skipped, unexpected or flaky.
  - test:db 9 of 9.
  - Invariants 9 and 14 true.
  - 74 of 74 proof hashes OK.
- **Physical run** work/h302-qual/physical-1796384922: complete. The log is bound to 2ecf87e and matches physical.sha256 (51CF30FA...).

A fresh read-only reviewer then reviewed 2ecf87e: work/h4-qual/INDEPENDENT-REVIEW-2ecf87e.md (SHA-256 2aaac232e4cf2367ac32967d6234ea6129838672de5f281301769cf61544f245). Disposition: PASS, with no BLOCKING finding. S-A and S-B are closed.

SHOULD-FIX S-1, introduced by the S-B fix:
- The existing-row insert pass-through (db/008-lifecycle.sql:89-91, and the same pattern for stocktake_item) checks the row without locking it.
- Two concurrent direct-SQL sessions can still add a line to an approved count. Session B deletes the line from an open count without committing. Session A then inserts it into the approved count and passes the trigger. When B commits, A's insert succeeds.
- No application path can do this.

The reviewer logged 7 NOTEs.

N-1: during this run, the working tree of main in E:/SpectoV changed. .gitignore, README.md and docs/harness/build-log.md have real uncommitted edits (136 insertions), with file times 17:10 to 17:15 IST. The untracked spectov-file-tree.txt is from 12:04. This writer made none of these changes and left them untouched. The candidate is unaffected: identity and manifests matched before and after the run. The kit records the primary status before and after the run, but does not compare them.

Not done: owner decision on S-1, and owner acceptance. Nothing pushed or deployed.

### H4 accepted at 2ecf87e; follow-up branch h4-s1-followup

Work after the 2ecf87e review, before the owner accepted H4:
- **S-1 fix**, committed as b140646 on the new branch h4-s1-followup, so h4 stays at the accepted 2ecf87e.
  - db/008 now locks the existing row (FOR KEY SHARE) before letting an insert through.
  - Updates that change nothing are compared as stored text, which closes the reviewer's jsonb NOTE.
  - Developmental results: test:db 12 of 12. The two race tests use two real sessions and wait until session A is blocked on a lock. On 2ecf87e both races really insert ("inserted"), and the jsonb update passes; all three fail there.
  - Build exit 0, unit 28 of 28, invariants 9 and 14 true.
- **Full Edge suite at b140646:** 86 of 87 on the first run, then 87 of 87.
- **The one failure was H2-B** (tests/h2-b.spec.js:47), a test timeout with no assertion location.
  - Isolated repeats, 10 each: H4 code with the b140646 triggers failed 1; H4 code with the 2ecf87e triggers failed 2; the base 3adb086 (scratch export, its own build) failed 0.
  - Passing runs take about as long at the base as with H4 code (6 to 19 seconds). The failures are full hangs.
  - Conclusion: the hang comes with H4 client code, not with the database triggers. The cause is not found. An instrumented diagnostic copy of the test was being run when the owner accepted H4. It is a scratch file, not committed.

The owner accepted H4 at 2ecf87e with both items to be solved independently; see decisions.md. The follow-up brief is work/H4-followup-handoff.md.

## H5-01 start (December 4, 2026)

Writer: Claude. Branch `h5` in `work/h5`, created from accepted H4 2ecf87e. SPEC.md and PLAN.md committed blobs and working files match 4bb67873 and 268ee124 (the two files were re-checked out without CRLF conversion; product files keep the machine's autocrlf, as in work/h3). Dev PostgreSQL 17.5 disposable cluster `work/pg-h5` on 127.0.0.1:55471.

**Baseline at 2ecf87e (no change):** build 0, unit 28/28, test:db 9/9. The first full Edge run gave 83 passed and 4 failed (h2-b:47, h2-d:190, h3-02:793 twice), and the four failed again in isolation. Cause: Playwright's default `test-results` path under this worktree puts persistent-profile IndexedDB files at 252 to 255 characters, past the Windows path limit ("Internal error opening backing store for indexedDB.open"). The kit avoids this with `subst` and `--output`. With `--output=C:/Users/wwway/h5pw` all four passed. Not a product defect. Developmental runs now always use the short output path.

**Slice 0, ae619ca.** `tests/h5-matrix.mjs` maps every /api route to the matrix rows A1 to A15. `tests/route-inventory.test.mjs` (`npm run test:routes`) fails if the route inventory and the matrix differ, and checks A1 on every route: no session, a forged token or client-supplied tenant and user IDs give 401 and no-store before any database access. No product change.

**Slice 1, cca5a83.** Decision 4.
- `db/009-sessions.sql`: session registry keyed by a hash of the session identifier, per-user revocation watermark, session command receipts. Ended sessions are final; DELETE and TRUNCATE are refused.
- `server/sessions.ts`: each authenticated request is admitted only for a live session. Every commit-time check holds a shared per-user lock until COMMIT; sign-out and revocation take it exclusively, so a write commits before the session ends or is refused.
- Routes: session grant, sign-out (own session) and revoke (enabled Coordinator, own tenant, all sessions of a user up to now), with D-06 receipts.
- H5-only fixture users and fresh sign-in by actor, so no H1 to H4 session is affected.

Developmental evidence on Windows (Edge 158, one worker, retries 0): build 0; unit 28/28; test:db 9/9; test:routes 2/2; full browser 93/93 (87 existing plus 6 new), 0 skipped, unexpected or flaky; H4 invariants 14/14 true. Mutation check: with the commit-time session check disabled, the in-flight revocation test fails (200 instead of 403).

Not run: kit, physical step, independent review. Nothing pushed or deployed. Next: slice 2, the API matrix.

### H5-01 slice 2, c922cd3: role and tenant API matrix and cross-origin controls

**Correction to slice 1.** Slice 1 (cca5a83) recorded test:db 9/9, but that run was made before the seed gained the H5 Coordinators. At cca5a83 the H4 test "Decision 4: roles exist only as seeded fixtures" fails, because it asserts the exact seeded role set. That test was not changed. In slice 2 the H5 spec inserts its own Coordinator rows, as H4-02 delegates its Reviewers, and the seed is back to the H4 role set. test:db is 9/9 at c922cd3.

**Product.** Before authentication, `/api` refuses a request that a browser marks as cross-site (Sec-Fetch-Site other than same-origin or none) or that carries another Origin (403). It refuses a request body that is not JSON (415). No CORS header is sent. Every client request body was already JSON. This is AC-14's CSRF control. The physical fixture's cookie is SameSite=Strict, and this guard adds defence in depth.

**Tests** in `tests/h5-01-api.spec.js` (14 in total). They run over a fixture count in which h5-counter records its line and then saves a private draft carrying a unique marker:
- **A2 and A12:** a co-counter and an unrelated user get none of the draft, item, grant, paused state, receipts or other lines, and write nothing.
- **A3:** the same user ID in another tenant, and that tenant's Coordinator, reach nothing, and grants do not cross tenants.
- **A4:** a Coordinator sees official lines but never drafts or other people's receipts.
- **A5 and I-H5-6:** withdrawing an assignment (by SQL; no withdrawal API exists) denies the line, draft, grant, paused state, count and receipt at once. The draft is retained and returns with access.
- **A8:** a disabled Coordinator is refused, including with an earlier grant.
- **A9:** a recovery principal gets no session, count or other-line access.
- **A13:** a session past 24 hours is refused on every route.
- **A14:** cross-origin, cross-site and non-JSON requests have no effect.

The first run had 4 test-design failures and no product failures:
- the draft was saved before the recording advanced the line revision, so the service correctly stopped serving it;
- a south Coordinator gets 404 rather than 403 for a north count, which reveals nothing;
- the Coordinator's own create receipt was wrongly counted as someone else's.

**Developmental evidence on Windows** (Edge 158, one worker, retries 0, short output path):
- build 0; unit 28/28; test:db 9/9; test:routes 2/2; H5 spec 14/14;
- full browser 101/101 with the roles still in the seed (test:db failing);
- on the final tree, full browser 100/101. The one failure is the known intermittent H2-B hang (`tests/h2-b.spec.js:47`, logged at H4 acceptance and owned by the follow-up). An isolated repeat failed 1 time in 5. Client code is unchanged since 2ecf87e, and the test was not changed;
- H4 invariants 14/14 true.

**Logged NOTEs:**
- Create refuses a count ID that any tenant already uses (409 count-exists), because line IDs are global. This reveals only whether a given random UUID exists.
- No API withdraws an assignment.
- The H5 kit must run test:db on a freshly seeded database, because the H5 spec adds roles.

Not run: kit, physical step, independent review. Nothing pushed or deployed. Next: slice 3, the H4 carry-overs (decisions 1 and 6, S4 tests, N6 lock).

### H5-01 slice 3, 251941b: separation of duties, role-row locks and S4 API tests

**Product.**
- **Decision 1 (H4 S2).** Return and Approve now need a delegated Reviewer who recorded nothing in the count, was never assigned to any of its lines (active or withdrawn) and never submitted it.
- **H4 N6.** Count commands lock the role rows they rest on FOR SHARE until commit, so a role change committing meanwhile is waited for and then seen. Reads do not lock.

**Tests.**
- Unit: the decision 1 role table. The H4 unit tests are unchanged.
- A6: an assigned non-recorder and the submitter, both delegated Reviewers, are refused Return and Approve, including with a grant taken before a withdrawal. An independent Reviewer approves.
- A8 and N6: a Coordinator role disabled while a create is being decided is honoured at commit. With the lock disabled, this test fails.
- H4 S4: an open conflict blocks Submit. A resolved winner without a reason then blocks as unexplained until it is recorded again with a reason.
- Decision 6 evidence (next paragraph).

**Decision 6 needs the owner again.** The only line shared by two tenants is the legacy H1 fixture line `fixture-item` (north and south "Equipment room"). App-created lines are named `<count UUID>/<catalog id>` and are never shared. The approved-count guards on per-tenant data (`shared_row`, `record_event`, `count_conflict`) are already tenant-scoped. The cross-tenant part is the freeze of the global `stocktake_item` row (name and shelf), which tenant A's approved report reads and which no application path writes. A new test builds a shared line and shows that after one tenant approves, the other still reads and records on that line. Only a direct SQL change to the line's name or shelf is refused, for both tenants. "Scoping the guard by tenant", as approved, is not possible without per-tenant line data, so the decision is not implemented and goes back to the owner.

**Developmental evidence on Windows** (Edge 158, one worker, retries 0, short output path): build 0; unit 29/29; test:db 9/9; test:routes 2/2; H5 spec 18/18; full browser 105/105, with 0 skipped, unexpected or flaky; H4 invariants 14/14 true.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### H5-01 decision 6, 836c40c: tenant-scoped, immutable approved-report snapshots

**Product.**
- Migration 010 adds `approved_report` (one header per tenant and count: name, revision, approver and operation from the approval audit row, time, line count, SHA-256 digest of the lines) and `approved_report_line` (shelf, item, expected, pack size, official quantity, reason, recorder).
- A trigger on the approve transition copies the count's lines from its own tenant's rows in the approving transaction, so the snapshot commits or rolls back with the approval and its audit row.
- Write-once guards: a header is inserted only for an approved count and sealed once, in its creating transaction; lines are added only in that transaction. Every other INSERT, UPDATE, DELETE and TRUNCATE is refused, including a forged seal setting. Counts approved before the migration are backfilled once, idempotently. Nothing is deleted (D-05).
- The report route reads the snapshot under the same authorization and tenant checks as before. Coordinators and Reviewers see every line; a counter sees only lines actively assigned to them. A missing or altered snapshot gives 409 report-unavailable and is never replaced by live data. The response adds a `snapshot` block (approver, time, line count, digest).
- The H4 guards, including the global `stocktake_item` freeze, are unchanged, so H4 and H3 behaviour stays as accepted.

**Tests.** A new H5 API test approves a count through the API, then checks the following.
- The snapshot carries the approval audit row's actor and operation, and the digest is intact.
- Another tenant's Coordinator and counter, including the same user IDs, are refused and see nothing of it.
- An unassigned user, and a counter after withdrawal, see no line.
- Every direct write is refused, including a forged seal, a second snapshot and a snapshot of a non-approved count.
- A direct change to the shared line's name, shelf and expected quantity never reaches the report.
- A snapshot altered outside the application gives 409. The test then restores both direct changes.
- With the digest check removed from the route, the test fails.

**Developmental evidence on Windows** (Edge 158, one worker, retries 0, short output path): build 0; unit 29/29; test:routes 2/2; test:db 9/9 on a freshly seeded database (it exercises the trigger); full browser 106/106 on a freshly seeded database, 0 skipped, unexpected or flaky; H4 invariants 14/14 true; snapshots 8/8 intact. Seeding twice works, so the backfill is idempotent.

**Noted.**
- An earlier full run, on a freshly seeded database, had one H2-E timeout (tests/h2-e.spec.js:45), recorded below.
- That earlier run also showed `official_bound` false, because the first version of the new test changed `shared_row.quantity` directly. The test now changes only the shared line's name, shelf and expected quantity, and restores them. No product code was involved.

**H2-E intermittent timeout (already present at the accepted H4 commit).** `tests/h2-e.spec.js:45` ("restores the second offline generation") sometimes times out at 30 seconds. Isolated runs, each on a freshly seeded database:
- h5 at 836c40c: 4 failures in 10 runs of the whole H2-E file. The other six tests in the file passed every time.
- 251941b, before decision 6: 1 failure in 10 runs of that one test.
- Accepted H4 2ecf87e: 1 failure in 10 runs of that one test.

The failure signature is the same each time. The test closes and relaunches the same persistent Edge profile, the same mechanism the follow-up chat found behind the H2-B hang. The samples are too small to say whether the rate differs, and they don't establish a defect introduced by H5. The test is unchanged. It is passed to the H4 follow-up for its root cause; until then, a failure in a kit run fails that run's mandatory gate.

A run that repeats H2-E against one database already used is not valid evidence, because its recovery fixtures are single-use (it gave 403 where 200 is expected). It is not counted here.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### H5-01 slice 4, fb16623: delegation management (decision 2)

**Product.**
- **Command.** `POST /api/counts/:id/delegations`: an enabled Coordinator of the count's tenant delegates or withdraws a Reviewer or a conflict resolver.
  - It is a count command with a receipt (kinds `delegate` and `withdraw`), with the usual identical replay, 409 for a changed payload and the D-06 window.
  - Self-delegation is allowed. Approve, Return and Resolve keep their own commit-time rules, so a participant still cannot resolve and a submitter or assignee still cannot review.
  - On an approved count, the command settles a `count-approved` refusal receipt.
- **Read.** `GET /api/counts/:id/delegations` gives the Coordinator the current delegations and their full history.
- **Migration 011.**
  - `delegation_event` is append-only provenance, written by a trigger for every change through any path (command, seed or direct SQL). Existing rows are backfilled once as `seed`.
  - A delegation is withdrawn, never deleted, and keeps its tenant, count and delegate.
  - An approved count's delegations, assignments and change journal no longer change (row guards; TRUNCATE refused).
- **Client.** A Delegations section in the Coordinator's Assign view, using the existing recovery for unconfirmed commands.

**Found and fixed during the slice.** The first version gave `delegation_event` a foreign key to `shared_count`. Its key-share lock made a direct delegation change wait behind any holder of the count lock. H3-02 ("revocation and closure committed before a waiting resolution") commits a revocation while holding that lock, so it hung. The foreign key is removed; the delegation rows the events describe already reference the count. H3-02 is unchanged and passes.

**Tests.**
- Unit: only an enabled Coordinator delegates. The H4 unit tests are unchanged.
- API, A7 and I-H5-4:
  - receipts and replay, with every provenance row tied to its receipt;
  - a delegated participant cannot resolve;
  - withdrawal ends a grant taken earlier, then re-delegation resolves the conflict;
  - self-delegation;
  - a counter, a Reviewer, another tenant's Coordinator, malformed input, and a Coordinator disabled after its grant are all refused with no effect;
  - the approved-count freeze and append-only history.
- Edge (`tests/h5-01.spec.js`, the start of the H5 browser suite): delegate and withdraw through the UI with history; a non-Coordinator sees no controls.
- Mutation checks: allowing a Reviewer to delegate, and removing the approved guard, each fail their test.
- Changed H5 test: the decision 6 test withdrew an assignment after approval, which decision 2 now refuses by design. It now withdraws a second assignee before approval, and asserts that a withdrawal after approval is refused.

**Developmental evidence on Windows** (Edge 158, one worker, retries 0, short output path):
- build 0; unit 30/30; test:routes 2/2; test:db 9/9 on a freshly seeded database;
- full browser suite 110/110 on a freshly seeded database (seeded twice), 0 skipped, unexpected or flaky;
- H4 invariants 14/14 true; snapshots 9/9 intact; for all 25 delegations, the current state equals the latest provenance row.

An earlier full run had the known H2-B:47 hang as its only failure.

**Shared port.** Both writers' Playwright configurations serve on 127.0.0.1:4173, which is fixed in the tests. Twice during this slice the other worktree's server held it, and the run refused to start rather than reuse it. H5 runs now wait for the port to be free for 10 seconds. A kit run started while the other chat is testing would fail to start, not mix results.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### H4 follow-up candidate 1bbecad: H2-B root cause and fix, and H2-E:45

Candidate **1bbecad8ece67d1a5cb1f223829f61593b89313c** on h4-s1-followup. Its commits on top of the accepted 2ecf87e are b140646 (S-1, see above) and 1bbecad (the H2-B test fix). h4 is unchanged at 2ecf87e.

**H2-B root cause** (tests/h2-b.spec.js, the crash test).
- After the test's forced `Browser.crash`, Edge sometimes restores the crashed session's tabs on relaunch. This includes the editor tab the test had closed, when that close had not yet been saved.
- The restored editor is a live second tab. It claims the draft first, because the earlier owner's editor lock died with the crashed browser. The test's own tab then finds the restored tab's lock held (claimCheckpoint), so it correctly opens read-only, and "Open local draft" stays disabled until the 30-second timeout.
- This is environmental. Isolated repeats: base 3adb086 failed 3 of 30; H4 client code failed 10 of 105. Every failure had the restored editor tab and a draft claim held by a different live token. The earlier "10 of 10 at the base" was a small sample.
- The product's one-writer rule is correct and unchanged.

**Fix, authorized by the owner:** test-launch only (decisions above). On a quiet machine, 25 of 25 isolated repeats passed, in 7 to 19 seconds.
- Development runs with a parallel suite on the machine (CPU 56 to 77%) had runs past 30 seconds, with every step 3 to 7 times slower. A step-timed scratch copy showed these were not hangs.
- A first variant, which deleted the restore list after the crash, was dropped: Windows still had the files locked (EBUSY).

**Developmental gates at 1bbecad** (Windows, Edge, one worker, retries 0, a fresh disposable cluster on port 55481, each suite on its own freshly seeded database):
- build exit 0, unit 28 of 28, test:db 12 of 12;
- focused 1, 39, 7 and 7;
- full Edge 87 of 87, with 0 skipped, unexpected or flaky;
- invariants 14 of 14 true, both after focused H4-02 and after the full run.

**H2-E:45** (tests/h2-e.spec.js, "restores the second offline generation"), passed to this follow-up by the H5 chat.
- Every failure is a browser close that stalls after the checks have passed: `context.close()` of a persistent Edge context took 4 to 28 seconds or more, instead of 1 to 2.
- No tab is restored, so it is not the H2-B mechanism.
- A step-timed scratch copy, each run on a freshly seeded database: H4 code (the 1bbecad build) 4 of 30, the first four in a row; base 3adb086 1 of 30, with the same signature.
- It is not attributable to H4 product code. Recorded as a known limitation that predates H4, per the owner's decision. Not investigated further.

**Kit.** work/h4-qual/RUN-H4-QUALIFICATION.cmd now targets 1bbecad. preflight-h4.ps1 passed 27 of 27 (work/h4-qual/preflight-1bbecad.log). The review brief is work/h4-qual/INDEPENDENT-REVIEW-BRIEF-H4-1bbecad.md.

Scratch diagnostics were never committed and are deleted from work/h3. Not done: the owner's kit run, independent review, owner acceptance. Nothing pushed or deployed.

### H5-01 slice 5, 893dbdc: sign-out, account and tenant switching, and D-05 discard (decisions 4 and 5)

**Product.**
- **Scope fence (server).** A page names the account scope it adopted, `[tenant, user]`, on every later `/api` request (`x-spectov-scope`). A request whose scope differs from the presented session is refused with 401 before any route runs. A request without the header (a first load) is unchanged. A page left open from another account or tenant therefore reaches nothing under the new one (I-H5-3).
- **Client session (`client/session.tsx`).**
  - The item, review, paused and count views adopt the scope after their lease begins. A second scope in the same page locks the work.
  - Sign-out locks the page at once, keeps local work on the device (D-05 a), and stays recorded on the device until the server answers 200 or 401, so a lost reply is sent again with the same command ID from the signed-out page or the next load.
  - Every page of the same scope ends on sign-out (BroadcastChannel): it locks and is replaced by the signed-out page, so Back shows nothing of it.
  - The signed-out page reads no account data.
- **D-05 discard.** "Discard work saved on this device" opens a confirmation ("Discard permanently" / "Keep my work"). Discarding first passes the current recovery checks and checkpoint ownership, then removes the item's heads, revision slots and claims on this device only. Nothing on the server is deleted.
- The count sheet locks on pagehide and freeze, like the item editor.

**Found and fixed during the slice** (the first full run had 50 failures, all in H2 and H3 tests, none of which were changed):
- H2-D clicks the first `button[type=button]` on the page. With the Sign out button rendered first, it signed out the shared `counter` fixture session, and every later test using it failed. The session controls are now rendered after the page content.
- H2-C wraps `fetch` and matches on its input string. The first scope wrapper rebuilt the input as a Request. It now passes the caller's input unchanged and adds the header through `init` only.

**Tests.**
- API: a request naming another tenant's or account's scope is refused with no effect; the matching scope and no header are admitted.
- Edge (`tests/h5-01.spec.js`, 4 new): sign-out ends every tab of the account, leaves nothing on Back and keeps work for the same account (D-05 a, I-H5-2); after an account switch a page of the previous account reaches nothing and the new account sees none of its work (I-H5-3); a session revoked while open locks at its next server contact and keeps saved work (A10); the owner discards one line's local work only after confirming (D-05 b).
- Mutation checks: removing the server fence fails the API test (the Edge switching test still passes, because the client's recovery checks also refuse; both layers stay); removing the cross-tab broadcast fails the sign-out test. The retry of an unconfirmed sign-out has no dedicated test yet; it is planned for slice 6.

**Developmental evidence on Windows** (Edge, one worker, retries 0, short output path):
- build 0; unit 30/30; test:routes 2/2; test:db 9/9 on a freshly seeded database;
- full browser suite 115/115 on a freshly seeded database, 0 skipped, unexpected or flaky;
- H4 invariants 14/14 true; snapshots 9/9 intact; no H1 to H4 fixture session ended during the run.

The H4 follow-up decisions recorded above (H2-B test-launch fix, the 30-second limit, H2-E:45 as a known limitation, the kit reporting rule) apply to the H5 kit as well. h5 does not yet contain 1bbecad; it is rebased onto the follow-up once the owner accepts it.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### Qualification and independent review of the follow-up candidate 1bbecad

The owner ran work/h4-qual/RUN-H4-QUALIFICATION.cmd at 1bbecad on a quiet machine.

- **Automated run** work/h4-qual/run-1796409944 (H4 AUTOMATED QUALIFICATION COMPLETE):
  - 83 gates exited 0; the two migration refusals exited 3, as expected.
  - Playwright 1, 39, 7, 7 and 87, with 0 skipped, unexpected or flaky. H2-B and H2-E:45 both passed.
  - unit 28 of 28, test:db 12 of 12.
  - invariants 14 of 14 true, after focused H4-02 and after the full suite.
- **First physical attempt** work/h302-qual/physical-1796410248 failed before the scenario, at the physical-target fingerprint check (physical-h3.mjs:26).
  - The only differing input was the Windows power mode overlay for plugged-in use. It was 00000000-… (Balanced); the accepted envelope has 961cc777-2547-4f9d-8174-7d86181b8a7a.
  - This writer first named the wrong mode ("Best performance", ded574b5-…); the mismatch was then corrected.
  - The owner set "Best power efficiency" while plugged in. A comparison with E:/SpectoV/.local/e-a-162835/h2-02/physical-target-inputs.json then matched every input.
  - The fingerprint check was not changed.
- **Physical rerun** work/h302-qual/physical-1796410875 (PHYSICAL QUALIFICATION COMPLETE):
  - all 12 lines are bound to 1bbecad, ending with delivered-once;
  - physical.log SHA-256 is CDDBF33D2FEB76AEE96E0ACEFF9AF31C3214C155BB8E9D65F9A88BD4F9A2151D, matching physical.sha256.

**Independent review.** A separately launched read-only session reviewed 1bbecad: work/h4-qual/INDEPENDENT-REVIEW-1bbecad.md (SHA-256 39b9b111612198bbcb7a517de70fd1cbb81233a2948956091ad94d3051b8c304). Disposition: **PASS**, with no BLOCKING finding.
- S-1 is closed, and the earlier jsonb NOTE (N-2 of 2ecf87e) is closed.
- The H2-B change is test-launch only, weakens no assertion and changes no product code.
- SPEC.md and PLAN.md are unchanged. The evidence is complete and bound to the candidate.

**SF-1, SHOULD-FIX, for the owner to decide.** It predates this candidate: migration 008 has had it since it was introduced.
- The approved-count guards in db/008-lifecycle.sql (shared_row, stocktake_item, conflict_observation, and record_event and count_conflict via approved_row) read the count's status without locking the shared_count row.
- A direct-SQL insert that races the count's approval can therefore still land in the approved count.
- No application path can do this: the application serializes through the count row lock.
- Suggested fix: lock the count row FOR SHARE before reading its status, and add a two-session test.

**NOTEs.**
- N-1: the new row lock can make a re-run of the seed or a migration deadlock with a live recording. There is no data effect.
- N-2: the H2-B fix relies on the profile layout, and the restored-tab case is no longer exercised. Optional: assert that no app page is restored.
- N-3: the text comparison is lossless only for the current column types.
- N-4: the governance record lagged behind the evidence, and its wording about which tab finds the held lock was wrong. Both are corrected here.
- N-5: the kit asserts no test:db count; there is no re-seed gate; there is no conflict_observation race test.

Not done: owner acceptance of the follow-up, and the owner's decision on SF-1. h4 stays at the accepted 2ecf87e. Nothing pushed or deployed.

### H5-01 slice 6, eb35efb

**Tests only, no product change.** New Edge tests in tests/h5-01.spec.js:
- B1: a server lease that expires while the editor is open locks it; an offline reopen loads the shell and opens nothing; the draft returns after a fresh sign-in.
- B3 and B9: a session revoked while the device is offline: the device is unaware until it reconnects, then a queued recording is refused and the page locks. No recording is stored. The revoked session cannot read the synced checkpoint (401), and the server keeps it. A reopen opens nothing. After a fresh sign-in the draft and the queued recording are back, and the recording is not sent on its own.
- B4 and B9: a withdrawn assignment: the queued recording is not delivered and the page locks. The line's checkpoint is no longer listed or readable, the server keeps it, and the reopened line is unavailable while the draft stays on the device.
- B6 and B8: a tenant switch (north to south, same user ID): an old north tab cannot record. Nothing reaches either tenant. A south page cannot open the north line, and the north work stays on the device under the north scope only.
- B10: after save, sync, record, count sheet and sign-out, Cache Storage holds one shell cache whose entries are all in the build manifest.
- The retried sign-out (D-05 a): the first attempt never reaches the server and the reply to the second is lost. The page says the sign-out is unconfirmed, and keeps it. On reopen, it is sent again with the same command ID and settled. The session ended exactly once.
- Covered elsewhere: B2 is the slice 5 A10 test, B5 the account-switch test, B7 the sign-out test. The withdrawn-delegation part of B4 is H3-02 "a Reviewer whose delegation is revoked". The old service-worker part of B8 is H2-A.

**Observation.** Reopening a page whose session was revoked shows "Could not load the count sheet or recover its draft.", not the locked wording. It shows no data and keeps the work, and it is the same message H2-E asserts for a reopen without reauthentication. The B3 test asserts that accepted message. The test first expected the locked wording; this was my assumption, not a product change.

**Mutation check (run).** Not keeping the pending sign-out on the device (client/session.tsx) fails the retried sign-out test. The source was restored and rebuilt afterwards.

**Evidence.** Build 0; unit 30/30; routes 2/2; db 9/9; full Edge suite 121/121 on a fresh database (work/h5-dev/s6-full.log); H4 invariants 14/14 true. SPEC.md and PLAN.md unchanged.

**Base.** The owner accepted the H4 follow-up at 1bbecad (bb0aab6). h5 is still based on 2ecf87e and does not contain it yet.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### H5: merge of the accepted H4 follow-up, 5b2f4e4

On the owner's instruction of December 5, 2026 ("Merge 1bbecad"), the accepted H4 follow-up 1bbecad (S-1 b140646 and the H2-B test-launch fix) was merged into h5 with a merge commit (5b2f4e4, parents eb35efb and 1bbecad). The merge applied without conflict. Every h5 commit recorded earlier keeps its ID. SPEC.md and PLAN.md are unchanged.

**Evidence on fresh databases.** Build 0; unit 30/30; routes 2/2; db 12/12 (9 plus the 3 follow-up tests); full Edge suite 121/121 (work/h5-dev/merge-full.log); H4 invariants 14/14 true.

Not run: kit, physical step, independent review. Nothing pushed or deployed.

### H5-01 slice 7: self-audit, the work/h5-qual kit and preflight (candidate 5b2f4e4)

**Self-audit against the approved H5 decisions.**
- Decisions 1, 2, 4, 5 and 6 are implemented and tested: slices 1 to 6 and decision 6 (836c40c). The B1 to B10 suite is in slice 6. Decision 3 (a) and (b) are in slice 5 and slice 6. Decision 7: the S4 tests and the N6 lock are in slice 3; S3 stays for H6 by the decision itself. Decisions 8 and 9 are followed.
- **Open, owner input needed: D-05 (c).** "A retention deadline is written down as policy only" has not been done. No deadline value has been recorded anywhere. Choosing the value is a retention decision for the owner. No deletion job exists or is proposed.
- No product change in this slice. The candidate is h5 at 5b2f4e4c0b69f860c0479b82e88f991e5947372c.

**Kit, work/h5-qual** (outside the repository; derived from work/h4-qual). The SHA-256 of each file:
- RUN-H5-QUALIFICATION.cmd 62842e1886dbc876ee33fbf7a2b0e6b74328d8e572d5da4a3f70a1799a609e1f
- preflight-h5.ps1 53b3fe4a600e40b2ca1d976ff6773e45555decb78febd431aac6a205edadc774
- qualify-h5.ps1 a9d0d61c5e61f822c3bb4acd5ef134c3d021e52cf59fb48b099df87b8d835639
- check-production-h5.mjs e2fd2a9c98c0a2080a4b7de0e47ed32d16d15598324f6c4d6faf494bf00a159c
- run-physical-h5.ps1 bc1ad29869e6a0328266c0c99dd5e32536925b12bbe9aa4562e58cc3a17d69cc

What it adds to the H4 kit:
- Anchors for accepted H4 2ecf87e and the accepted follow-up 1bbecad, each with its tree, as well as the earlier ones.
- work/h5 is the candidate worktree; work/h3 is never used.
- Exact node --test counts: unit 30, routes 2, test:db 12.
- Migrations 009 to 011 applied twice over data from the exact 1bbecad seed. Existing rows are unchanged, the delegation history is backfilled once as "seed", and there are no sessions or snapshots.
- The production entry refuses all 31 routes of the H5-01 matrix (read from the candidate) under forged fixture headers and a forged account scope, with 401 and no-store; no fixture control route is served.
- New focused runs: the H5-01 API suite (23 tests) and the H5-01 browser suite (11). Full suite: 121, with zero skipped, unexpected or flaky. Invariants are checked after each H4 and H5 suite.
- The SHA-256 of every script it runs is written to proof/kit.sha256 before anything runs.
- The primary repository status must be byte-equal before and after the run.
- The owner reporting rule: every failed or flaky test is listed by name, with its first error, in proof/failures-*.txt, and the run fails. An H2-E failure only while the browser closes therefore shows up separately and is never a PASS.
- Windows tar is called by full path.
- The physical step, run-physical-h5.ps1, is h302-qual/run-physical-h3.ps1 with only the product worktree (work/h5), its message and the path of the unchanged physical-h3.mjs changed.

**Preflight and developmental dry runs.** These are not owner evidence and qualify nothing.
- preflight-h5.ps1: PASS for 5b2f4e4, with AC power online. All three PowerShell scripts parse.
- Dry run 1 (work/h5-qual/dryrun-1796413825-bash-tar) stopped at compat-extract: I launched it from Git Bash, which put Git's Unix tar first on PATH. The kit now calls Windows tar by full path.
- Dry run 2 (work/h5-qual/dryrun-1796413929-pass), launched from PowerShell, completed every automated gate. The counts were 30, 2 and 12; the migration checks passed; the focused suites were 1, 39, 7, 7, 23 and 11, and the full suite 121; invariants were true; identity, manifest and primary status were unchanged; the run printed "H5-01 AUTOMATED QUALIFICATION COMPLETE". hashes.sha256 SHA-256 3f88f67af94c39f52195abd849bdcfcfa8f1fe1455475fbc4f67f024286f880b.
- The physical step was not run.
- The failure lister was checked on a synthetic failing report, because the dry run had no failures.

Not run: the owner-launched kit, the physical step, the independent review. Nothing pushed or deployed.

### H5-01 owner kit run at 5b2f4e4: automated gates complete, physical step failed

**Automated run** work/h5-qual/run-1796441665: **H5-01 AUTOMATED QUALIFICATION COMPLETE** for 5b2f4e4c0b69f860c0479b82e88f991e5947372c.
- Every gate passed. Counts: unit 30, routes 2, test:db 12. Migrations 009 to 011 passed over 1bbecad data. The production check refused 31 routes.
- Focused suites: H3-01 1, H3-02 39, H4-01 7, H4-02 7, H5-01 API 23, H5-01 browser 11. Full suite 121. No test was skipped, unexpected or flaky, and no failure lists were written.
- Invariants true. Identity, manifest and primary-repository status were unchanged.
- proof/kit.sha256 matches the kit hashes recorded for slice 7.
- hashes.sha256 SHA-256 7b2e140d6e87250854c61079f4c42d1ab4d521145cc1ccebb2b6144d4ba991f7.

**Physical step** work/h5-qual/physical-1796442179: **FAILED**. physical.log SHA-256 7ec553a08235972b5a01bbf6eb0e038e85918917ea656fc7b6ee4dac08aadae8.
- The target fingerprint matched the accepted inputs. The run reached offline-queued: the item was recovered through the exchange, the recording was queued offline, and the database was untouched.
- After the intended Browser.crash, Edge relaunched on the same profile with the server stopped. page.goto("http://127.0.0.1:4173/") failed with net::ERR_CONNECTION_REFUSED. The offline shell did not serve the navigation, so the offline-locked check was never reached.

**Investigation** (read-only on the preserved profile work/h5/.local/h2d-physical-edge, and a developmental repro; neither is evidence):
- The profile's service worker database holds the app registration for http://127.0.0.1:4173/ (shell-worker.js). CacheStorage holds one spectov-shell cache for that origin. So the shell was installed and stored before the crash.
- The service worker database was reopened about 22 seconds after the relaunch (LOG 09:14:38; crash report 09:14:16).
- Nothing h5 changes since 1bbecad touches the service worker, its registration or the shell manifest. The client changes are the session scope, sign-out, discard and count-sheet locks; the server changes are API admission.
- The same crash-and-reopen sequence, run headless with Edge against the model fixture at 5b2f4e4, served the reopened page from the shell 5 times out of 5.
- The physical step passed twelve times at earlier candidates (H3-02 to 1bbecad). Its one earlier failure (1796366771) was a different stage.
- Cause not established. The evidence fits a timing-dependent Edge relaunch after the crash better than a candidate defect, but it does not prove it.

Disposition under the owner reporting rule: this is a physical-step failure, reported as the blocker. The run is not a PASS. Next: a rerun of the physical step alone (run-physical-h5.ps1), as the owner did for the H4 follow-up. If it fails again, investigate further before the review. Nothing pushed or deployed.

### H5-01 second owner kit run and physical-step diagnosis (candidate 5b2f4e4)

**Owner run 2.** Automated run work/h5-qual/run-1796443371: **H5-01 AUTOMATED QUALIFICATION COMPLETE**. All gates passed, including full 121 and every focused suite. The kit hashes are unchanged. hashes.sha256 SHA-256 924ab9fb39aad644ab29e40e000c02830238901fc3d2339835df606a84329af4. Physical step work/h5-qual/physical-1796443919 **FAILED** the same way as physical-1796442179: offline-queued, then after Browser.crash the reopened page got net::ERR_CONNECTION_REFUSED. physical.log SHA-256 326a4df70053f86b490cc9d9e082924cbace9a2dd16e83955a55665bc15c6384.

**Diagnosis** (developmental; nothing here is owner evidence, and the folders are labelled dryrun-*):
- **The mechanism of the refused reopen.** In the profile from physical-1796443919, `Default/Service Worker/Database` no longer exists after the relaunch, while CacheStorage still holds the shell cache. Edge discarded its service worker database on starting after the crash. With no registration, the navigation went to the network, and the server was stopped. In the profile from physical-1796442179 the database exists, holds the app's registration, and was reopened about 22 s after the relaunch.
- **Excluded:**
  - h5 code: no change to the service worker, the registration, the shell manifest, site-data clearing or the fixtures; the /api middleware does not cover static files.
  - Path length: a headed repro with the physical launch options and a profile path as long as the physical one served the reopened page 3 times out of 3.
  - Headless (5 of 5) and headed (3 of 3) repros of the crash-and-reopen also served the page.
- **Standalone physical step at h5 passes.** I ran run-physical-h5.ps1 alone on this machine (work/h5-qual/dryrun-physical-1796444287-claude-pass). It reached delivered-once. physical.log SHA-256 facade649689698ab28480cd3b1e8dfb302b72469bd2b8be002156a74df50601.
- **The owner's sequence fails.** The full automated run (dryrun-1796444412-claude-seq, complete) followed at once by the physical step (dryrun-physical-1796444949-claude-seq-fail) failed. This time it failed earlier, at startup: after a successful recovery exchange the page locked itself ("Protected work is locked…"). This is the same stage as the earlier H3 physical failure 1796366771 at 71fb14d, which predates H5. physical.log SHA-256 fbb6d33ca3590bf053b4a3ca95749ef7d6fd0693429c8e1939fee28dd7a2b4b9.
- **Conclusion.**
  - Under the heavy disk and CPU load that follows the automated run, the physical step fails in more than one way: Edge's service worker database discarded after the crash, and the client's lease continuity check failing at startup.
  - Started on its own, it passes at the same candidate.
  - No evidence points to an H5 defect. The kit's sequence (physical directly after the automated gates) is the same as the H4 kit's, so why load now tips it over is not established.

Disposition: the physical gate is still unmet for 5b2f4e4. No owner run has passed it. Proposed next step for the owner: run the physical step alone on a settled machine (run-physical-h5.ps1), as the owner did for the H4 follow-up. Nothing pushed or deployed.

### H5-01 physical step passed (owner-launched, standalone) at 5b2f4e4

Following the diagnosis above, the owner ran run-physical-h5.ps1 alone on a settled machine. work/h5-qual/physical-1796446053: **PHYSICAL QUALIFICATION COMPLETE** for 5b2f4e4c0b69f860c0479b82e88f991e5947372c.
- All 12 log lines are bound to the candidate. The stages, in order: offline-queued, offline-locked, authorized-recovery, delivered-once.
- physical.log SHA-256 c0aedd2237961894109c64dce472a49640952cb8902e5601cd6fd11e4e838abd, matching physical.sha256.
- The previous profile is kept as work/h5/.local/h2d-physical-edge.before-physical-1796446053.

**Qualification evidence for 5b2f4e4:**
- Automated: run-1796441665 and run-1796443371, both complete.
- Physical: physical-1796446053, complete.
- The two earlier physical failures (physical-1796442179, physical-1796443919) and their diagnosis are recorded above. They are not hidden by this pass.

Next: a separately launched, read-only independent review of 5b2f4e4. Then owner acceptance. Still open: the D-05 (c) retention deadline value. Nothing pushed or deployed.

### H5-01 independent review of 5b2f4e4: RETRYABLE_FAILURE

A separately launched, read-only Claude Code session (h5-review, fresh context, started at the owner's request) wrote work/h5-qual/INDEPENDENT-REVIEW-5b2f4e4.md (SHA-256 574ef3b1dbe6c5b5f25f2d5bbe86c032f38708c5505dfa41e7d8f047b4608c01). Disposition **RETRYABLE_FAILURE**: 1 BLOCKING, 2 SHOULD-FIX, 8 NOTE. The reviewer found the identity, anchors, SPEC/PLAN bytes, the unchanged earlier tests and all automated evidence consistent and bound to 5b2f4e4, and the server authorization, isolation, snapshot and delegation work sound.

Findings, each confirmed by me against the code at 5b2f4e4:
- **B-1 BLOCKING.** An unconfirmed sign-out does not end the account's other tabs. In client/session.tsx deliver() broadcasts 'ended' only on 200 or 401 (:73-75); on a network failure (:69) or another status nothing is broadcast, and no other tab watches the pending key. Other tabs keep their lease while the user believes they are signed out. The two-tab test covers only the successful path. This is my defect: decision 3 (a) requires every tab of the scope to end.
- **S-1 SHOULD-FIX.** The session grant (server/sessions.ts:55-66) signs tenant, user and issued, and verification takes issued from the request, so a pending sign-out grant from session S1 verifies under a newer session S2. adoptScope (client/session.tsx:45-49) then ends S2 instead of S1, and S1 stays live until its lease ends.
- **S-2 SHOULD-FIX.** The client settles any 401 as confirmed sign-out (client/session.tsx:73), but the scope fence and other checks also answer 401 while the session is still live, so a pending sign-out of account A can be dropped silently after account B signs in.
- Notes N-1 to N-8: physical gate passed only standalone (owner decision); D-05 (c) open (owner value or deferral); B3 wording acceptable; Origin check needs trust proxy behind TLS termination; reads checked at admission only; snapshot backfill not in owner evidence; sign-out cannot start offline; the discard confirmation does not name unknown-outcome commands.

Disposition: 5b2f4e4 is not accepted. Next: a new candidate fixing B-1, S-1 and S-2 with a two-tab failed-first-attempt test, then a new kit run and a fresh review. Owner decisions needed: the D-05 (c) value or deferral, and whether a standalone physical rerun is acceptable. Nothing pushed or deployed.

### H5-01 review fixes at 3db00ef (candidate after 5b2f4e4)

On the owner's instruction ("Yes, fix them"), commit 3db00ef9f4099fef8b5da0812ffb3afdc0c11f61 on h5 (parent 5b2f4e4) fixes the review findings B-1, S-1 and S-2. It changes client/session.tsx, server/sessions.ts, server/app.ts and the two H5 specs. No migration, service-worker, shell or earlier-test file changed.
- **B-1.** A page that starts to sign out broadcasts 'ending' for its scope before any delivery attempt. Every page of the scope locks and goes to the signed-out page, even if no attempt reaches the server. 'ended' is still broadcast on confirmation.
- **S-1.** The session grant now carries `session` (the registry key of the session that asked for it), and the signature covers it. Sign-out ends the session the grant names, matched on tenant, user and sign-in time. If another live session of the same user sends it, it ends the earlier session, and the page reloads under the later one. Revocation accepts only a grant of the presenting session.
- **S-2.** The client settles a pending sign-out only on 200 (or 410, expired). A 401 no longer settles. An ended session may still POST its own sign-out (app.ts sets `ended`; `confirmEnded` in sessions.ts). It gets its receipt if the fingerprint matches, or `already-ended`. It writes nothing and reaches no other route.
- **Test change, disclosed.** The A11 assertions changed:
  - An identical retry from the ended session, or from another session of the user, now returns the same receipt. Before, it returned 401 from the ended session and payload-mismatch from another session.
  - A new command ID from the ended session returns already-ended.
  The old assertions encoded the behaviour the review found ambiguous (S-2). Everything else in A11 is unchanged.
- **New tests.**
  - API: review S-1 (the later session ends the earlier one; forged session field, foreign grant and a revoke with another session's grant all give 403) and review S-2 (another account's 401 and 403; already-ended after revocation; an ended session presenting another session's grant gives 401).
  - Browser: review B-1 (two tabs, every attempt aborted, both end at once, the draft is kept, it settles once on reconnect), review S-1, and review S-2.
- **Developmental results** (not owner evidence):
  - build OK; unit 30/30, routes 2/2, test:db 12/12;
  - H5 suites 25/25 (API) and 14/14 (browser);
  - full 126/126 on fresh database h5_revfull_1796448995;
  - H4 invariants 14/14 true.
- **Mutation checks.** Each mutation was applied, the named tests failed, and the source was restored:
  - no 'ending' broadcast: B-1 test fails;
  - settling on 401: S-2 browser test fails;
  - sign-out ending the presenting session: both S-1 tests fail.
  - One mutation is **not detected**: signing the grant without the session key. The fixture never gives two sessions the same sign-in time, and the sign-in-time match already blocks it. The session key in the signature is defence in depth.
- **Not fixed, still open:**
  - N-7: sign-out cannot start offline, because the grant fetch must succeed.
  - N-4, N-5, N-6 and N-8 stand as noted.
- **Kit.** RUN-H5-QUALIFICATION.cmd now targets 3db00ef. qualify-h5.ps1 expects h501-api 25, h501 14 and full 126. New hashes:
  - RUN-H5-QUALIFICATION.cmd 4cef1cdc1dc627f25555189e5bc4710a3c019d6b3a87c92b35f90a8d4163188a
  - qualify-h5.ps1 741ca47c07ea475d919bed81f0f349d8160863ed14d5b95733eed66b19a8aa83
  - The other three files are unchanged.
  Preflight PASSED for 3db00ef.

Next: the owner runs RUN-H5-QUALIFICATION.cmd on a quiet machine, then a fresh independent review of 3db00ef, then owner acceptance. Owner decisions still open: the D-05 (c) value or a deferral; whether a standalone physical rerun is acceptable. Nothing pushed or deployed.

### H5-01 owner kit run at 3db00ef: automated and physical complete

The owner ran RUN-H5-QUALIFICATION.cmd for 3db00ef9f4099fef8b5da0812ffb3afdc0c11f61. Both steps completed in sequence. I checked the evidence read-only.
- **Automated, run-1796449657: H5-01 AUTOMATED QUALIFICATION COMPLETE.**
  - target.txt is the candidate.
  - kit.sha256 matches the hashes recorded for the retargeted kit, and the six shared scripts are unchanged.
  - exits.txt is clean except the expected exit 3 for migrate-ambiguous and migrate-orphan.
  - Counts: unit 30, routes 2, test:db 12, each with 0 fail, skip, cancel or todo.
  - Playwright stats: h301 1, h302 39, h401 7, h402 7, h501-api 25, h501 14, full 126; skipped, unexpected and flaky all 0. All failures-*.txt files are empty.
  - Invariant logs all true: H4 14/14 in four logs, H3 9/9 in the h302 log.
  - migrate5 before equals after, and the assertion is t.
  - production-routes.log: 31 routes return 401 no-store.
  - primary-before.log equals primary-after.log.
  - hashes.sha256 SHA-256 17e5408590d8b9218f27db9936fb43dad04127a71f45a6b1cc1016d15f3ec80d. Its 101 entries all verify against proof/.
- **Physical, physical-1796450249: PHYSICAL QUALIFICATION COMPLETE.** It ran straight after the automated gates, with no rerun.
  - The stages, in order: offline-queued, offline-locked, authorized-recovery, delivered-once (quantity 27). Every line is bound to 3db00ef.
  - The physical target is 1d1ed2c9…, a different hash from 5b2f4e4's 333c24e1…, because the client changed.
  - physical.log SHA-256 2cfaa8085ca67ec741d8519d0c49a353febffa940d46be957cca2af603336a2a, matching physical.sha256.

3db00ef is qualified. Next: a separately launched, read-only independent review of 3db00ef, then owner acceptance. Owner decision still open: the D-05 (c) value or a deferral. The 5b2f4e4 physical failures stay recorded. Nothing pushed or deployed.

### H5-01 independent review of 3db00ef: HUMAN_DECISION_REQUIRED

A separately launched, read-only Claude Code session (fresh context, started by the owner from a proposal card) wrote work/h5-qual/INDEPENDENT-REVIEW-3db00ef.md (SHA-256 46353d308a0b5f8b9766cf22b50e2187132422420c24d319811206d8df224c52). Disposition **HUMAN_DECISION_REQUIRED**: 0 BLOCKING, 0 SHOULD-FIX, 6 new NOTEs (R-1 to R-6), and the 5b2f4e4 notes N-4, N-5, N-6 and N-8 carried unchanged.

The reviewer judged that:
- B-1, S-1 and S-2 are fixed.
- The disclosed A11 test changes are justified.
- No area outside the five changed files changed.
- The automated run-1796449657 and the in-sequence physical-1796450249 are complete and bound to 3db00ef.

The new notes:
- **R-1.** resume() broadcasts 'ending' when its grant fetch fails. After a re-sign-in, that can end a later session's tabs and show "You are signed out" while that session is live. This fails toward locking. I confirmed it in the code (client/session.tsx, resume).
- **R-2.** No test detects a session signature that omits the session key. The sign-in-time match still guards it. A direct verifier unit test would pin it.
- **R-3.** N-7: sign-out still cannot start offline. Not blocking; owner or H5-02.
- **R-4.** Another account's pending sign-out waits on the device until that account signs in again. The wording could say so.
- **R-5.** The in-sequence physical pass settles the standalone-rerun question for 3db00ef. It does not explain the 5b2f4e4 failures, which stay on record.
- **R-6.** D-05 (c) is not written. This is the only thing between 3db00ef and acceptance.

Next: the owner writes the D-05 (c) value or an explicit deferral, then decides on acceptance of H5-01 at 3db00ef. R-1 to R-4 are candidates for H5-02 or a later fix. Nothing pushed or deployed.

### D-05 (c) deferred by the owner

The owner explicitly deferred the D-05 (c) retention deadline ("Defer it explicitly"). It is recorded in decisions.md. With R-6 resolved, H5-01 at 3db00ef has no open item before acceptance: it is qualified, and its review found nothing BLOCKING or SHOULD-FIX. Next: the owner's acceptance decision. Nothing pushed or deployed.

### H5-01 accepted by the owner at 3db00ef

The owner accepted H5-01 at 3db00ef9f4099fef8b5da0812ffb3afdc0c11f61 ("Accept H5-01"). It is recorded in decisions.md with its evidence, its review and the known non-blocking notes. H5-02 may start from 3db00ef. Nothing pushed or deployed.

## H5-02 start (December 5, 2026)

Writer: Claude. Branch `h5` in `work/h5`, from accepted H5-01 3db00ef9f4099fef8b5da0812ffb3afdc0c11f61 (clean). SPEC.md 4bb67873… and PLAN.md 268ee124… verified.

The slice plan, revision 2 (work/H5-02-slice-plan.md, SHA-256 1702e4e5771b2ece7f1b697de19240e761fcec261f2a746ad459eb9f9791a1db), was approved by the owner after a read-only review of revision 1. The approved policy is recorded in decisions.md. Slices:
- 0: baseline;
- 1: API window matrix;
- 2: 31-day return;
- 3: 7-day return and rebase;
- 4: migration suite;
- 5: offline sign-out and carried notes;
- 6: self-audit and kit.

Nothing pushed or deployed.

### H5-02 slice 0: baseline at 3db00ef (no change)

Developmental results on Windows, not owner evidence. h5 is clean at 3db00ef.
- **Fast suites:** build 0; unit 30/30; routes 2/2; test:db 12/12.
- **Full Edge suite:** 126/126 passed (3.5 min) on fresh database h502full_1796452179, with `--output=C:/Users/wwway/h5pw`, after port 4173 had been free for 10 seconds.
- **H4 invariants:** 14/14 true.

Not run: kit, physical step, review. Next: slice 1, the API window matrix.

### H5-02 slice 1, 3f7b5ba: D-06 command-window matrix (tests only)

New file tests/h5-02-api.spec.js, with 5 API tests. No product code changed.

**Method (approved Q1).** There is no clock seam:
- grants are signed by the fixture with the database command secret, back-dated;
- aged receipts are inserted directly;
- each is checked against the real application and database clocks.

"At the edge" means issued = now − 30 days as read by the test, which the server reads no earlier. "Inside" leaves a 20-second margin. The exact millisecond edge stays pinned by tests/commands.test.mjs.

**Covered**
- **Window per family:** create, assign, delegate, withdraw, record, submit, return, approve, resolve, sign-out (a later session delivering a back-dated earlier session) and revoke.
  - At the edge: 410, no effect, no receipt, and an identical retry is still 410.
  - Inside: one execution, with the receipt's available_until equal to issued + 60 days.
  - An identical retry replays the receipt; a changed payload gets 409 payload-mismatch; no further effect.
  - Sign-out has no changeable payload under one ID, because the session is inside the signed grant, so its changed-payload case cannot be reached.
  - Revoke in practice stays bounded by its own 24-hour session (H5-01 A13).
- **Aged receipts**, one for each receipt statement (counts.ts, recordings.ts record, recordings.ts resolve, sessions.ts):
  - at 45 days the stored outcome is replayed, with no execution;
  - at 61 days the reply is 410, still one receipt row and no effect;
  - the record and resolve lookups (`/api/operations`) answer 200 and then 404.
- **Concurrency and lost access:** concurrent identical create and Record, 20 seconds inside the window, give one effect. After the Coordinator role or the assignment is withdrawn, an identical retry gets 403 with nothing written (authorization runs before the receipt lookup).

**Test defects found during development and fixed before the commit**
1. The conflict setup read the revision after the first recording, so no conflict formed.
2. The aged-receipt test reused that conflict and left it open, which made H4 invariant no_open_conflict false on the first full run (131/131 passed, invariant f). That test now uses a plain assigned line.

**Mutation checks.** Each mutation was applied to the product source and the server rebuilt; it failed at the intended assertion; then the source was restored and rebuilt.
- `classify` edge loosened to `now <= issued + window + 1 s`: create, resolve and sign-out fail at the edge.
- Window check moved before the receipt: the 45-day aged replays fail.
- Retention set to 30 days: the receipt-retention assertions fail.
- The `available_until` filter removed, one statement at a time (counts.ts:61, recordings.ts:66, recordings.ts:203, sessions.ts:113): each fails at its "past 60 days" assertion. The recordings.ts:66 mutation was rerun after the fix of defect 2.

**Developmental results** (not owner evidence):
- build 0; unit 30/30; routes 2/2; test:db 12/12;
- h5-02-api 5/5 alone;
- full Edge 131/131 on fresh database h502s1full_1796453648;
- H4 invariants 14/14 true.

SPEC.md and PLAN.md unchanged. Spec file SHA-256 208ea5066041ac305ccaabcf8ed1051e1b729067aeca082569b6e93e824a2a7d (working copy, LF).

Next: slice 2, the 31-day return in the browser. Nothing pushed or deployed.

### H5-02 slice 2, 702819d: 31-day return in the browser (D-06)

**Product change (disclosed).**
- What changed: a recording whose outcome is known to be `expired-unconfirmed` no longer blocks a new Record Count (`client/outcome-state.ts` `blocksNewRecord`, used by `client/recording.tsx`).
- Why: the server's 410 follows its own receipt lookup, and an expired command never executes, so that outcome cannot change.
- Still blocking: `queued`, `unknown` and `stale-revision`.
- The expired entry stays kept, labelled and unsendable. A fresh, explicit recording is a new command, with a new operation ID, against the current revision.
- Before this change, an expired recording blocked Record Count on that line for good.

**Tests.**
- A new unit test in tests/outcome-state.test.mjs. Unit tests are now 31.
- A new file, tests/h5-02.spec.js, with 2 Edge tests:
  1. **Expired queued recording.** The device's grant is fixture-signed as issued 31 days ago (approved Q1); `context.clock` is installed.
     - A recording is queued offline. When the open page is fast-forwarded 31 days, it locks: the alert shows, the editor is removed and storage is unchanged.
     - After re-sign-in and reload, an explicit Send makes exactly one delivery with the original bytes. The entry ends `expired-unconfirmed`: no event, no receipt, the stored entry is otherwise unchanged, and Send is disabled.
     - Check outcome reports the known expiry.
     - An injected QuotaExceededError queues nothing and says so.
     - A fresh recording under a newer grant counts once (1 event, 1 receipt). The expired entry is never sent again.
  2. **Lost reply.** The grant was issued 29 days ago. The server commits the recording, but the reply is aborted. The status reports the failure and Record Count stays blocked. After re-sign-in, Check outcome finds `recorded` under the original operation ID, with still exactly 1 event and 1 receipt.

**Test defect found during development.** Typing does not check the lease. The page's own lease timers lock it during the fast-forward, so the test asserts the alert and that the editor is gone.

**Mutation checks.** Each mutation was applied, rebuilt, checked for failure, then restored and rebuilt.
- Old blocking rule (every non-settled disposition blocks): the browser test fails at the fresh Record Count.
- `unknown` made non-blocking: caught by the new unit test. The browser test does not catch it, because the button is disabled there for another reason.
- Resend of an expired recording allowed: fails at Send `toBeDisabled`. The first form of this mutation left a second guard in place and was rewritten before it was caught.
- 410 mapped to `unknown`: fails at the status text.
- Server receipt lookup shortened by 40 days: test 2 fails at `recorded`.

**Developmental results** (not owner evidence):
- build 0; unit 31/31; routes 2/2; test:db 12/12;
- h5-02 2/2 alone;
- full Edge 133 passed on fresh database h502s2full_1796454973;
- H4 invariants 14/14 true.

SPEC.md and PLAN.md unchanged. Working-copy SHA-256 (LF):
- tests/h5-02.spec.js f55454977784babae185b66b749e5aa64e7fabcf5b7e3a99fd2718867c2ec8b7
- client/outcome-state.ts bd1d7c2188a3aea8df10605918b0d488bbc756130d4bd982910de570bbfc79b8

Next: slice 3, the 7-day return across four states and rebase. Nothing pushed or deployed.

### H5-02 slice 3, ce57649: 7-day return and authorized rebase (Q2, Q4, Q7)

**Product changes (disclosed)**
1. **Q2, cached view after reauthentication.**
   - The cached shared view now records `session`, the sign-in time of the session that wrote it.
   - After reauthentication, the first pull is a snapshot. Only a view written under the current sign-in is continued from its cursor.
   - Before this change, the client continued the earlier session's cursor whenever the server's visibility digest was unchanged.
   - Files: `client/recording.tsx` refresh, `client/checkpoint.ts` SharedView.
2. **Q4 wording.** A line retired on an open count reads: "This line is no longer open for counting, so your draft opens read-only." (`client/paused.tsx`).
3. **Defect found by the Submitted case, fixed.**
   - When B's recording changed the row before the count was submitted, the read-only paused view said "No private draft for this line is saved on this device", although the draft was kept.
   - It now shows the latest earlier-revision draft, labelled with the revision it was drafted against.
   - The change is read-only. `client/paused.tsx` uses the existing `readStaleDrafts`.

**Tests**
- **tests/h5-02.spec.js**, four Edge tests. In each, the page is left open across 7 days (`page.clock`) and locks, with the stored records unchanged. The user then signs in afresh.
  1. **Open count.**
     - A has a synced draft, a queued Record Count under a grant from 7 days earlier, a newer unsent draft, and a draft with a partial variance reason on a second line.
     - While A is away, B records the first line, and the second line is retired (`stocktake_open=false`).
     - On return: nothing was uploaded and every record is kept. The first refresh is a snapshot.
     - Sending the queued recording explicitly makes one competing observation. The newer draft needs the D-02 comparison and an explicit Continue.
     - The retired line opens read-only with the Q4 message and the reason.
     - B's unsaved input survives a shared-view rebase. A's synced draft never appears on B, and both users' branch heads survive.
     - B's cached cursor, digest and rows equal the server snapshot for B.
     - The conflict is then resolved through a delegated resolver.
  2. **Returned count.**
     - While A is away, B records and submits, and a delegated Reviewer returns the count.
     - On return: the return reason is shown, with no sign-in-again alert, and the D-02 comparison of A's draft.
     - The first pull after reauthentication is a snapshot, although the digest is unchanged. An aborted pull keeps the cached view, and the third pull continues the cursor.
     - The correction is recorded once.
  3. **Submitted and Approved counts.** Drafts reopen read-only with their reasons and the earlier revision. The final-report link is shown, nothing is sent, and the drafts are kept.
  4. **Withdrawn assignment** (`assignment_active=false`).
     - The page shows the existing "Could not load the count sheet or recover its draft." This differs from the Q4 message and discloses nothing.
     - No controls, no uploads, and the stored records are equal.
     - When access is restored, the kept draft and queued recording return, still unsent.
- **tests/h5-02-api.spec.js**, one API test (Q2):
  - an old cursor after an assignment change gets a snapshot of only the rows visible now;
  - a cursor past the head gets a snapshot;
  - `after` values -1, 1.5 and x get 400;
  - with no visible line, the request gets 403.

**Method and limits**
- The server session's 24-hour expiry is modelled by a fresh fixture sign-in, which ends the earlier token (the H5-01 pattern).
- Q7 deliberate discard with identity proof only stays in slice 5, which lists it.

**Test defects found during development and fixed before the commit**
1. A draft already sent as Record Count is not offered again for comparison; that is existing H3 behaviour. The test now adds a newer unsent draft.
2. The branch-head assertion named the superseded draft.
3. The open-count test left a conflict open, so on the first full run 138 passed with invariant `no_open_conflict` false. That run passed by count but failed the invariant gate, so it is not counted as a pass. The test now resolves the conflict, and the full gate was rerun.

**Mutation checks.** Each mutation was applied, rebuilt and run, then the source was restored (checked with `cmp`) and rebuilt.
- Session check removed (the cursor is continued across sign-ins): the Open and Returned tests fail at the snapshot assertions.
- `session` not stored: the Returned test fails.
- Q4 wording reverted: the Open test fails.
- Earlier-revision fallback removed in the paused view: the Submitted test fails.
- Server `after>cursor` check removed: the API test fails at the forged cursor.
- Server visibility-digest check removed: the API test fails after the assignment change.

**Developmental results** (not owner evidence):
- build 0; unit 31/31; routes 2/2; test:db 12/12;
- full Edge 138 passed on fresh database h502s3full_1796456928;
- H4 invariants 14/14 true.

SPEC.md and PLAN.md unchanged. Working-copy SHA-256 (LF):
- tests/h5-02.spec.js 430a28d7435700a09873044394faf7e45f1517a6f216dd39bc5cfe02cd339702
- tests/h5-02-api.spec.js 77ecd89333bf2f6b67644fc8fc90d3d57785bb3a1795a4255dee81b4fdc56da8

Next: slice 4, the migration suite. Nothing pushed or deployed.

### H5-02 slice 4, 7186b09: migration suite and storage-loss notice (Q8)

**Product changes (disclosed)**
- `client/checkpoint.ts`: an IndexedDB `VersionError` (the database was written by a newer client) now maps to `IncompatibleCheckpointError`. The app shows "Update SpectoV to a compatible version to open this draft. It is still saved on this device." and keeps the bytes. New read-only `hasLocalWork(scope)`.
- `client/main.tsx`: when this device holds no saved work for the account, the editor shows a status notice: drafts never synced and recordings never sent from a cleared browser are gone, and Find drafts lists the drafts synced to the server.
- Q8 interpretation: "lists synced drafts" is met by Find drafts on request, not by an automatic fetch. An automatic fetch on an empty device was tried and broke `tests/h2-d.spec.js:163` (Find drafts blocked); it was removed. The H2 test is unchanged.

**Tests added**
- `tests/h5-migrations.test.mjs` (added to `npm run test:db`; each case in its own schema, left in place, never dropped):
  1. The H4 state at 1bbecad, with approved, unaudited, open and returned counts, upgraded through 001–011: every H4 row unchanged; `approved_report` holds exactly the two approved counts with their literal lines, approver, operation and audit time; `delegation_event` holds the 2 seed rows; the snapshot refuses an update; re-running 001–011 changes no data and no object.
  2. 010, then 011, sent without the final COMMIT and terminated while `idle in transaction`: nothing written; each then completes with correct rows.
- `tests/h5-02-migration.spec.js` (3 Edge tests):
  1. An interrupted IndexedDB upgrade (version 1 held open by an older tab) is abandoned with version, stores, every record and localStorage value equal; after reload it completes to version 2 with every record kept, nothing uploaded.
  2. A version-3 database and an unknown schema-9 draft are both refused with the update message, no Save button, bytes unchanged, nothing uploaded.
  3. Q8: the notice shows on a first visit and is absent when the account has local work; after cleared data, the official quantity is from the server, Find drafts lists the synced draft only, the device-only draft does not appear, nothing uploaded.

**Test defects found during development and fixed before the commit**
1. The automatic Find drafts list broke H2-D (above); product change reverted, not the H2 test.
2. `interrupted()` did not close its connection when a migration failed. During the mutation batch this left a session `idle in transaction (aborted)`, kept `node --test` alive, and stalled the batch for about 57 minutes (no time limit, output buffered). Recovery: only this session's processes were stopped; the mutated `db/010` line was restored from the saved copy (cmp equal, `git diff db/` clean). The helper is now try/finally. Remaining mutations were then run one at a time, time-limited, with visible output.
3. The Q8 assertion `not.toContainText('77')` matched a random count ID on the first full gate run (140 passed, 1 failed; counted as a failed run). It was narrowed to "77 units" and the two quantity field values. Legitimate assertion change.
- One mutation retry was inconclusive (port 4173 held by the work/prod session; the runner misreported exit 0). The runner now reports from the log; the retry was rerun and not counted.

**Mutation checks** (each applied, rebuilt, run time-limited, restored and checked with `cmp`):
| Mutation | Caught by |
|---|---|
| VersionError mapping removed | newer-client Edge test |
| `hasLocalWork` always true | Q8 test |
| `hasLocalWork` always false | Q8 test |
| abandoned-upgrade guard removed | interrupted-upgrade test |
| 010 tenant filter removed | both db tests (the migration errors; caught by failure, not by row comparison) |
| 010 without BEGIN | interrupted test ("is still uncommitted", got `idle`) |
| 011 backfill not idempotent | re-run no-op assertion |

**Developmental results** (not owner evidence):
- build 0; unit 31/31; routes 2/2; test:db 14/14;
- full Edge 141 passed on fresh database h502s4full_1796466639;
- H4 invariants 14/14 true.

SPEC.md and PLAN.md unchanged. Committed SHA-256 (LF):
- tests/h5-02-migration.spec.js 6673130ccf56630618210a1da757bee364b4875a76bc4eb6fb2cfb044eb19150
- tests/h5-migrations.test.mjs 5de16d9b692ccc91dac2924483d5492b3863e7dd175237c0ef04cc1fff9c5978

Next: slice 5 on the owner's word. Nothing pushed or deployed.

### H5-02 slice 5, 1176222: offline sign-out and carried notes (Q6, Q7; R-1, R-2, R-4, N-8)

**Product changes (disclosed)**
- **Q6 offline sign-out** (`client/session.tsx`): when the grant cannot be fetched (no connection), sign-out writes a local marker `{scope, held: <sign-in time>}` with no grant, locks every tab of the account at once through the existing broadcast, and the signed-out page says "Locked on this device. The server has not been told yet." On reconnect (the `online` event, or any later page load) the marker is turned into a normal pending sign-out only if the browser still presents the same account (scope header) with the same sign-in time; then it is sent with one operation ID. A later sign-in of the account unlocks instead: the held marker is dropped when the app loads under it and is never sent under that session. The sign-in time is the identity the server's `sameSession()` compares; the page learns it from its own lease, so no clock comparison is made.
  - Interpretation disclosed: Q6's "otherwise it waits for an explicit sign-out" is read as: the earlier, held session is not ended by the server; the account's next explicit sign-out ends the session the browser presents then.
- **R-1**: `ending`/`ended` broadcasts now carry the sign-in time they end. A page leaves for a sign-out of its own sign-in or of a later one of the same account (which the browser presents for it too), never for an earlier session's sign-out. `resume()` announces only when the pending sign-out is the page's own sign-in. The handoff named only `ending`; the same defect existed for `ended` after an earlier session's sign-out was confirmed, and is fixed with it.
- **R-4**: the signed-out page's unconfirmed notice adds "A sign-out made by another account on this device is sent when that account signs in here again." The first sentence is unchanged (H5-01 tests match it).
- **Q7 discard after lost access** (`client/main.tsx` `UnavailableLine`, `client/checkpoint.ts` `readLineWork`/`discardLine`): when the server reports a selected line unavailable, the page shows how much of this account's work for that line the device holds and offers "Discard this line's work on this device", with a confirmation. Identity proof only: `/api/session/grant` must answer for the same scope immediately before the discard; item access is not needed. All records of the line's key go in one transaction; refused while any tab holds a live claim on the line. Server records untouched. Shown only for a server "Item unavailable", never for storage errors.
  - Server change: `/api/session/grant` also returns the caller's own `scope` and `lease` (same lease shape as the count routes). No authorization change.
- **N-8**: both discard confirmations (the editor's existing one and the new one) state the number of drafts (one per draft line of descent), of commands the server has not confirmed, and of those with an unknown outcome ("sent and may already have been carried out"), never their contents.
- **R-2 refactor**: session grant signing and verification moved unchanged into `server/commands.ts` (`sessionGrantFor`, `verifySessionSignature`) so a unit test can call them; `sessions.ts` uses them.

**Tests added**
- `tests/session-grant.test.mjs` (unit, 2): R-2 — an altered `session` with the same `issued` and signature is refused; also issued, user, tenant and secret changes; session and count grants never collide.
- `tests/h5-02-signout.spec.js` (Edge, 5):
  1. Q6: offline sign-out locks two awake tabs at once; a tab frozen through the page lifecycle (CDP `Page.setWebLifecycleState`) locks when it wakes; the marker holds no grant; the server session stays live while offline; a page opened offline shows nothing of the account; on reconnect the session ends once (one `session_command` row) and the ended session reaches nothing.
  2. Q6: after an offline sign-out and a later sign-in, reconnecting sends nothing, the app unlocks under the later sign-in, the held marker is dropped, and the later session stays live until its own sign-out.
  3. R-1: with an earlier session's sign-out pending and neither the session check nor the sign-out reachable, a newly opened tab does not end the later session's tab; when connected, only the earlier session ends.
  4. R-4: the wording after another account's refusal.
  5. Q7, N-8: a line with a draft and a sent recording of unknown outcome; the editor's confirmation and the lost-access panel both say "1 draft and 1 command … 1 has an unknown outcome"; after the session ends the discard is refused and nothing changes; after a fresh sign-in "Keep my work" keeps it, then the discard removes every record of that line only; server checkpoint, event and receipt counts unchanged; no upload.

**Disclosed assertion change in an existing test**
- `tests/h5-02.spec.js:505` (slice 3, withdrawn assignment) asserted no buttons on the lost-access page. Slice 3 recorded that the Q7 discard would come in slice 5; that page now offers exactly that one control. The assertion now requires exactly the one discard button (still nothing that sends).

**Test defect found during development and fixed before the commit**
- My Q6 test expected a page opened while offline to redirect to the signed-out page; offline it gets no server reply and shows "My Counts needs a connection." with nothing of the account. The assertion was corrected to that.

**Mutation checks** (each applied, rebuilt, run time-limited, restored, `cmp` checked and rebuilt):
| Mutation | Caught by |
|---|---|
| session key left out of the session HMAC | R-2 unit test |
| broadcast sign-in filter removed | R-1 test |
| `resume()` treats any pending sign-out as its own | H5-01 S-1 and R-1 tests |
| held sign-out not dropped under a later sign-in | Q6 later-sign-in test |
| held sign-out promoted under any sign-in | Q6 later-sign-in test |
| offline sign-out throws (old behaviour) | Q6 offline test |
| no send on `online` | Q6 offline test |
| discard without identity proof | Q7 test |
| unknown-outcome count wrong | Q7/N-8 test |
| R-4 sentence removed | R-4 test |

Runs not counted: one mutation run whose build failed (it would have run the previous mutant's build; the runner now stops on a build failure and rebuilds after every restore), and three runs where port 4173 was held by the work/prod session (EADDRINUSE or never free); each was rerun.

**Not covered, logged**
- No test exercises the refusal of `discardLine` while another tab holds a live claim on the line.
- Pre-existing (H5-01): if an earlier session's sign-out is still pending, pressing Sign out on a later session sends that earlier one only; the later session is not ended by that press.

**Developmental results** (not owner evidence):
- build 0; unit 33/33; routes 2/2; test:db 14/14;
- full Edge 146 passed on fresh database h502s5full_1796472218;
- H4 invariants 14/14 true.

SPEC.md and PLAN.md unchanged. Committed SHA-256 (LF):
- tests/h5-02-signout.spec.js 63ea1a6cefdcc44acf6ee7ba262bce8588997866a6081e9262f5f1414bb25e44
- tests/session-grant.test.mjs 3cec68cd784de02058f6c36b4924d724db5f96f59f19a9f78560598acd340c24
- tests/h5-02.spec.js d9b4660bd40c830c64d056885c57708d47b83949da2f1f3b44b701754246c9dd

Next: by the owner's instruction of December 5, 2026, the work is combined into `main` in E:\SpectoV and pushed; then slice 6 on the owner's word.

### 2026-12-08 · Self-service registration on prod-pilot

The owner authorized implementation and release on prod-pilot with one inventory per Google
identity, explicit registration, delegated review and a default-off public registration flag.
Targeted local qualification used a disposable PostgreSQL 17 database and synthetic OIDC.
Migration 017 → 018 retained a retired, edited catalog entry and its original stocktake-line
reference across pilot setup and migration reruns. The hosted checks exercised sample/empty
creation, verified invitation selection, duplicate local item codes and count UUIDs, two-device
checkpoint resume, account disabling, and stale-session rejection. The Edge registration
check covered a shared browser, stale admin form and offline reload under the second account.


### 2026-12-08 · Permanent Coordinator member removal on prod-pilot

Implementation pushed in `94c494a21657eadd9ae90e6b0f27be92123b81a8` by Diksha Anand.
Feature scope: a same-tenant Coordinator can permanently remove a joined or disabled member.
Self-removal and removal of the last enabled Coordinator are rejected. Removal serializes with
Coordinator administration and OIDC account lookup, revokes sessions, records an append-only
retired user ID, anonymizes invitation-email history, and deletes the live membership mapping.
Re-invitation remains possible using the same email and a new user ID. Workspace/editor drafts,
session/revocation records, assignment/delegation history, stocktake records, reports and audit
history are deliberately retained.

Local checks: Node.js 22.16.0 syntax checks passed for the account-removal helper, its focused
unit-test file, and the new Playwright spec. The focused unit checks passed 9/9 against the local
helper/test copy. The OIDC unit fixture was updated to exercise the shared identity lock.

Not run in this environment: the full production unit suite, application build, PostgreSQL migration
019 against a disposable database, and the Playwright/PostgreSQL browser integration test. The
runtime has no PostgreSQL server/client or installed `pg`, `openid-client`, and
`@playwright/test` dependencies; a source checkout could not be fetched into the runtime.
The browser/database regression spec is committed for execution in the project test environment.
No GitHub Actions run was configured for this push. `main` was not changed.


Follow-up test-fixture correction pushed at `4460e4af220574464869dbb36fe95106e518ebab`:
the Playwright spec refreshes the Coordinator's People page after members are provisioned by the
test harness, before it locates and acts on their rows. Removal implementation unchanged.
