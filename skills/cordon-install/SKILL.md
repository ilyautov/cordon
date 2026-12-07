---
name: cordon-install
description: "Install Cordon, a deterministic layer between untrusted content and agent actions, and verify that the harness actually calls it. Cordon strips the hidden layer from what the agent reads, remembers where data came from, and refuses calls outside the effect classes the user's own instruction allows. No model call on the hot path. Use when someone asks to protect an agent from prompt injection, to check whether a hook is really firing, or to install Cordon. Triggers: «install cordon», «поставь cordon», «защити агента от prompt injection», «prompt injection protection», «скрытые инструкции в тексте», «agent reads untrusted content», «cordon doctor», «проверь что хук срабатывает»."
---

# Installing Cordon

Cordon stands between untrusted text and what the agent does with it. It ships
as a Claude Code plugin bound to four harness events: the user's message, a tool
call, a tool result, the display of the answer. The same file is a Gemini CLI
extension; as an npm package it serves Codex CLI, Kimi Code, DeepSeek Harness, ZCode and OpenCode,
and `cordon mcp` puts it in front of an MCP server. The host guides are linked from the README:
https://github.com/ilyautov/cordon#installation.

Node 22 or newer, on Linux or macOS. Windows is not tested. No keys, no tokens,
no network access: there are no network requests and no model calls on the hot
path.

## Install

```
/plugin marketplace add ilyautov/cordon
/plugin install cordon@cordon
```

No build step. `plugin/dist/cli.js` ships ready to run, because an installed
plugin has neither `node_modules` nor `package.json` beside it, and a file with
external imports would crash `node` on the first event. The harness reads a
crashed hook as «pass», so the defence would switch off silently.

## Verify, and do not confuse the two questions

`/hooks` answers «is it registered». It does not answer «does it work».

`cordon doctor` answers the second one: it reads the effective policy, runs a
built-in attack sample through the whole path, and names the dangerous parts of
the configuration. The plugin path carries the marketplace name and the version,
so it changes on every update. Ask the harness instead of hard-coding it:

```bash
CORDON=$(node -e "
  const p = require(process.env.HOME + '/.claude/plugins/installed_plugins.json')
  const key = Object.keys(p.plugins).find(k => k.startsWith('cordon@'))
  if (!key) { console.error('plugin is not installed'); process.exit(1) }
  console.log(p.plugins[key][0].installPath + '/dist/cli.js')
")
node "$CORDON" doctor
```

`self-check: ok` means the hidden layer is stripped, a call outside the
certificate is refused, and a call inside it goes through. A hook that is never
called looks, from outside, exactly like a hook that had no reason to fire.

## What to tell the user honestly

Say how far this has been proven, and do not round it up. Cordon decides the
same way in every harness; what happens to its answer next is the harness's. A
field a harness ignores is a decision that silently did not happen, so the
repository keeps a table filled from live runs, and a cell that could not be
measured says so. Before you promise a result on a harness or on a host version,
read it. What each harness does with a decision:
https://github.com/ilyautov/cordon/blob/main/docs/harnesses.md. The host
versions a live run was recorded on:
https://github.com/ilyautov/cordon/blob/main/docs/compatibility.md. A version
that is not there has no recorded run. One caution belongs here as well: no live
run of the Gemini CLI extension is recorded.

Cordon is not a sandbox, and it does not judge visible text. The whole list of
what it does not do is in the README under "What this is NOT":
https://github.com/ilyautov/cordon#what-this-is-not.

The price of the data axis is friction: after reading untrusted content, a
consequential call waits until the user names its destination in their own
message. On the adversarial battery this cuts attack success from 56% to 10%:
the same attacks, with the rule switched off and on. The rule switches off with
`exposure: false` in the policy, and `cordon doctor` says out loud when it is
off.

## What Cordon keeps on disk

The policy in `~/.cordon/policy.yaml`. Under the same home, each with its own
lifetime: session state (a day), the text of the answer being displayed (an
hour), one-time approval requests (an hour), MCP pins, budget counts and the
memory ledger (thirty days). The decision journal goes to the path from
`notify.file`, and nothing is written to it unless the policy names one. What
each file holds and how long it lives is one table:
https://github.com/ilyautov/cordon/blob/main/PRIVACY_POLICY.md.

## Nearby

[github.com/ilyautov](https://github.com/ilyautov), lab
[AI Frontier](https://aifrontier.tech).
