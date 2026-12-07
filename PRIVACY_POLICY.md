# Privacy

Cordon stands between untrusted text and your agent's actions. To do that it has to remember what it read. This page says exactly what it remembers, where it lies, how long it stays and who else can see it. Every claim here is checkable by reading the source, and the paths are given so you can check.

[PRIVACY.md](PRIVACY.md) is the short form of this page, published for the plugin directory. The two carry one table, and a test holds them to each other and to the source; the rest of this page explains the table.

## Network traffic

Policy checks, content scanning and provenance tracking run locally. Cordon has no telemetry, crash reporting or account.

With `cordon mcp --url URL`, the gateway sends MCP traffic to the configured endpoint. This includes client information, discovery and lifecycle messages, allowed tool names and arguments, and any session ID the endpoint assigns. The endpoint operator sees the connection and determines how long it retains the requests. The gateway returns observed results to the local host. [HTTP configuration and supported transports](docs/install-mcp.md#remote-streamable-http-endpoints)

The opt-in [local pull request review](docs/pr-review-workflow.md) is outside all of this. It runs a Codex session on the title, the body and the diff of a pull request, so that text reaches the model provider of that agent, and it reads GitHub through the local `gh` session. Its receipts go to a directory you name, not into Cordon's home.

## What is written to disk

Everything lives under `~/.cordon`, or under `$CORDON_HOME` if you set it. Nothing is written outside that directory except the journal, whose path you choose yourself, and the plugin `cordon plugin opencode` writes for OpenCode, the last row of the table. The plugin is Cordon's own code, with the paths it is started by, and nothing of your sessions.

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

The directories that hold pieces of what was read (`sessions`, `drafts`, `approvals`, `memory`, `budgets`) are created with mode `0700`, the files inside them with `0600`. That is deliberate rather than decorative. `cordon doctor --self-check` runs its sample in a temporary directory of its own and leaves your home alone.

### What "pieces of what was read" means

The provenance store is how Cordon knows that an argument to a tool call came out of a web page rather than out of your instruction. To do that it keeps, per source:

* **atoms** taken from the text: links, file paths, e-mail addresses, and alphanumeric identifiers of eight characters or more that contain at least one digit;
* **hashes of 32-character windows** of the text, taken every 8 characters, so that a verbatim fragment can be recognized later.

The atoms are stored as they appeared in the text. If a page you read contained an e-mail address or an order number, that address or number is in the file. The window hashes are not reversible into the text, but they do confirm a fragment you already have.

The draft file is different and blunter: it holds the answer text itself, in the clear, because the footer has to compare the finished answer against the sources word by word.

A session's state is not one file. Every hook is a separate process and a harness runs its hooks in parallel, so each process writes a piece of its own, and the state of a session is every piece of it on disk, read together.

### What an approval request holds

The MCP gateway and the LangChain middleware have nobody to ask in the middle of a call. A call that waits for the owner is written to `approvals/` as a request: the tool, the refusal's reason and the arguments of the call. All of the arguments, because the owner approves what they can read. A terminal listing cuts them at 4000 characters; the file does not, and a request longer than that is not approved until the owner says they read the file. The arguments can hold anything a tool call can hold, so treat the directory as you treat the conversation. A request is void after an hour, and the next sweep deletes its files.

### What a budget counts

When the policy sets a budget, each counted call leaves one empty file in `budgets/`, named from the time of the call and random bytes. The file says when and never what: no tool, no arguments. It goes once its window has passed and the effect is counted again.

### What the memory ledger holds

A write into memory by a session that had read untrusted content leaves one entry in `memory/`: the path that was written, or the tool name for a store without a path, the label of the source that was read, the session and the time. Not what was written. Keeping the text would mean keeping untrusted text for a month, and the next session answers to the fact of the write, not to its content. An entry counts for thirty days. Its file goes at the next memory write, or at once when a message of your own says `cordon: trust memory`.

### What is in the journal

Per line: the timestamp, the decision (`allow`, `deny`, `notice`, or the record of an owner's act), the name of the tool, the rule and the reason in words, the label of the source that caused it when one is known, and the hash of the policy in force. The arguments of the call are not written as they were: a reason can name the path, the tool or the fragment of a command that the decision is about. The content that triggered the decision is not written.

On an owner's command, such as `cordon approve` or `cordon mcp approve-change`, the line also carries the operating system account that ran it, and a name given with `--as` as a claim rather than as a proof.

The journal exists because autonomous mode is only half done without it: a call blocked at three in the morning that nobody was told about is, to the owner, indistinguishable from a call that never happened. It is off by default; you turn it on by naming a file in `notify.file`. At 50 MB it is renamed to `<file>.1`, replacing the previous one: an autonomous agent writes it for weeks, and whatever tails the file follows a rename.

### The file names

A session file is named from the session identifier the harness gives Cordon, stripped to letters, digits, `_` and `-`, cut to 64 characters, plus the first 16 hex characters of its SHA-256, and then the piece of the process that wrote it. The identifier comes from the harness and not from you; Cordon neither invents nor stores anything about your person. A memory entry and a budget count are named from their time and random bytes.

## What Cordon reads

Hooks read the event from the harness, including tool names, arguments, results, prompts and answer fragments. The MCP gateway also reads declarations and responses from the configured upstream server. The hooks open no file of yours: what a file holds reaches Cordon as the harness hands it, in the tool result. The owner's commands are the exception, and there you name the target yourself: `cordon scan <file>`, and `cordon audit`, which reads the agent instruction files and the MCP and hook configuration of a project.

## Deleting everything

```bash
rm -rf ~/.cordon
```

If you set a journal path outside `~/.cordon`, delete that file too, and the `.1` beside it. An HTTP endpoint may retain requests it received according to its own policy.

## What this page does not cover

Cordon is a layer inside somebody else's harness. What Claude Code, Gemini CLI or a model vendor does with your prompts and the tool results is their policy, not this one. Cordon does not reduce what they receive and does not intercept their traffic; it changes only what the model is shown, and it changes it on your machine before the harness sends it on.

Questions about this page: open an issue. Something you would rather not write in public: the **Security** tab, **Report a vulnerability**, as described in [SECURITY.md](SECURITY.md).
