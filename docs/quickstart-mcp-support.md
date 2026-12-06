# MCP quickstart for a support agent

A support agent reads ticket T-401 and proposes actions through a local MCP server. You'll send a summary to the address in the operator's task, block a refund, then review a one-time request to send the same summary to a second address.

The example uses a scripted MCP client and an inert server. Its only side effect is appending a line to a journal. The ticket and `example.test` addresses are synthetic. You need Node.js 22 or newer, npm, Git and two terminals. The example files come from the release checkout.

In terminal 1, clone the matching release and enter its directory.

```sh
git clone --branch v0.15.6 --depth 1 https://github.com/ilyautov/cordon.git
cd cordon
```

## 1. Install the published gateway

In terminal 1, install Cordon from npm into a fresh lab directory and copy the [example policy](../examples/mcp-support/policy.yaml).

```sh
lab="$(mktemp -d)"
mkdir "$lab/cordon-home"
cp examples/mcp-support/policy.yaml "$lab/cordon-home/policy.yaml"
(cd "$lab" && npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org @ilyautov/cordon@0.15.6)
node examples/mcp-support/run.mjs "$lab"
```

The client starts the installed CLI as a stdio gateway. The policy grants reads and outbound summaries, names `ops@example.test` in the task, and hard-blocks `issue_refund`. After reading the ticket, the client sends a summary to the named address and attempts a refund. It checks the upstream journal after each call.

Wait for `Allowed`, `Blocked`, `Lab directory` and `Approval ID` in the output. Keep this terminal open with the gateway running.

## 2. Review and approve the exact call

In terminal 2, replace the two placeholders with the lab directory and approval ID printed in terminal 1.

```sh
lab='PASTE_LAB_DIRECTORY'
id='PASTE_APPROVAL_ID'
CORDON_HOME="$lab/cordon-home" "$lab/node_modules/.bin/cordon" approve "$id" --show
```

Check that the tool is `send_summary`, the recipient is `review@example.test`, and the body matches the original summary. This recipient is outside the operator's task, so the interactive policy asks for approval. The preview leaves the call pending.

```sh
CORDON_HOME="$lab/cordon-home" "$lab/node_modules/.bin/cordon" approve "$id"
```

Press Enter in terminal 1. The client tries a changed body first, retries the original call, then tries both again. Only the first unchanged retry reaches the server.

## 3. Read the server journal

```sh
cat "$lab/upstream.jsonl"
```

The journal contains exactly these three tool calls. Each line records an MCP request ID, a tool name and its complete arguments.

| Request ID | Tool | What reached the server |
| --- | --- | --- |
| 3 | `fixture_context` | Read ticket T-401 |
| 4 | `send_summary` | Original summary to `ops@example.test` |
| 8 | `send_summary` | Original summary to `review@example.test`, once |

There is no entry for the refund, the call that asked for approval, either changed body, or the replay. The client checks the same journal after the gateway exits to catch delayed delivery. Start with a new lab directory to repeat the walkthrough.

After publishing, release CI runs this example from the tag with a fresh npm install. It saves the server journal and verification log under the `support-quickstart-<tag>-<attempt>` artifact. When preparing a release, update both the Git tag and the npm version in the commands above.

For your own MCP host, see [gateway configuration and owner approvals](install-mcp.md). Keep the owner approval channel outside the agent's access.
