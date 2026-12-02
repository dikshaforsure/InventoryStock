# Build and improvement log

## H0-01 · PASS

- **Scope:** The project owner approved local creation of AGENTS.md, SPEC.md, PLAN.md, and the evaluation policy, approval policy, decision register, checkpoint, and build log under docs/harness.
- **Candidate:** Windows checkout E:\SpectoV, branch main, baseline HEAD `b215f981ed4772d667952ad3eda2d3a94fb4247f`. The documents are untracked working-tree additions. The hashes below identify the audited content.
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
