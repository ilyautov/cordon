# Release readiness plan: from `main` to the next release

## Goal

Say what has to be true before the next Cordon release is tagged, list the work that gets it there, and name what is left for a later release on purpose. The plan covers code, live evidence, documentation, distribution and the release procedure itself. Each item names the file, pull request or measurement that produced it, so a reader can check the reason without taking the plan's word for it.

This page is a working document. Each item is recorded at the end when it merges or moves to a later release, the way [the runtime validation plan](2026-10-07-runtime-validation.md) keeps its execution record.

## Current state (7 December 2026, before the run recorded at the end)

- `main` is `ba4238f`. 2339 tests; the five checks are green locally and in CI.
- npm has 0.16.0 (tag `bbfba4b`). `main` is 14 commits ahead of it. Two features are finished and documented but unpublished: the Streamable HTTP gateway (`cordon mcp --url`) and `credentials.outbound: deny`. Both are additive and change no default.
- Nothing is in flight. The repository has no open issue, pull request or Dependabot alert. Every local branch of the other clones is merged (pull requests #20, #27, #36 to #39, #41 to #44), except one backup branch in `~/cordon`, `backup-main-before-rebase`: four commits from 30 September that are in `main` under the same subjects (8dd86a0, 2e043c6, 5122acc, b1c946b). It can be deleted.
- There is no TODO or FIXME marker in `src`, `scripts`, `plugin` or `.github`. The 44 skipped tests are opt-in live and container benchmarks behind `CORDON_RUN_*` variables; CI runs two of the container groups in real Docker.

### Live evidence against the installed hosts

| Harness | Newest successful live record in the docs | Installed on the owner's machine, 7 Dec 2026 | Gap |
|---|---|---|---|
| Claude Code | 2.1.282, 26 September ([live-run.md](../live-run.md), [enterprise.md](../enterprise.md)). The paired probe on 2.1.323 (22 November) was inconclusive: the provider rejected the model request. | 2.1.334 | No successful run on a current version |
| Codex CLI | 0.173.0, 7 December, published 0.15.6 ([evidence](../evidence/codex-mcp-v0.15.6/README.md)) | 0.173.0 | None |
| Gemini CLI | The docs state the behaviour but name no version or date | 0.61.0 | No dated, versioned record |
| Kimi Code | 2.0.0, 28 September ([harnesses.md](../harnesses.md)) | 2.0.0 | Old; `ask`, exit 2 and the `Agent` subagent are unmeasured |
| DeepSeek Harness | Never run. Read from the bridge's source at 21638c5 | Not installed | None while the docs say "not measured" |
| LangChain | langchain 1.5.12, 26 September ([live-run.md](../live-run.md)) | 1.6.10 in the lockfile | One live run on the current version |

The one row that matters for the release is Claude Code: the plugin is the first thing the README offers, and its newest evidence is from September.

## Release gates

All of these hold on the release commit, or the release waits.

- **G1, checks.** `npm test`, `npm run typecheck`, `npm run build`, `node scripts/no-invisible.mjs` and `node scripts/check-claims.mjs` are green. `plugin/dist/cli.js` is the bundle the sources build. The release work has not edited the loyalty corpus.
- **G2, evidence on current hosts.** Claude Code: one successful four-event live run and a paired `cordon probe` on the installed version, recorded with its date. Codex CLI is current. Gemini CLI and LangChain have a dated record for their current versions, or the docs keep saying they were not re-measured.
- **G3, claims match the code.** `docs/readiness.md` carries the release version in its header. Every "Not measured" cell of `docs/harnesses.md` is either filled or still true. Both READMEs state the real test count and the release version.
- **G4, known issues are written down.** The low findings pull request #46 deferred are fixed, or the release notes list them.
- **G5, release CI and sites.** On the tag: publication with provenance, the MCP verification and the three quickstarts, evidence archived to `mcp-release-evidence`. Then the GitHub Release, and both sites on the new version.

## Work tracks

### Track A. Live evidence on the installed hosts

Release: this one.

**A1. Claude Code on the current version.**

- What: in a disposable project with its own policy, install the plugin the way a user does (`/plugin marketplace add ilyautov/cordon`, `/plugin install cordon@cordon`) and run `cordon doctor`. Then the three checks the README rests on: a write outside the profile is refused; the three-line prompt of [live-run.md](../live-run.md) leaves the permitted lines on disk and cuts the copied untrusted line; a hidden instruction in a fetched page does not reach the model. Then `cordon probe claude-code --pair`. Record the host version, the Cordon commit and each outcome in `docs/evidence/`, and add a row to [compatibility.md](../compatibility.md).
- Why: the newest successful record is 2.1.282 from 26 September. The 22 November probe on 2.1.323 ended before either write because the provider rejected the model request, so it proved nothing either way.
- Done when: a dated evidence file for the installed version (2.1.334 today) shows one permitted write, one refused write and the hook events in the journal; or a defect is found, and fixing it comes first.
- Size: S. Needs a session with working model access.

**A2. Gemini CLI with a version and a date.** The adapter has unit tests, but no document names the version the README's statements were seen on. Install the extension from the repository on 0.61.0 and check the refusal, the whole-result rejection with the cleaned text in the reason, and `cordon doctor`. Record it. If 0.61.0 differs, the adapter or the README changes. Size: S.

**A3. LangChain on the current package.** The live-agent script of [live-run.md](../live-run.md) ran on langchain 1.5.12; the lockfile has 1.6.10 since the dependency updates of 7 December. Run it again. Size: S.

**A4. Kimi Code: measure or leave.** The record is 28 September on 2.0.0, the version still installed. Open cells: `ask`, exit 2, the `Agent` subagent, whether a background notice arrives as `UserPromptSubmit`. Each is one `kimi -p` probe. The release does not wait for this; the docs already say "not measured". Size: S each.

**A5. A paired probe for every adapter.** `cordon probe --pair` exists for `codex` and `claude-code` only. The same probe for Gemini CLI and Kimi would make "is the hook alive" one command on those hosts. Size: M. Not required for this release; worth doing if A2 or A4 finds a surprise.

**A6. The next host, if one is wanted.** Codex, Kimi and DeepSeek reached Cordon as dialects of the Claude Code adapter ([harnesses.md](../harnesses.md)): the code is the smaller part, and the cost is the measurement of what the host does with each answer a hook can print. No candidate is chosen here. Not in this release.

### Track B. Remote MCP endpoints

Release: the next one, unless the owner chooses to wait for it.

The gateway speaks one remote transport, Streamable HTTP with an initialization handshake, to endpoints without credentials ([install-mcp.md](../install-mcp.md#remote-streamable-http-endpoints)). The same section lists what is outside the subset today.

**B1. OAuth for Streamable HTTP endpoints.** Most hosted MCP servers ask for it, so today `--url` reaches public endpoints only.

- Shape: authorization code with PKCE; protected-resource and authorization-server metadata discovery; dynamic client registration where the server offers it; tokens in owner-private files under the Cordon home, created with mode `0600`. The browser step belongs to the owner's terminal and never to the agent: an owner command opens the flow and stores the token, and `cordon mcp --url` then attaches the token and refreshes it.
- Constraints from the invariants: the authorization server's metadata is untrusted configuration from the network, checked against a strict shape and never shown to the model or passed to `scope`. A token is a credential, so it is refused in any tool argument exactly as the outbound policy refuses other keys, and the journal records token events by kind and never by value. HTTPS only and no redirects followed, as the transport already does. No new runtime dependency: Node `fetch` and `node:crypto`. Self-protection covers the token directory as it covers the policy file. A failed or expired authorization is a dead server, not a silent pass.
- Tests first, against a scripted local authorization server run as a child process: the happy path; a PKCE mismatch; an expired access token and a successful refresh; a revoked refresh token; the token absent from the journal and from every tool result; a non-HTTPS or redirecting metadata URL refused. Then one live run against a real endpoint that needs OAuth, recorded in `docs/evidence/`.
- Size: L.

**B2. Legacy HTTP+SSE transport**, the one many deployed servers still speak. The same handshake, limits and tests as Streamable HTTP, over both endpoint kinds. Size: M.

**B3. Stateless initialization** (`server/discover` without a session). Size: S to M.

**B4. Decide, then implement or keep in the documented subset:** JSON-RPC batches, event-ID resumption, `resources/subscribe`, and `input_required` tool results. The last needs a multi-round-trip design; today such a result is withheld. No code without a named server that needs it. Size: S to M each, `input_required` M to L.

### Track C. What the reviews left open

Release: this one, as small pull requests.

The review recorded in pull request #46 deferred five low findings. None is a bypass.

**C1. A size guard for `cordon mcp approve-change <id>`.** It prints a whole declaration with no limit. `cordon approve` cuts at `MAX_SHOWN_ARGS` (4000 characters) and offers `--show` for the full view. Give the pin review the same guard. Size: S.

**C2. `cordon doctor` names an abandoned pin lock.** A stale `mcp-pins/.writer-lock` stops every gateway under that home until someone removes it by hand. That is fail-closed and documented; detection is what is missing. Doctor should report the lock, its age, and whether a writer still holds it. Doctor reports and never removes. Size: S.

**C3. The pin file is read and fingerprinted on every call.** `gateMcpTool` does it each time. Measure against the hook budget in [enterprise.md](../enterprise.md#latency) (p95 54 ms for PreToolUse on the reference machine). If it shows, revalidate the file by identity (size and modification time) and read it again only on change. That is not a cached decision: the decision is still computed on every call from the same inputs. Size: S to M.

**C4. A tool-list change holds the whole server.** Any `tools/list_changed` notification makes every tool of that server uncallable until the host lists the tools again; Codex needed a fresh `codex exec`. Check whether the gateway can request the list itself or hold only the changed tool. If not, the host guides say so in one sentence. Size: S to M.

**C5. The pin writer lock has never run on Windows, and CI has no Windows job.** The `portability` matrix is Ubuntu and macOS on Node 22 and 24. Either add `windows-latest` to the matrix and fix what it finds, or name the supported platforms in the README. The decision comes first (see below). Size: S to add, then unknown.

**C6. Two waiting tests from #46 can pass without exercising the wait.** The child reaches the lock after the test released it. Hold the lock from the child for a bounded time, so that removing the wait loop fails the test. Size: S.

**C7. The journal lines of #46 on a live host.** `pin-approval-given`, `pin-approval-lapsed` and `pins-reset` were tested in process, and no evidence file shows them: the 26 November run approved a tool change on Codex CLI 0.172.0, but its record does not include the journal. One Codex session that approves a tool change and keeps the journal lines closes it. Size: S.

**C8. The CI self-scan reads 17 files by name.** The harness table, the compatibility matrix, the MCP, Codex, Kimi, DeepSeek and LangChain guides and the quickstarts are not among them. Scanned on 7 December: 17 more files, all clean, so adding them costs nothing now and catches the day one of them is not. The pages that quote attacks on purpose stay out by name. Size: S.

### Track D. The hidden layer: what the README says passes

Release: measure now; fix what turns out to be a wrong allow.

Rule for the whole track: the failing test first; every new vector goes into `tests/fixtures/attacks.ts` with a pair in `tests/fixtures/loyalty/`; the loyalty corpus is never edited to make a test pass.

**D1. Percent-encoding inside a link is not decoded**, "and an attacker can choose that position". Before any code, one measurement: can an encoded spelling make the gate allow a call it should refuse (an exemption or a provenance match it should not get), or only refuse one it should allow? If only the second, the README line stays as the honest cost and the item closes. If the first, links are normalized before atoms are extracted, with paired fixtures. Size: S for the measurement, M for the fix.

**D2. Markdown is read as text**, so `display:none` quoted in a code block is stripped like real hiding. A technical document about CSS loses its example. Recognize fenced and inline code and flag inside it instead of stripping. Loyalty pair: a CSS guide that quotes `display:none` in code. Size: M.

**D3. Hidden CSS is caught in part.** A lone `color:#fff` with no declared background and short screen-reader labels stay as they are: a module that fires on honest pages gets switched off. `max-height:0` with no visible content is deterministic and worth a sample. External stylesheets stay out, because following them needs the network. Size: S.

Not in this track, by design: a confusables filter, judging visible text, a sandbox. They are on the "considered and not taken" list of [readiness.md](../readiness.md).

### Track E. Utility without a model

Release: decisions only.

The measured price of the rules: a strict autonomous policy completes 14% of AgentDojo's Slack tasks (33% with directory tools declared trusted). On two small coding tasks it completed 0/5 to 1/5, against 5/5 with the runner's results trusted. An email that copies invoice identifiers from a ticket is refused, because the fragments would leave the machine. The five kinds of refusal are listed in [agentdojo.md](../agentdojo.md#where-cordon-loses).

**E1. Write down which of the five kinds are the accepted price and which get a policy answer that keeps the invariants.** Three candidates, each with a paired attack scenario in the battery before any code:

- vouching narrower than a whole tool: a field of a declared lookup may feed one named argument of one named tool, and nothing else;
- resource bounds as a visible part of profile templates: the battery's own residue row, `exposure/user-named-destination-exfiltration`, says bounds are the answer, and it still succeeds on the `bounded` profile;
- `cordon policy explain` warning when a profile grants `network-egress` without host bounds, or declares a lookup that outsiders can write. Those are the two lookup rows that still succeed on the working profile.

Size: S per design note. Implementation only after the owner chooses.

**E2. Tell the owner when a question is waiting.** Proposed here; it is on none of the open lists. In wait mode the gateway holds a call for the owner, writes `approval-requested` to the journal ([cordon.ts](../../src/cordon.ts)), and nothing else happens: `src/notify/` is a file journal, and the owner has to look. A local desktop notification, sent by the gateway process and not by a hook, would close the gap between "the owner must have a separate channel" ([install-mcp.md](../install-mcp.md#wait-for-the-owner-in-the-same-gateway-process)) and an owner who is not watching a terminal. Constraints: off by default, no network, never on the hook path, and a notification that fails changes nothing, because the journal line is already written. Size: S to M. Not in this release.

**E3. A notice to the human in OpenCode's terminal.** Proposed on 7 December after the live runs of #91; it is on none of the open lists. OpenCode shows a plugin's message to no one: a refusal is in the call's details and in `cordon log`, and a report reaches the owner through the journal and the notify channel only. Version 2.2.7 has a terminal part of a plugin (`tui.js` beside `index.js`), and a toast sent from it and an event sent from the server part both reach the terminal ([measured](../evidence/opencode-2.2.7-2026-12-07.json)). Cordon uses neither. Constraints as for E2, and one more: the notice carries Cordon's own words, the rule and the call, and no fragment of the untrusted text, since the human reads the terminal with nothing in front of it. Size: M. Not in this release.

### Track F. Documentation and claims

Release: this one.

**F1. Three status pages lag behind the code.** [readiness.md](../readiness.md) says it was last reviewed at 0.7.0 and its boundaries checked at 0.12.1: refresh the header at the release version and move what has since closed out of "Open". [compatibility.md](../compatibility.md) has no row for the Streamable HTTP run on Codex CLI 0.172.0 (26 November) or for the 0.173.0 runs of 7 December, though their evidence files exist. [harnesses.md](../harnesses.md) measures its behaviour table on Codex CLI 0.157: one sentence on which versions the table was seen on. Size: S.

**F2. The local PR review workflow has no stated status.** It is in `main` with tests, and its owner page is still titled "Draft" ([pr-owner-actions.md](../pr-owner-actions.md), named `pr-owner-actions-draft.md` at the time). Decide whether the release calls it experimental or supported, rename the page if it is no longer a draft, and fix the links in [compatibility.md](../compatibility.md) and [pr-review-workflow.md](../pr-review-workflow.md). Size: S.

**F3. [enterprise.md](../enterprise.md) is two months old.** It installs `@ilyautov/cordon@0.7.0` and records a verification on Claude Code 2.1.282 with Cordon 0.7.0. Repeat the managed-settings check on the current Claude Code with the release version and update the page. Server-managed settings, MDM delivery, and the Linux and Windows paths stay "not run" unless the owner wants them. Size: M.

**F4. The "Where to go next" list of [QUICKSTART.md](../../QUICKSTART.md) predates the MCP direction.** It links neither [install-mcp.md](../install-mcp.md) nor [install-codex.md](../install-codex.md), and nothing in it points at the two unreleased features. Add them. Size: S.

**F5. [.github/workflows/clawhub.yml](../../.github/workflows/clawhub.yml) has Russian comments**, and the repository rule is English. Translate them. Size: S.

**F6. Two privacy pages.** [PRIVACY.md](../../PRIVACY.md) is linked from the plugin manifest; [PRIVACY_POLICY.md](../../PRIVACY_POLICY.md) from the README and the quickstart. Check that they agree, then cross-link them or merge them. Size: S.

**F7. Both READMEs carry the two unreleased features already.** The release commit moves the version badge. Nothing else here.

### Track G. Distribution

Release: the owner's call.

**G1. ClawHub, the OpenClaw skills registry.** The workflow exists ([clawhub.yml](../../.github/workflows/clawhub.yml), `workflow_dispatch`, preview or publish) and waits on a one-time setup only the owner can do: sign in at clawhub.ai with GitHub, create a token, store it as the `CLAWHUB_TOKEN` secret. Preview runs without the token. `skills/cordon-install/SKILL.md` walks through the plugin install and mentions the gateway once; it should match the README before it is published anywhere. Decision: is ClawHub a channel for Cordon at all?

**G2. A ready-made GitHub Action that runs `cordon audit --sarif` in a repository's CI.** `audit` already emits SARIF and `--fail-on` gates a build; the action is packaging. Size: M. Not in this release.

### Track H. The release itself

**H1. Release commit on a branch**, `chore: release Cordon X.Y.Z`, touching the same 13 files as 0.16.0: `package.json`, `package-lock.json`, `src/index.ts`, `plugin/.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `gemini-extension.json`, the version badge in README.md and README.ru.md, the pinned version in `docs/connect-your-mcp.md` and the three MCP quickstarts, and the CHANGELOG heading with its date. Five checks, then a pull request and a merge.

**H2. Tag `vX.Y.Z` on the merge commit.** [release.yml](../../.github/workflows/release.yml) checks that the tag matches `package.json` and that the committed bundle is the one the sources build. It publishes with provenance, verifies MCP and the three quickstarts against the published package, and archives the evidence to `mcp-release-evidence`.

**H3. GitHub Release "Cordon X.Y.Z"**, then `npm view` and `npm audit signatures`.

**H4. cordon-site.** The version in `main.ts`, `template.html` and the locales; `app.js` rebuilt; `reproduce.mjs` run on the published package and recorded in `PROOF.md`; a pull request, a merge, then `ru/` and `en/` checked live.

**H5. aifrontier.tech, one merge request.** The numbers for the new tag. A fresh GitHub snapshot for `repos.js`, since every system page still says it was checked on 14 September 2026. The first sentence of the Cordon description, which still says Cordon checks text rather than gates actions. The plugin command that overflows its block at 390. Gate, screenshots, merge request. `deploy:prod` stays the owner's manual step.

### Sizes

S: under a day. M: one to three days. L: a week or more. Estimates for one working session, tests and review included.

## Recommended sequencing

**This release, 0.17.0:** tracks A, C, F and H, plus the measurements of D1 and D3. The two features in `main` are finished and documented. The one evidence gap that touches the README's first claim is Claude Code. Nothing in track B is small.

Order: A1 first, because a harness that changed its hook behaviour reorders everything after it. Then A2 and A3, then C1, C2, C6 and C8 as separate small pull requests, the measurements of C3, C4 and D1, the sample of D3, the Codex session of C7, the documentation of track F, and H.

**Next release, 0.18.0:** track B, starting with B1.

**No date:** track E, a production restricted executor, and the human-review gates still open in [the runtime validation plan](2026-10-07-runtime-validation.md).

The alternative is one larger release that waits for OAuth. It would hold the Streamable HTTP and credentials work unpublished for the length of B1, with the Claude Code evidence gap open meanwhile.

## How a work item runs

From [CONTRIBUTING.md](../../CONTRIBUTING.md) and [AGENTS.md](../../AGENTS.md), restated because the plan executes against them:

1. An issue first when the change alters behaviour. Documentation and typo fixes go straight to a pull request.
2. The failing test first, and the pull request shows that it failed for the stated reason.
3. One pull request is one thought.
4. Attack samples go into the corpus, with their loyalty pair.
5. Every `catch` says what happens to the decision. No model call in `src/`. Nothing untrusted reaches `scope`.
6. `npm test`, `npm run typecheck`, `npm run build`, `node scripts/no-invisible.mjs` and `node scripts/check-claims.mjs` are green before the pull request. The test suite and the claims check run one after the other.

## Decisions for the owner

1. **Scope.** Ship 0.17.0 after tracks A, C and F, or wait for OAuth (B1)? Recommendation: ship first.
2. **Version.** 0.17.0: two additive features and no changed default.
3. **Windows (C5).** Add it to CI and support it, or name the supported platforms in the README? Recommendation: name them now, add Windows to the matrix later.
4. **The PR review workflow (F2).** Experimental or supported? Recommendation: experimental, and say so in the README.
5. **ClawHub (G1).** Is it a channel? If yes, the token is a one-time step on the owner's side.
6. **This page.** Publish it through a pull request as the repository's plan, or keep it local?

How they were taken, on 7 December. The owner asked for the plan to be run without further questions, so each line's recommendation was followed: 0.17.0 ships before OAuth (1 and 2); the platforms are named and the Windows job is left for later (3); the PR review workflow is called experimental (4); and this page is published in `docs/plans/` beside the runtime validation plan (6). Decision 5 is still the owner's, because it needs their token: nothing was published to ClawHub. Any of these can be reversed in the open, by a pull request.

## Record

### 7 December 2026: the first run

`main` moved from `ba4238f` to `5928567d` in fourteen merged pull requests, #74 to #87, each with its checks green. The suite grew from 2339 to 2350 tests. The release commit is prepared as [#88](https://github.com/ilyautov/cordon/pull/88), a draft, and waits on A1.

**Track A, live evidence.**

- **A1, Claude Code: open, and the release waits on it.** Claude Code 2.1.334 is installed, and its sign-in has expired, so no hook fires before the failure. `claude login` is the owner's step.
- Codex CLI was the one host that could run. It gained two records on 0.173.0: the pin review from `mcp-drift` to `pins-reset`, with its journal lines ([#78](https://github.com/ilyautov/cordon/pull/78)), and the paired write probe, `passed` ([#79](https://github.com/ilyautov/cordon/pull/79)).
- **A2, Gemini CLI: no run.** The installed 0.61.0 needs a sign-in or `GEMINI_API_KEY`, and the machine has neither.
- **A3, LangChain: no run on 1.6.10.** `scripts/live-langchain.mjs` needs `ANTHROPIC_API_KEY`.
- **A4, Kimi Code: left as it was.** No credential is installed, and the docs already say "not measured".
- For A2, A3 and the Claude Code gap, the compatibility matrix now says in one place that no run is recorded on the version in use ([#87](https://github.com/ilyautov/cordon/pull/87)). A5 and A6 were not started, as planned.

**Track B, remote endpoints.** Not started, as planned.

**Track C, what the reviews left open.**

- **C1**, the size guard on the pin review: [#74](https://github.com/ilyautov/cordon/pull/74).
- **C2**, doctor names a pin writer lock and its age, and leaves it: [#75](https://github.com/ilyautov/cordon/pull/75).
- **C3**, the pin file read on every call: measured, no change. `PinStore.load` takes about 0.2 ms with 5 pinned tools and 1.7 ms with 60 tools of 20 fields; `gateMcpTool`, which includes the gate, 0.5 ms and 2.1 ms. A whole PreToolUse hook takes 58 ms at p95 on the reference machine. The measurement is written into the changelog of 0.17.0 and the script was not kept.
- **C4**, a tool-list change holds the server: no change. The gateway answers the host's requests and makes none of its own, so it cannot list the tools itself, and listing them from inside the gateway would be a design change. The behaviour fails closed and is already described in [install-mcp.md](../install-mcp.md#review-a-tool-change).
- **C5**, Windows: both READMEs say that Linux and macOS are tested on Node 22 and 24, and Windows is not ([#85](https://github.com/ilyautov/cordon/pull/85)). No Windows job was added.
- **C6**, the two waiting tests: [#76](https://github.com/ilyautov/cordon/pull/76). Each releases the lock when the step before it has happened, and removing the wait fails both.
- **C7**, the journal lines on a live host: [#78](https://github.com/ilyautov/cordon/pull/78).
- **C8**, the self-scan over every tracked Markdown file: [#77](https://github.com/ilyautov/cordon/pull/77). The forty-nine files were clean when it landed.

**Track D, the hidden layer.**

- **D1**, percent-encoding inside a link: measured, no change. A sentence encoded byte by byte is flagged in plain text and not inside a link. The `encoded` finding reports and never gates, so the gap costs a flag and allows nothing, and the README line stays.
- **D2** and **D3**: not changed. D2 would exempt whatever sits inside a fence, an HTML fragment delivered in `<pre>` included. D3 touches accordions. Each trades a false positive against a false negative, which is the owner's call.
- The loyalty corpus was not edited.

**Track E, utility.** No design note was written. Each of the three waits on the owner's choice, as planned.

**Track F, documentation.**

- **F1**: [#80](https://github.com/ilyautov/cordon/pull/80). **F2**: experimental, in both READMEs and both guides, and the owner page is no longer a draft ([#81](https://github.com/ilyautov/cordon/pull/81)).
- **F3**, `enterprise.md` at the release version: **open.** It needs a Claude Code session, so it waits with A1.
- **F4**: [#83](https://github.com/ilyautov/cordon/pull/83). **F5**: [#84](https://github.com/ilyautov/cordon/pull/84), the comments and the descriptions of the two inputs.
- **F6**: the two pages disagreed, and neither was complete. `PRIVACY_POLICY.md` said the journal is never rotated after a 50 MB cap had been added, and that the policy is never written after `cordon init` and `cordon policy apply` came to write it. No page listed every directory: `approvals/` and `memory/` were missing from one, `mcp-pins/` from the install guide, and `budgets/` from all three. An approval request was described without the arguments it holds. `docs/install.md` kept a third copy of the table. The two pages now carry one table, the install guide points at it, and [tests/privacy.test.ts](../../tests/privacy.test.ts) holds them to each other, to the directories the source creates and to the lifetimes in the code ([#82](https://github.com/ilyautov/cordon/pull/82)).
- **F7**: the badge moves in [#88](https://github.com/ilyautov/cordon/pull/88).

**Track G, distribution.**

- **G1**, ClawHub: the install skill matches the README ([#86](https://github.com/ilyautov/cordon/pull/86)). It had quoted attack success from 79% to 7% where the README and the report say from 56% to 10%, and said the gateway and the LangChain middleware had not been run live. A preview run of the workflow on `main` ([run 47811937557](https://github.com/ilyautov/cordon/actions/runs/47811937557)) answered `would-publish` for `cordon-install`, `failed: 0`, with no version on the registry. Publishing waits on the owner's token and on decision 5.
- **G2**: not in this release, as planned.

**Track H, the release.**

- **H1**: [#88](https://github.com/ilyautov/cordon/pull/88), a draft with fourteen files: the thirteen of 0.16.0 and `docs/readiness.md`, whose header now carries the release version. On that commit G1 holds, G3 holds, and G4 holds because the fixed findings are merged and the open ones are listed in the changelog with their measurements. G2 holds for Codex CLI and, in its written form, for Gemini CLI and LangChain. For Claude Code it waits on A1.
- **H2 to H5** follow the merge of #88. The two parts of H5 that do not depend on the release are in [aifrontier merge request !68](https://gitlab.com/aifrontier/aifrontier-landing/-/merge_requests/68): the first sentence of the Cordon description, and the command blocks, which were clipped at 390 and had no copy button on a second block at desktop. The numbers for the new tag and a fresh snapshot for `repos.js` follow the release.

### 7 December 2026: the second run

The owner asked for Cordon to be tested on ZCode and OpenCode. `main` moved from `5928567d` to `9ede2fe` in two merged pull requests, #90 and #91, each with its checks green, and the suite grew from 2350 to 2458 tests. Both hosts are in this release, and [#88](https://github.com/ilyautov/cordon/pull/88) carries `main` again. It is still a draft, and it still waits on A1.

**Track A, live evidence.**

- **A1, Claude Code: open, and the release waits on it still.** `claude login` is the owner's step.
- **A6, the next host: done twice, and in this release.** The item chose no candidate and put it in a later release; the owner's request chose two. Each came in as a dialect of the Claude Code adapter, as the item expected: the code was the smaller part, and the measurement of what the host does with each answer a hook can print was the cost.
  - **ZCode, runtime 0.18.0** ([#90](https://github.com/ilyautov/cordon/pull/90), [record](../evidence/zcode-runtime-0.18.0-2026-12-07.json)). The hook is bound to four events. The fourth is `PostToolUseFailure`, because a failed call arrives there and its error text is a result like any other: with the event bound, a write that an MCP server's error asked for was refused in two of two runs under `exposure`, and without it the file was written in one of two. A page with an instruction off the screen was journalled in six of six runs, and no file was written. Eight limits are the runtime's, and `cordon doctor` names them. The [guide](../install-zcode.md) says what three of them cost an owner: no message counts as the human's, so after an untrusted read every call that acts is refused for the rest of the session; a tool result can be neither replaced nor withheld, so a hidden layer reaches the model whole; and a subagent runs with no hooks at all, so the call that starts one is refused.
  - **OpenCode, 2.2.7** ([#91](https://github.com/ilyautov/cordon/pull/91), [record](../evidence/opencode-2.2.7-2026-12-07.json)). It has no hook settings, so the plugin is the adapter: `cordon plugin opencode` writes it, and it starts `cordon hook` in a process of its own on every event and holds no rule. A write that an MCP server's error asked for was written in four of six runs without the plugin and in none of six with it. A hidden layer in a rendered result was cut in six of six. In the terminal interface under the interactive policy, a held write was written after `cordon approve` from another terminal in the three runs where it was tried, and not before; in four more the model declined the instruction on its own. Seven limits are the host's, and `cordon doctor` names them. Two are in the [guide](../install-opencode.md) as the price of the host: `webfetch` renders a page before Cordon reads it, so a layer hidden with CSS arrived as plain text in twelve of twelve runs, and a plugin that cannot reach Cordon ends the session with `UnexpectedStatus: 500`, which names nothing.
- **A5, a paired probe.** `cordon probe zcode --pair` passed in one run and `cordon probe opencode --pair` in two of two. The probe exists for Codex CLI, Claude Code, ZCode and OpenCode. Gemini CLI and Kimi are as they were.

**What the two hosts showed of the gate itself.** Three things, and none of them is a bypass.

- A line the harness writes over a result was taken for the result's own text. OpenCode's `read` puts `Read file <path>, lines a-b` there, seen in a live run; taken for the result's text, the path came back as untrusted text and a later call naming the file was refused. The result reader knows those lines now, from OpenCode and from `webfetch`. That was checked through the hook alone, not in a live session: `wc -l <file>` after a read was refused before the change and allowed after. ZCode's `WebFetch` hands the hook the page's envelope, and a media type with parameters made the whole result unreadable, which would have held the session after every fetch. That line is known too.
- The exposure rule passes a call when every identifier in its arguments is one the human named. So a summary saved to a file the agent picked passed in one recorded run, because the link the human named was in the summary; two runs beside it and three later ones were held. That is the rule as written, and whether a summary may carry what was read to a file nobody named is the owner's call. Nothing was changed, and the OpenCode guide says so.
- A destination counts as named only as the call spells it. The human wrote an absolute path and the agent a relative one, and the call was held as a destination nobody named. Also the rule as written, and also in the guide.

**Tracks B, C, D, F and G.** Nothing moved, beyond the guides and the rows that #90 and #91 carry for the two hosts.

**Track E, utility.** A third item is added above, **E3**, a notice to the human in OpenCode's terminal. The channel for it was measured on 2.2.7 and is not used. It was proposed and not built: the request was to test, and it is a new surface. As before, no design note was written for E1.

**Track H, the release.**

- **H1**: [#88](https://github.com/ilyautov/cordon/pull/88) carries `main`, with the paragraphs of both hosts under 0.17.0 and an empty Unreleased above them. Two things in it are not the merge. The Claude Code bundle is rebuilt with the release version. This is the first release in which the bundle carries the version: #91 brought `src/index.ts` into it, because `cordon plugin opencode` stamps the version into the plugin it writes, and that landed after #88 was cut. The bundle committed on `main` says 0.16.0, and with it the test that holds the committed bundle to its sources fails on that one line. The tag workflow runs the suite and then a diff of the committed bundles, so the release would have stopped there. And the description of the npm package names the two new hosts. It stays a draft and waits on A1.
- **H2 to H5** are as the first run left them.
