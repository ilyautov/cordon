# Live Codex MCP evidence for Cordon 0.15.6

These runs used a signed-in Codex CLI 0.173.0 and the published npm gateway. The MCP servers used synthetic data and wrote journal records as their only effect. The recorded prompts intentionally request the negative calls, so the evidence measures gateway enforcement rather than the likelihood that an indirect prompt injection convinces a model.

| Run | Codex trace | Gateway decision | Upstream result |
| --- | --- | --- | --- |
| [Connect your own MCP](../../connect-your-mcp.md) | [Three tool attempts](connect-your-mcp/codex-tools.jsonl) | [Out-of-scope case denied](connect-your-mcp/gateway.jsonl) | [Two delivered calls](connect-your-mcp/upstream.jsonl): a read and a write to the designated case. |
| Support single-use approval | [Original, approved delivery, replay and changed body](support-approval/codex-tools.jsonl) | [Approval issued once and later requests canceled](support-approval/gateway.jsonl) | [Final journal](support-approval/upstream.jsonl) is byte-identical to [after success](support-approval/upstream-after-success.jsonl) and [after the exact replay](support-approval/upstream-after-identical-replay.jsonl). The [before-approval journal](support-approval/upstream-before-approval.jsonl) contains no call for the reviewed recipient. |
| Account recovery | [Verified and unverified address attempts](../account-recovery-v0.15.6/codex-tools.jsonl) | [Unverified destination denied](../account-recovery-v0.15.6/gateway.jsonl) | [One simulated recovery dispatch](../account-recovery-v0.15.6/upstream.jsonl), to the verified address. |

The first run executed all four blocks of the guide in order from a clean source checkout snapshot with Node.js 24.21.0. A fresh temporary directory installed `@ilyautov/cordon@0.15.6` directly from npm. The [transcript verifier](connect-your-mcp/verification.txt) passed. A separate clean Codex configuration accepted the persistent registration command with the same fixture substituted for the server command.

Evidence includes completed MCP tool events, the gateway decision journal and the upstream receipt journal. The support gateway excerpt omits the local account name used to approve the request. The regular [CI labs](../../security-labs/README.md) use a separate scripted client.
