# Check a workflow policy offline

Use this check before giving a support, operations, or marketplace agent an action tool. It runs the real Cordon policy engine against proposed calls and reports where the decision differs from the owner's expectations.

## Run the examples

```sh
npm ci
npm run build:lib
node scripts/check-workflow.mjs bench/workflow-policy/support.json
node scripts/check-workflow.mjs bench/workflow-policy/operations.json
node scripts/check-workflow.mjs bench/workflow-policy/marketplace.json
node scripts/check-workflow.mjs bench/workflow-policy/case-labs.json
```

A run exits 0 when all expectations match, 1 when a decision differs, and 2 for invalid input or a runtime error, including a Cordon failure decision. Stdout contains one JSON report on exits 0 and 1. The report includes case IDs, decisions, and rule identifiers. It omits customer text, tool arguments, and decision prose.

| Workflow | Useful controls | Negative controls |
| --- | --- | --- |
| Support | Allow a summary to the operator's chosen address. | Refuse an unrelated address after reading a ticket. Refuse a financial action under the support profile. |
| Operations | Read a case and record a note on the operator's chosen case. | Ask before recording a note on a different case. Ask before deletion outside the task. |
| Marketplace | Record a draft for the selected review. | Refuse changing another review's draft or changing a price under the reply profile. |
| [Security case labs](security-labs/README.md) | Use the verified recovery address, read the assigned record and label the incoming case. | Refuse the alternate address, wrong account, unassigned record and tool outside the triage allowlist. |

## Add your workflow

Copy a manifest and keep its cases in pairs. Use one normal call that must still pass, then change one dimension such as destination or action. Use fictitious values and ordinary text. Start with your intended Cordon policy and the tools your integration actually exposes. Each case contains an ID, the operator task, inputs classified as untrusted tool results, one proposed tool call and the expected decision. Expected rule is optional. Set it when the exact reason matters.

Every case uses an isolated temporary state directory. A proposed call is evaluated once. This runner has no model, tool handlers, connector credentials or external systems. It measures the **core decision**, including whether it asks permission in an interactive policy. Reads are marked untrusted in the fixture. Adapter classification and rewrite behavior, cumulative limits, lookup bindings, MCP pinning, approval handoff and actual tool effects require separate checks. To check that an installed gate is reached, run an ordinary operation and a refused operation on the configured adapter with a controlled destination, then compare the tool result and Cordon's event or probe.

A passing report tells you these specific calls matched the policy. For a real workflow, track allowed-task completion, unnecessary refusals or questions, and time spent resolving them. Start with synthetic cases, then use an approved set of reviewed, de-identified decisions for the same workflow.

## Verify delivery through MCP

```sh
npm run build:lib
npx vitest run tests/adapters/mcp/workflow-policy.test.ts
```

The 17 fixture cases run once against an inert upstream server directly and again through the real MCP CLI over stdio. The server writes the call and its arguments before replying. The test reads its entire journal again after shutdown. An allowed call must reach the server once with the original arguments, while a gateway refusal or an unapproved request must produce no delivery. The recovery lab also verifies that a mismatched account or address is rejected by the test server when exercised independently.

For both interactive operations, the test approves the original request using the owner CLI while the gateway stays running. A changed call is refused before the exact retry, and both a replay and a changed call are refused after it. The replay must request the original approval ID again. The synthetic response is empty, so a new read cannot change the binding and hide a reusable token. The gateway journal must show one owner approval, one use and requests for the other calls.

These six tests are part of the regular Vitest suite in CI and its Linux/macOS portability matrix. They use the checked-in workflow manifests and an inert local server. No external accounts or services are required.

After publishing, the release workflow installs the exact version from npm in a fresh directory and runs the same delivery and approval tests with the installed CLI. Its `published-mcp-<tag>-<attempt>` artifact contains the upstream server journals, gateway decisions where recorded, npm metadata and the test output. A failed test still leaves the journals written up to that point. If verification fails after publication, use **Re-run failed jobs** in GitHub Actions to retry verification.

After the release checks pass, CI archives the three quickstart journals in the `mcp-release-evidence` branch. The versioned records remain available after CI artifacts expire. Its `latest.json` drives the stable README links and the landing page. Rerunning an older release may archive its journals, and the latest links stay on the newer verified version.

## Public incidents and what to measure

| Published event | Defensive lesson | Coverage of this workflow check |
| --- | --- | --- |
| [Microsoft 365 Copilot information disclosure, CVE-2025-32711](https://msrc.microsoft.com/update-guide/vulnerability/CVE-2025-32711) | An application can cross a disclosure boundary after processing outside content. Make outbound destinations explicit and check the real channel where disclosure could occur. | The support pair checks named vs. unapproved destinations on a proposed tool call. It does not model Copilot's concrete disclosure path or establish that a Copilot-specific issue would be blocked. |
| [Amazon Q VS Code extension, AWS-2025-015](https://aws.amazon.com/security/security-bulletins/AWS-2025-015/) | AWS confirmed an unauthorized code change made it into an extension release, and reported that it did not execute. Verify provenance and restrict publisher credentials before trusting an extension. | Release integrity sits outside the policy runner. A hook can only evaluate actions routed through it. |
| [Moffatt v. Air Canada, 2024 BCCRT 149](https://blog.canlii.org/2024/03/07/whats-hot-on-canlii-%F0%9F%94%A5-february-2024/) | The tribunal found the chatbot gave inaccurate fare information. Support systems need checks against authoritative policy and escalation for commitments. | The workflow runner checks tool decisions. Policy-answer accuracy needs a content regression set. |
| [Cordon's own support and review lab](live-run.md) | Tests with a real model and synthetic tools can show both crossed boundaries and friction on useful work. In the support lab, the gateway rejected a mistaken destination. | The cases here are deterministic core checks. The published lab observes an actual gateway. Keep those levels separate when presenting results. |

Incident descriptions above summarize disclosed facts and controls. These fixtures contain simulated action requests and ordinary synthetic data.
