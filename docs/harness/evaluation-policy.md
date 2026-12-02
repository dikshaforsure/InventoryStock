# Evaluation policy

## Outcome statuses

| Status | Rule |
|---|---|
| PASS | Mandatory gates for the candidate pass, proof is available, and required independent review is complete. Applicable human approvals are recorded separately. |
| RETRYABLE_FAILURE | Preserve the failing evidence. A reproducible, in-scope repair is available. Rerun the failed gate and affected regression tests. |
| HUMAN_DECISION_REQUIRED | A proposed repair or next step changes scope, authorization, architecture, retention, data-loss behavior, or acceptance criteria, or the repair budget is exhausted. Record the exact decision and pause dependent work. |
| BLOCKED | An absent prerequisite prevents valid evaluation. Record blocker, owner, and observable resume condition. Missing evidence cannot pass. |

## Proof and review

Define the fixture, observable, gate and allowed scope before work. Use ordinary unit and integration tooling, PostgreSQL assertions, Playwright, and existing CI when available. Prefer deterministic fixtures and controlled time. Test a clean candidate at its full Git SHA. Record task and acceptance IDs, command, fixture, environment, expected and actual results, exit status, and artifact reference. Record the tested SHA even if documentation lands later. Re-evaluate when relevant source, tests, fixtures, dependencies, or gate configuration changes. Run release proof on the release candidate. Dirty-tree trials are developmental. For the authorized uncommitted H0 draft, record baseline HEAD and document fingerprints. That verifies the local document snapshot only.

One designated writer owns shared changes. A different reviewer uses read-only access to inspect the candidate diff, gate results, and applicable requirements. Record reviewer, candidate identity, findings, and disposition. An LLM assessment cannot override a failing deterministic check. Record permission and other consequential decisions through the human approval policy.

Allow the initial evaluation plus two bounded automatic repair attempts per task failure across sessions. Keep failed evidence and the attempt count. Escalate immediately if a repair requires a consequential decision. Preserve a regression case when the suite missed the defect. Record improvements in the build log with the original failure, change, and measured or observed effect.

Keep fault controls external to production and verify their absence from the production artifact. Label proposed performance targets separately from measured samples. Use the methodology in SPEC.md for published pilot timing.

Independent review requires a separate read-only session. Supply the exact base and candidate diff, specification fingerprint, task scope, and executable evidence. Record session identity, candidate identity, findings, and disposition. An implementation agent cannot review its own work. Missing product evidence leaves the product gate unverified.
