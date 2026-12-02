# Approval policy

| Gate | Required authority and scope |
|---|---|
| H0 document creation | Project owner approves the exact local file manifest. Approval granted for the eight H0 Markdown files only. |
| Specification | Project owner approves a specific SPEC.md revision or fingerprint and records blocking policy decisions or explicit deferrals. |
| Plan | Project owner separately approves a particular PLAN.md revision or fingerprint, task order, scope, and gates. |
| H1 implementation | Project owner separately authorizes starting H1-01 after specification and plan approval. Wider build work depends on H1 evidence and any task-specific decisions. |
| Consequential change | Project owner records the security, architecture, scope, retention, data-loss, or weakened-gate decision before dependent work. |
| Demonstration and release | Project owner accepts the specific candidate and residual risk. Deployment and external publication require their own explicit authorization. |

Record approver, date, exact version, scope, and decision in the [decision register](decisions.md). A task result or reviewer finding cannot substitute for human approval. Only the current designated writer edits shared files.
