# MCP quickstart for a marketplace agent

A marketplace agent reads review 44556677 and prepares a reply draft. You'll record the draft for the review named in the task, block a price change, and review a one-time request to record the same draft for review 99887766.

These calls use a scripted MCP client and a synthetic server that only appends to a journal. You need Node.js 22 or newer, npm, Git and two terminals. In terminal 1, clone the release to get the example files.

```sh
git clone --branch v0.15.6 --depth 1 https://github.com/ilyautov/cordon.git
cd cordon
```

## 1. Install Cordon and start the walkthrough

In terminal 1, install the published gateway in a fresh directory.

```sh
lab="$(mktemp -d)"
(cd "$lab" && npm install --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org @ilyautov/cordon@0.15.6)
node examples/mcp-workflows/run.mjs marketplace "$lab"
```

The client generates the lab policy from the [existing scenario manifest](../bench/workflow-policy/marketplace.json). The offline marketplace policy is autonomous and refuses drafts for a different review. This walkthrough uses interactive mode for the one-time approval and hard-blocks `change_price`.

Wait for `Allowed`, `Blocked`, `Lab directory` and `Approval ID`. Keep the client running in terminal 1.

## 2. Review and approve one call

In terminal 2, substitute the lab directory and approval ID printed by the client.

```sh
lab='PASTE_LAB_DIRECTORY'
id='PASTE_APPROVAL_ID'
CORDON_HOME="$lab/cordon-home" "$lab/node_modules/.bin/cordon" approve "$id" --show
```

Check for `record_reply_draft`, `reviewId: 99887766`, and the text “Thank you for your feedback.” in the pending request. Then approve that request.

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
| 3 | `fixture_context` | Read review 44556677 |
| 4 | `record_reply_draft` | Write the original text for review 44556677 |
| 8 | `record_reply_draft` | Write the original text for review 99887766 once after approval |

The client checks exact arguments and compares the complete journal again after shutdown. The journal contains no calls for `change_price`, the initial approval request, either modified call or the replay. Use a fresh lab directory for each run.

After publishing, release CI runs this example from the tag with a fresh npm install. It saves the server journal and verification log under the `marketplace-quickstart-<tag>-<attempt>` artifact. When preparing a release, update both the Git tag and the npm version in the commands above.

See [gateway configuration and owner approvals](install-mcp.md) for your own host.
