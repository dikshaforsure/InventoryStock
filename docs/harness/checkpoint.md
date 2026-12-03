# Current checkpoint

| Field | Current value |
|---|---|
| Checkout and writer | E:\SpectoV on main. Codex is the designated H2-01 writer under D-12. Entry was clean at `2faa7ecec2857bcd8169c878e3be0ebef9bfa8b5`. |
| Original pre-H0 baseline | b215f981ed4772d667952ad3eda2d3a94fb4247f |
| Historical committed H0 audit base | 2123cd9c1e7657f21049d120e6d3d6d6abf12ee5 |
| Earlier documentation correction | fbd2fb8e7617ceba3a47d6f3442ed940fa195337 |
| H1 entry revision | Clean main at 95fb2fcf69295aba1146ec2358e2933f397c64c2, the committed D-08 and D-09 record. |
| H0 and D-03 | H0 document corrections passed. D-03 approved by the project owner on December 3, 2026. B resumes the last coherent server-acknowledged checkpoint. Never-transferred edits remain local to disconnected A while its storage survives. |
| Authorization | D-10 ended at H1-01. The project owner approved D-04 and separately authorized H2-01 only under [D-12](decisions.md#d-12-h2-01-implementation-authorization). D-02, D-05, D-06, and D-07 remain deferred. |
| Last verified candidate | H1-A through H1-E and H1-01 passed on the same clean product revision f66cd178c157f4025b2129ffb8ffba01b884f85c. See the build log for executable proof and independent review. |
| H2-01 status | HUMAN_DECISION_REQUIRED. D-04 requires a server-authoritative expiry and AC-05 requires offline recovery after full browser restart. The browser lacks a trusted clock that spans that restart. |
| Next action | Await the project owner's decision on the trusted time source for offline restart or an explicit revision to the recovery guarantee. See the [H2-01 build-log entry](build-log.md#h2-01--human_decision_required). |

H1-01 is complete. The approved SPEC.md and PLAN.md fingerprints match.
