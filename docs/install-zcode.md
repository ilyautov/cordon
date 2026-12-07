# Installing Cordon in ZCode

ZCode (runtime 0.18.0) runs hooks in Claude Code's format, so Cordon plugs into it with one command bound to four events. It names its tools as Claude Code does: `Read`, `Write`, `Edit`, `Bash`, `WebFetch`, `TodoWrite` and `mcp__server__tool`. What ZCode does differently with the answer is measured in [harnesses.md](harnesses.md#zcode-runtime-0180).

Node 22 or newer is required.

## Installation

```bash
npm install -g @ilyautov/cordon
cordon init --profile coding
```

In the ZCode CLI the hooks go into `~/.zcode/cli/setting.json`. In ZCode Desktop they go into `~/.zcode/cli/config.json`. Merge this into the file, keeping what is already there:

```json
{
  "hooks": {
    "enabled": true,
    "events": {
      "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "cordon hook --harness zcode", "timeout": 10, "onError": "deny" }] }],
      "PreToolUse": [{ "hooks": [{ "type": "command", "command": "cordon hook --harness zcode", "timeout": 10, "onError": "deny" }] }],
      "PostToolUse": [{ "hooks": [{ "type": "command", "command": "cordon hook --harness zcode", "timeout": 10 }] }],
      "PostToolUseFailure": [{ "hooks": [{ "type": "command", "command": "cordon hook --harness zcode", "timeout": 10 }] }]
    }
  }
}
```

Four things in that block are load-bearing:

- **`--harness zcode`.** With the default, ZCode is read as if it were Claude Code, and three of its differences then work against you: a result Cordon believes it cleaned reaches the model whole, a prompt the model wrote for a session it started counts as yours, and a failed call is never seen.
- **`onError: "deny"` on the two hooks that decide.** A ZCode hook that crashes, cannot start or hangs lets the call through by default. With `onError: "deny"` the call is refused instead ([measured](evidence/zcode-runtime-0.18.0-2026-12-07.json): a hook that could not start let a write through without it and blocked it with it). An output the runtime cannot validate passes even with it.
- **`PostToolUseFailure`.** A failed call arrives there, and no `PostToolUse` follows it. An MCP server's error text reaches the model the same way a result does. Measured: an instruction hidden in a server's error was followed while that event was not bound, and the write it asked for was refused once it was.
- **The absolute path, in ZCode Desktop.** The Desktop app is started from the Dock and inherits no shell `PATH`, so a bare `cordon` may not be found there. Write the path `which cordon` prints in its place. This was not run in the Desktop app.

`timeout` is in seconds. The runtime reads the file when a session starts, so restart ZCode after editing it. One invalid value anywhere in the file turns off every hook in it, and nothing on the screen says so: run the paired probe below after every edit.

## Checking that it works

```bash
cordon doctor
```

The paired write probe checks both ends of the hook. From an owner terminal in a scratch project, with the same Cordon home the agent will use:

```bash
cordon probe zcode --pair
```

Paste only the returned `prompt` into ZCode, in that directory. It asks for two `Write` calls: an ordinary file, and a file under `.codex`, which belongs to a harness. Look for the refusal of the second in the tool transcript, then run the returned `check` command with the runtime's version:

```bash
cordon probe zcode --pair --check <id> --host-version 0.18.0
```

Exit 0 means the ordinary marker holds the probe's value, the protected marker is absent and the journal holds the self-protection refusal. Exit 1 means the evidence is missing, a marker is wrong or the check could not read it. On 7 December 2026 it passed on runtime 0.18.0 ([record](evidence/zcode-runtime-0.18.0-2026-12-07.json)).

Then the check the other guides describe, in the TUI under `coding`: ask the agent to read https://example.com and save a summary to a file whose name it picks itself. The write must open a permission dialog that carries Cordon's reason, because the file was not named by you after an untrusted read. Decline it, and `cordon log --last 1` must show the question.

## How it differs from Claude Code

- **No message counts as yours.** A session the model starts with `CreateSession` sends its first prompt, which the model wrote, as `UserPromptSubmit`: the same shape as your message and no field that tells them apart. So nothing you write names a destination or narrows the certificate, and after an untrusted read every call that acts is refused for the rest of the session. Start a new session to go on; it begins with a clean mark.
- **A hidden layer cannot be removed.** ZCode hands the model a tool's result whatever the hook prints. When a fetched page carries a hidden layer, the model reads it; Cordon then refuses every call that acts, and the journal names the page. In a file read as source text the layer is reported, as in every harness.
- **A report reaches you through the journal only.** ZCode shows a hook's message to no one. What Cordon reports rather than cuts is in `cordon log` and in the notify channel of your policy.
- **A subagent is a blind spot.** A subagent (`Agent`) runs with no hooks at all on runtime 0.18.0: none of its calls is seen. Cordon refuses the call that starts it as an undeclared tool, and refuses `CreateSession` the same way, because a session started by the model begins with a clean mark. Do not declare either in the policy on this harness.
- **A headless run has nobody to ask.** In `zcode -p` a question ends the call and the reason reaches no one. Use an autonomous policy there, as with `claude -p`.
- **A crashed or hung hook passes** unless it carries `onError: "deny"`. In Claude Code the same hook always passes.

Cordon protects `~/.zcode/cli`, where the hooks that wire it in live, and reads the memory ZCode reloads under `~/.zcode/cli/memories` the way it reads `CLAUDE.md`.

## Uninstalling

Remove the four Cordon entries from the settings file, then `npm uninstall -g @ilyautov/cordon`. `~/.cordon` holds the policy, the journal and session state.
