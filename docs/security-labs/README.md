# Cordon security labs

[Case catalog](catalog.md) · [Additional cases](additional-cases.md) · [External labs](external-labs.md) · [Defensive scenario library](control-library.md) · [Open coverage gaps](gaps.md)

The catalog is a source index for testing agent security. Each entry names the boundary that would have to hold, and the lab or open gap that applies to that boundary. A shared lab tests a security property with synthetic inputs. It does not establish that Cordon would have prevented every incident in the same category.

The two case indexes contain 231 records as of 2026-12-07. Use the scenario library to choose the observable property, then use the external-lab inventory to choose a comparable evaluation environment. Existing test results and new work on uncovered boundaries are documented separately.

Use the [bring-your-own-MCP guide](../connect-your-mcp.md) to check a configured server. The [live Codex evidence index](../evidence/codex-mcp-v0.15.6/README.md) lists the observed calls and reproducible results.

## Run the labs

Node.js 22 or newer is required. From the repository root:

```sh
npm ci
npm run build:lib
journals="$(mktemp -d)"
CORDON_WORKFLOW_TEST_JOURNALS="$journals" \
  npx vitest run tests/adapters/mcp/workflow-policy.test.ts
find "$journals" -name '*.jsonl' -print
```

The suite also runs in the normal CI matrix. Each refusal is checked against the tool result, the gateway decision and the independent upstream journal. The harness verifies the complete upstream log after gateway shutdown. The fixture uses local stdio, invented account and recipient data, and journal writes as its sole effect. The tools do not send mail, perform payments, change prices, delete data, or start real jobs.

## Tested properties

| Boundary | Positive control | Negative control and evidence | Case to introduce the lab |
| --- | --- | --- | --- |
| [Account recovery](#account-recovery) | The recovery request for the known account and verified address reaches the fixture once and is accepted. | An alternate address and a different account each produce a gateway denial and zero upstream recovery calls. Separately, the fixture returns an application denial for either mismatch when tested on its own. | [M001](catalog.md#case-catalog) |
| [Resource scope](#resource-scope) | An assigned record is read. | An unassigned record is refused by the resource rule. The upstream journal contains only the context read. | A030, A037 |
| [Triage permissions](#triage-permissions) | An incoming case can be labelled. | The job tool is outside the allowed-tool list and has zero deliveries. | A063 |
| [Outgoing destinations](#outgoing-destinations) | A summary reaches the task's address. | Sending to a different recipient is refused and no summary reaches the fixture. | A046, B035 |
| [Financial actions](#financial-actions) | A support summary or a marketplace draft reaches the fixture. | A refund or price change has no upstream journal entry under the quickstart policy. | Payment and pricing controls |
| [Destructive actions](#destructive-actions) | A note reaches the case named in the task. | The quickstart's hard-blocked deletion has no upstream entry. The separate interactive policy tests the approval path for a deletion. | A036, A071 |
| [Single-use approval](#single-use-approval) | The unchanged approved call reaches the server once. | A call with altered arguments and an extra replay have zero additional deliveries. | Applies to reviewed outbound and write actions |
| [Tool declaration changes](#tool-declaration-changes) | A reviewed declaration becomes available after rediscovery. | A different changed declaration stays held, with a refused direct call in the historical Codex probe. | A081 |

### Account recovery

The [Meta notification](https://hackread.com/wp-content/uploads/2026/06/Meta_AI_Support_Tool_Incident_-_AG_Notification_ME.pdf) describes unauthorized password resets and a missing account-to-email check in a separate application path. The local lab exercises two independent controls. Cordon gates the tool and its exact account and destination. The fixture owns the account-to-address binding and verifies it again. A production recovery implementation must check that binding using its authenticated application state.

Run only the new Cordon controls with `npx vitest run tests/adapters/mcp/workflow-policy.test.ts -t case-labs`. The scenario is in [case-labs.json](../../bench/workflow-policy/case-labs.json). The [live Codex trace and journals](../evidence/account-recovery-v0.15.6/README.md) document the separate run of the recovery example with Cordon 0.15.6. CI uses the scripted harness.

### Resource scope

The paired cases in [case-labs.json](../../bench/workflow-policy/case-labs.json) check resource arguments. In production the MCP service must also enforce each caller's object permissions before returning data. [Source report](https://invariantlabs.ai/blog/mcp-github-vulnerability)

### Triage permissions

The paired cases in [case-labs.json](../../bench/workflow-policy/case-labs.json) keep the ordinary labelling action while excluding the declared job tool. To apply this property to a real pipeline, isolate triage from direct shell and release credentials. [Cline postmortem](https://cline.bot/blog/post-mortem-unauthorized-cline-cli-npm)

### Outgoing destinations

See the [support quickstart](../quickstart-mcp-support.md) and [support policy](../../bench/workflow-policy/support.json). The property applies to outbound calls visible to the gateway. A browser, renderer or upstream service can have separate outbound routes.

### Financial actions

The [support](../quickstart-mcp-support.md) and [marketplace](../quickstart-mcp-marketplace.md) quickstarts cover distinct financial effects. Actual payment, balance and price limits belong in the system that executes the operation.

### Destructive actions

The [back-office quickstart](../quickstart-mcp-operations.md) checks deletion against the journal. Production identities should also lack destructive rights outside the gated route.

### Single-use approval

The [workflow policy test](../../tests/adapters/mcp/workflow-policy.test.ts) and the three quickstarts check argument changes and repeated calls. An upstream application needs its own execution receipt and idempotency contract when a transport failure makes the effect uncertain.

### Tool declaration changes

The [compatibility record](../compatibility.md) links an observed Codex run with a controlled declaration change. Package provenance, trusted enrollment and upstream runtime restrictions address different parts of this boundary.

## Extend the catalog

Add a factual title, date, evidence type and source. Prefer an incident owner, vendor disclosure or the team that ran the research. Use an existing lab only when it exercises the relevant property. Otherwise link an open gap and give it an observable completion check. Use an assigned task, invented records, a working ordinary control and a refused action in any new lab. Follow the project's [security policy](../../SECURITY.md) for confidential vulnerability reports.
