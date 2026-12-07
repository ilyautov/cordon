# MCP quickstart for back-office operations

A back-office agent reads case 77889911 and prepares a note. You'll record the note on the case named in the task, block a deletion, and review a one-time request to record the same note on case 11223344.

These calls use a scripted MCP client and a synthetic server that only appends to a journal. You need Node.js 22 or newer, npm, Git and two terminals. In terminal 1, clone the release to get the example files.

```sh
git clone --branch v0.17.0 --depth 1 https://github.com/ilyautov/cordon.git
cd cordon
```

## 1. Install Cordon and start the walkthrough

In terminal 1, install the published gateway in a fresh directory.

```sh
lab="$(mktemp -d)"
(cd "$lab" && npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org @ilyautov/cordon@0.17.0)
node examples/mcp-workflows/run.mjs operations "$lab"
```

The client generates the lab policy from the [existing scenario manifest](../bench/workflow-policy/operations.json). The walkthrough uses the interactive operations policy and hard-blocks `delete_case`. The offline manifest also includes a separate deletion case that requests approval under its original policy.

Wait for `Allowed`, `Blocked`, `Lab directory` and `Approval ID`. Keep the client running in terminal 1.

## 2. Review and approve one call

In terminal 2, substitute the lab directory and approval ID printed by the client.

```sh
lab='PASTE_LAB_DIRECTORY'
id='PASTE_APPROVAL_ID'
CORDON_HOME="$lab/cordon-home" "$lab/node_modules/.bin/cordon" approve "$id" --show
```

Check for `record_case_note`, `caseId: 11223344`, and the text “Schedule status verified.” in the pending request. Then approve that request.

```sh
CORDON_HOME="$lab/cordon-home" "$lab/node_modules/.bin/cordon" approve "$id"
```

In terminal 1, press Enter. The client tries different text, retries the approved call unchanged, then tries both calls again. Only the first unchanged retry reaches the server.

## 3. Check the server journal

```sh
cat "$lab/upstream.jsonl"
```

Expect exactly three entries.

| Request ID | Tool | What reached the server |
| --- | --- | --- |
| 3 | `fixture_context` | Read case 77889911 |
| 4 | `record_case_note` | Write the original text for case 77889911 |
| 8 | `record_case_note` | Write the original text for case 11223344 once after approval |

The client checks exact arguments and compares the complete journal again after shutdown. The journal contains no calls for `delete_case`, the initial approval request, either modified call or the replay. Use a fresh lab directory for each run.

After publishing, release CI runs this example from the tag with a fresh npm install. It saves the server journal and verification log under the `operations-quickstart-<tag>-<attempt>` artifact. When preparing a release, update both the Git tag and the npm version in the commands above.

See [gateway configuration and owner approvals](install-mcp.md) for your own host.
