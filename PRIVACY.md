# Privacy

Cordon scans content and makes policy decisions on your machine without a model call. Cordon has no telemetry or account. The optional HTTP gateway connects to the MCP endpoint in your host configuration.

This is the short form of the policy, published for the plugin directory. [PRIVACY_POLICY.md](PRIVACY_POLICY.md) carries the same table and explains each file.

## What it reads

What the harness hands its hooks: your messages to the agent, the arguments of each tool call, the results the tools return, and the text of the agent's answer. Any of these can contain personal data (names, email addresses, file contents), because they are whatever you and your tools put in them.

## What it stores, where, and for how long

Everything is written under Cordon's home directory, `~/.cordon` (or `CORDON_HOME`), except the decision journal, which goes wherever your policy's `notify.file` points (the policies `cordon init` writes put it at `~/.cordon/events.jsonl`), and the plugin `cordon plugin opencode` writes for OpenCode, the last row of the table, which holds Cordon's own code and nothing of your sessions.

| What | Where | How long it lives |
|---|---|---|
| Your policy | `~/.cordon/policy.yaml` | until you delete it. The hooks only read it; `cordon init` creates it and `cordon policy apply` replaces it when you ask |
| Decision journal, only when `notify.file` is set: for each decision its time, the tool, the decision, the rule, the reason and the source it names, and the hash of the policy in force. On an owner's command, also the operating system account that ran it and any name given with `--as` | the path in `notify.file` | until you delete it; moved to `<file>.1` at 50 MB, replacing the previous one |
| Session state: hashes and fragments of what was read and where it came from, and the links, names and words of your own messages that exempt a call | `~/.cordon/sessions/` | a day after the session's last event |
| Text of the answer being displayed | `~/.cordon/drafts/` | an hour after the last delta |
| One-time approval requests of the MCP gateway and of the LangChain middleware: the tool, the arguments of the call and the refusal's reason | `~/.cordon/approvals/` | void after an hour, deleted by the next sweep |
| MCP pins and pending declaration changes: the server command or endpoint URL, and the name, description and schema of each tool | `~/.cordon/mcp-pins/` | until reset or superseded |
| Calls counted against a budget of your policy: one empty file per call, its time in the name | `~/.cordon/budgets/` | the window of that budget, a minute, an hour or a day; removed when the effect is counted again |
| Memory files written after untrusted content was read: the path or tool name, the source label, the session and the time. Not what was written | `~/.cordon/memory/` | thirty days, or until you trust it |
| The mark of the last sweep: an empty file, only its modification time matters | `~/.cordon/last-sweep` | rewritten by each sweep, never removed |
| The plugin that `cordon plugin opencode` writes for OpenCode: Cordon's built hook and the paths it is started by. Nothing of your sessions | `.opencode/plugins/cordon/index.js` in the project, or `~/.config/opencode/plugins/cordon/index.js` with `--global` | until you delete it; written again by each run of the command |

Expired files are deleted automatically on your next message, at most once an hour. Deleting `~/.cordon` removes everything Cordon has kept, except a journal you placed elsewhere.

## What it shares

Hooks return their decisions to the local harness. When you configure `cordon mcp --url URL`, the selected endpoint receives MCP handshake and discovery messages, permitted tool names and arguments, and session traffic. The endpoint operator controls retention of what it receives. [HTTP configuration](docs/install-mcp.md#remote-streamable-http-endpoints)

The opt-in [local pull request review](docs/pr-review-workflow.md) does not stay on the machine. It runs a local Codex session on the title, the body and the diff of a pull request, so that text reaches the model provider of that agent, and it reads GitHub through your own `gh` session.

## Contact

Questions and reports: [github.com/ilyautov/cordon/issues](https://github.com/ilyautov/cordon/issues), or ilyautov@gmail.com.
