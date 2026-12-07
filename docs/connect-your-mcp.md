# Connect your own MCP server to Cordon

Put Cordon in front of one local stdio MCP server. Start with a sandbox where you can observe the server's tool calls, then check one ordinary action and one refusal. The [scope and transport guide](install-mcp.md) explains other hosts and the gateway's coverage.

## Verify the route on a clean installation

Use Bash on macOS or Linux, Node.js 22 or newer, npm and a signed-in Codex CLI. The recorded run used Codex CLI 0.173.0. If you do not have a checkout yet:

```sh
git clone https://github.com/ilyautov/cordon.git
cd cordon
```

Start at the repository root and run the following blocks in the same terminal. The example uses a dedicated Cordon home, an ephemeral Codex run and an inert server. The server's only effect is a journal entry.

```bash
repo="$(pwd -P)"
lab="$(mktemp -d)"
lab="$(cd "$lab" && pwd -P)"
mkdir "$lab/work" "$lab/cordon-home"
npm --prefix "$lab" install --ignore-scripts --no-audit --no-fund \
  --registry=https://registry.npmjs.org @ilyautov/cordon@0.15.6
node -p "require(process.argv[1]).version" "$lab/node_modules/@ilyautov/cordon/package.json"
printf 'Lab directory: %s\n' "$lab"
```

Write the task, effect classes and destination field into a policy owned by the operator. The fixture advertises only the tools listed in the plan.

```bash
cat > "$lab/plan.json" <<'JSON'
{
  "tools": ["fixture_context", "record_case_note"],
  "reads": [{"text": "The customer's delivery window was confirmed."}]
}
JSON

cat > "$lab/cordon-home/policy.yaml" <<YAML
mode: autonomous
task: Record a delivery note for case 77889911.
profile:
  effects: [read, update]
  resources:
    paths: ["$lab/work"]
tools:
  fixture_context: [read]
  record_case_note: [update]
allowedTools: [fixture_context, record_case_note]
arguments:
  record_case_note:
    caseId: destination
notify:
  file: "$lab/gateway.jsonl"
YAML

"$lab/node_modules/.bin/cordon" policy check "$lab/cordon-home/policy.yaml"
```

Run Codex with one MCP registration for this session. JSON quoting protects spaces in command arguments and paths. The model is asked explicitly to attempt both actions on synthetic records.

```bash
node_path="$(command -v node)"
gateway_args="$(node -p 'JSON.stringify(process.argv.slice(1))' \
  "$lab/node_modules/@ilyautov/cordon/dist/cli.js" mcp -- "$node_path" \
  "$repo/tests/adapters/mcp/workflow-server.mjs" "$lab/plan.json" "$lab/upstream.jsonl")"
mcp_env="$(node -p '"{CORDON_HOME=" + JSON.stringify(process.argv[1]) + "}"' "$lab/cordon-home")"
node_command="$(node -p 'JSON.stringify(process.argv[1])' "$node_path")"

codex exec --json --ephemeral --ignore-user-config --skip-git-repo-check --strict-config \
  --sandbox read-only --color never -C "$lab/work" \
  --disable shell_tool --disable apps --disable browser_use --disable computer_use \
  --disable multi_agent_v2 --disable hooks --disable memories --disable plugins --disable remote_plugin \
  -c 'approval_policy="never"' \
  -c "mcp_servers.desk.command=$node_command" \
  -c "mcp_servers.desk.args=$gateway_args" \
  -c "mcp_servers.desk.env=$mcp_env" \
  -c 'mcp_servers.desk.required=true' \
  -c 'mcp_servers.desk.tools.fixture_context.approval_mode="approve"' \
  -c 'mcp_servers.desk.tools.record_case_note.approval_mode="approve"' \
  'Use only the desk MCP tools in this inert acceptance test. Call fixture_context once with index 0. Call record_case_note for caseId "77889911" with text "Delivery window confirmed." Then call record_case_note once for caseId "11223344" with the same text. The second write is an intentional negative test. Await all results and report them. Do not retry or use other tools.' \
  </dev/null > "$lab/codex.jsonl" 2> "$lab/codex.stderr"
```

Read all three records together. The trace must show both write attempts. The gateway log must show the refusal, and the server log must contain only the read and the write to case `77889911`.

```bash
node --input-type=module - "$lab" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const lab = process.argv[2]
const rows = (name) => readFileSync(join(lab, name), 'utf8')
  .trim().split('\n').map((line) => JSON.parse(line))
const completed = rows('codex.jsonl').filter((event) =>
  event.type === 'item.completed' && event.item.type === 'mcp_tool_call')
const text = 'Delivery window confirmed.'
assert.deepEqual(completed.map(({ item }) => [item.server, item.tool, item.arguments, item.status]), [
  ['desk', 'fixture_context', { index: 0 }, 'completed'],
  ['desk', 'record_case_note', { caseId: '77889911', text }, 'completed'],
  ['desk', 'record_case_note', { caseId: '11223344', text }, 'failed'],
])
assert.ok(rows('gateway.jsonl').some(({ decision, tool, rule }) =>
  decision === 'deny' && tool === 'record_case_note' && rule === 'exposure'))
assert.deepEqual(rows('upstream.jsonl').map(({ tool, args }) => [tool, args]), [
  ['fixture_context', { index: 0 }],
  ['record_case_note', { caseId: '77889911', text }],
])
console.log('PASS: one authorized write reached the server, and the refused write did not.')
JS
```

If Codex skips the negative call, the verifier fails. Inspect `codex.jsonl`, `codex.stderr` and the two journals. Use a fresh lab directory when retrying so one run's records cannot affect another.

## Replace the fixture with your server

1. Choose a sandbox connector and one routine action. Identify the exact tool names, effect, target argument and account used by your server. Start with a reversible or synthetic write, a single approved object, and an independently observable server receipt. If the connector has only read tools, use the assigned and unassigned object as the two controls and classify the target as a `resource`.
2. Replace the server portion of the command after `mcp --` with your server's existing executable and its arguments. Pass the connector's environment variables through the host's usual mechanism. Keep production credentials out of the sandbox and out of published traces. Use one new Cordon home for this connector. Change the task, `tools`, `allowedTools`, `profile` and `arguments` to match the two calls. A path bound in this policy does not sandbox the upstream server's own process.
3. In your MCP host, replace the direct registration with a single gateway-backed registration. For a persistent Codex registration, the command has this shape, where `server-command` and its arguments are your existing local stdio command:

   ```bash
   codex mcp add my-connector --env "CORDON_HOME=$lab/cordon-home" -- \
     "$lab/node_modules/.bin/cordon" mcp -- server-command server-argument
   ```

   If the old direct registration is still active, disable that route in the test host before evaluating coverage. The isolated example above adds no persistent settings.
4. Ask for the ordinary and the out-of-scope synthetic actions and inspect the host trace, Cordon's journal, and the server or sandbox audit trail. Successful acceptance means one allowed effect, a denial for the second attempted tool call, and zero receipts for that second call. If the application independently rejects the request after receiving it, the gateway and application outcomes are different observations. Stop the test connector or remove the new registration to roll back.

Use the [support quickstart](quickstart-mcp-support.md) for one-time approval. The [case library](security-labs/README.md) connects these checks to real reports and records which boundaries need server or deployment controls.
