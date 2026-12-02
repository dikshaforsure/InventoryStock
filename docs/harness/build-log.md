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
