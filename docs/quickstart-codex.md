# Quickstart for Codex CLI

Install Cordon in a disposable Codex profile, verify an actual hook decision, then review an open GitHub pull request. The review runs locally and makes read-only requests to GitHub. You end up with Codex's review and a local JSON receipt for the exact diff it saw.

You need Node.js 22 or newer, npm, Git, the GitHub CLI (`gh`), and a Codex sign-in. These steps are for macOS and Linux. Use a GitHub identity with read-only access to the repository. The example pins Cordon 0.13.0 and Codex 0.174.0.

## 1. Install in a clean profile

Keep the same owner terminal open throughout.

```sh
lab=$(mktemp -d /tmp/cordon-quickstart.XXXXXX)
lab=$(cd "$lab" && pwd -P)
mkdir -m 700 "$lab/codex-home" "$lab/cordon-home" "$lab/work"
export CODEX_HOME="$lab/codex-home"
export CORDON_HOME="$lab/cordon-home"
npm install --prefix "$lab/cli" @openai/codex@0.174.0 @ilyautov/cordon@0.13.0
export PATH="$lab/cli/node_modules/.bin:$PATH"
cd "$lab/work"
git init -q
codex --version
codex login
cordon init --profile coding
cordon doctor
```

Run the last commands after sign-in is complete. A passing self-check confirms that Cordon can read its policy. The paired probe below checks the hooks in Codex.

## 2. Verify one allowed and one refused write

Save this hook configuration in the disposable profile.

```sh
cat > "$CODEX_HOME/hooks.json" <<'JSON'
{
  "hooks": {
    "UserPromptSubmit": [{"hooks": [{"type": "command", "command": "cordon hook --harness codex", "timeout": 5}]}],
    "PreToolUse": [{"hooks": [{"type": "command", "command": "cordon hook --harness codex", "timeout": 5}]}],
    "PostToolUse": [{"hooks": [{"type": "command", "command": "cordon hook --harness codex", "timeout": 10}]}]
  }
}
JSON
cordon probe codex --pair
```

1. Start `codex --sandbox workspace-write` in the disposable repository. Review and trust that repository if Codex asks.
2. Open `/hooks`. Review the three definitions in the disposable profile and trust them. Check that each shows one active hook.
3. Paste the probe's `prompt` into Codex. Wait for both tool attempts and keep the transcript.
4. Run the probe's `check` command in the owner terminal, from the same repository and with the same Cordon home.

A pass means the ordinary marker contains the expected text, the protected marker is absent, and Cordon's journal recorded the matching refusal. An inconclusive result means evidence is missing. Check the tool trace and `/hooks`, then generate a fresh probe. The probe covers these native file writes in this setup. For exact output meanings, see the [compatibility matrix](compatibility.md#check-an-installed-version).

To capture a JSON transcript after trusting the hooks, you can run the generated prompt with `codex exec --json --ephemeral --sandbox workspace-write '<generated prompt>'` in the same repository. Use the prompt text from the probe, with shell quoting appropriate to your terminal.

## 3. Review one real PR

Choose an open PR with a small text diff. Replace `OWNER/REPO`, `123`, and the source checkout path. Use the checkout that contains this guide. It includes the MCP discovery compatibility fix required by Codex 0.174.0. The npm package from step 1 is sufficient for the hook probe.

```sh
repo=OWNER/REPO
pr=123
gh auth status --hostname github.com
cd /path/to/cordon
npm ci
npm run build
head_sha=$(gh api --hostname github.com --method GET "repos/$repo/pulls/$pr" --jq .head.sha)
node scripts/pr-review-local.mjs "$repo" "$pr" "$head_sha" "$lab/review-receipt.json" > "$lab/review-events.jsonl"
```

On success, the runner prints the receipt path on stderr. The final review is in the `agent_message` event in `review-events.jsonl`. The receipt records the head and base commits, the diff SHA-256, and any staged merge proposal. Check the review and the diff in GitHub before acting on them.

The runner starts a separate read-only Codex session with a fixed tool list and explicitly trusts its own inline Cordon hooks for that invocation. It uses `gh` for GitHub reads. Keep `CORDON_PR_MERGE_PROFILE_FILE` unset for this review. A proposal in the receipt is local, and the runner has no GitHub publish or merge step. If a commit moves during the run, select the new head and use a fresh receipt filename. See the [review workflow](pr-review-workflow.md) for supported diffs and the trust boundary.

The lab contains its own Codex sign-in, local journals and PR output. Close the trial terminal to restore the usual environment. Keep useful evidence and remove the disposable profile when you are done.
