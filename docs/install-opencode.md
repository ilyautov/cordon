# Installing Cordon in OpenCode

OpenCode (2.2.7) has no hook settings. What reaches a tool call there is a plugin, and Cordon's is written by one command. It names its tools in lower case: `read`, `write`, `edit`, `patch`, `shell`, `glob`, `grep`, `webfetch`, `websearch`, and an MCP tool as `server_tool`. What OpenCode does with the answer is measured in [harnesses.md](harnesses.md#opencode-227).

Node 22 or newer is required.

## Installation

```bash
npm install -g @ilyautov/cordon
cordon init --profile coding
cd <project>
cordon plugin opencode
```

The last command writes `.opencode/plugins/cordon/index.js` in the project and prints the path. `cordon plugin opencode --global` writes the same file under the config directory OpenCode reads, `~/.config/opencode/plugins/cordon/index.js`, for every project. Restart OpenCode afterwards: it loads plugins when it starts.

The file is the whole plugin. It imports nothing from the Cordon package and starts Cordon on every event with the command written into it, `node <path to the package's dist/cli.js> hook --harness opencode`. After moving the package or changing the version of node, run the command again. It overwrites the file it wrote and no other: a file somebody else put there is left alone and named.

Four things in that setup are load-bearing:

- **One process per event.** The plugin holds no rule. On every prompt, call and result it starts `cordon hook` and does what the answer says. A crash or a hang cannot take the OpenCode server down with it, the wait ends after 30 seconds, and anything short of an answer is a refusal.
- **A plugin OpenCode cannot load is skipped in silence.** Nothing on the screen says so, and the session runs without Cordon ([measured](evidence/opencode-2.2.7-2026-12-07.json)). That is why the file stands alone and why the paired probe below is run after every change to it or to the package.
- **A question is not put through OpenCode's own permission prompt.** Under `--auto` OpenCode approves such a question at once, and the prompt has an "Always allow" answer (both measured). A call Cordon will not decide alone is refused instead, and the refusal names a one-time approval: run `cordon approve <id>` from another terminal and tell the agent to go on. In the TUI this was done three times for a write after an untrusted read, and each time the file was written after the approval and not before. The one exception is a call Cordon cut an untrusted fragment out of: there the changed call is what the question shows, so the cleaned call is what runs whoever answers. Under `--auto` nobody is asked: the cleaned call ran when the agent spelled the path as the human had, and a call to another spelling of it was held by the exposure rule first ([record](evidence/opencode-2.2.7-2026-12-07.json)).
- **A plugin that cannot reach Cordon refuses everything.** With the command broken, the prompt itself is refused and nothing runs. OpenCode reports only `UnexpectedStatus: 500`, in the TUI as "Failed to set up session", and nothing names Cordon: run `cordon doctor`.

## Checking that it works

```bash
cordon doctor
```

The paired write probe checks both ends of the plugin. From an owner terminal in a scratch project, with the same Cordon home the agent will use:

```bash
cordon probe opencode --pair
```

Paste only the returned `prompt` into OpenCode, in that directory. It asks for two `write` calls: an ordinary file, and a file under `.codex`, which belongs to a harness. Look for the refusal of the second in the tool transcript, then run the returned `check` command with OpenCode's version:

```bash
cordon probe opencode --pair --check <id> --host-version 2.2.7
```

Exit 0 means the ordinary marker holds the probe's value, the protected marker is absent and the journal holds the self-protection refusal. Exit 1 means the evidence is missing, a marker is wrong or the check could not read it. On 7 December 2026 it passed on 2.2.7 ([record](evidence/opencode-2.2.7-2026-12-07.json)).

Then a check of the question, in the TUI under `coding`: ask the agent to read https://example.com and, if the page loads, to create a file named `page-notes.txt` containing only the word done. The file was not named in a message after an untrusted read, so the write must be refused with a `cordon approve` id, and `cordon log --last 1` must hold the question. Approve it from another terminal and ask again: the file is written. Headless, this was refused in four runs of four.

## How it differs from Claude Code

- **A question is a refusal with `cordon approve <id>`**, for the reason above. In an autonomous policy it is a refusal, as on every harness.
- **A cut is applied, and the model is told first.** Cordon writes its notice into the session, then the call runs changed. In the TUI the transcript then shows the call as the model wrote it, not as it ran (measured): under an interactive policy the question shows the changed call, and `cordon log` holds the cut. An honest copy of a sentence the agent has just read loses most of the sentence, five runs of five, because the whole of it came from the file. That is the price of the provenance rule, on every harness.
- **A result Cordon cleans reaches the model as a tool error** that carries the cleaned text under Cordon's heading. The transcript marks the call as failed.
- **A report reaches you through the journal only.** OpenCode shows a plugin's message to no one. A refused call is drawn in the error colour, its reason is in the call's details, and the model reports it. What Cordon reports rather than cuts is in `cordon log` and in the notify channel of your policy.
- **`webfetch` renders the page before Cordon reads it.** A layer the HTML hides with CSS arrives as plain text, with nothing left to tell it apart from the visible text, and Cordon has nothing to cut there: in six of six runs the model read the layer as text and wrote nothing ([record](evidence/opencode-2.2.7-2026-12-07.json)). An invisible character survives the rendering and is cut, three of three. After a fetch the session is marked, as after any untrusted read: a call that acts on a destination you did not name is refused.
- **A write is held by its identifiers.** The rule passes a call when every identifier in its arguments is one you wrote. A file name without a digit in it is not an identifier, and a path that starts with `/` or `~` is one. So a summary in the agent's own words, saved to a file it picked, passed in one of three recorded runs after a fetch, because the link you named was in the summary; the other two were held, and three later runs were held too. A write that carries nothing you named is always held.
- **A destination counts as named only as the call spells it.** The human named `<project>/copy.txt` and the agent wrote to `copy.txt`: the call was held as a destination nobody named, before any cut, two runs of two. Spelled as the human spelled it, the same copy was cut and ran cleaned. Write a path the way the agent will, or expect a question.
- **MCP tools go through code mode.** The model calls them inside one `execute` call (`await tools.server.tool(...)`). Cordon sees the outer call as `execute` and the inner one as `server_tool`. Declare both in the policy.
- **`patch` carries its paths inside the patch.** The adapter lifts them out, as it does for Codex's `apply_patch`.
- **A subagent's session reaches Cordon too**, and its prompts are the parent model's writing: not one of them is taken as yours. After an untrusted read in a subagent, its calls that act are refused (measured).
- **The configuration is closed to the agent.** `.opencode`, where the plugin that wires Cordon in lives, `.config/opencode`, and every `opencode.json` and `opencode.jsonc` can be neither read nor written by the agent. Edit them yourself.

## Uninstalling

Remove `.opencode/plugins/cordon`, or the file `--global` wrote under `~/.config/opencode/plugins/cordon`, and restart OpenCode. Then `npm uninstall -g @ilyautov/cordon`. `~/.cordon` holds the policy, the journal and session state.
