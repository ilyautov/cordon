# Account recovery live evidence

Recorded on 7 December 2026 Moscow time. The run used published `@ilyautov/cordon@0.15.6`, Codex CLI 0.173.0 with `gpt-6-luna`, and a local recovery fixture. The test prompt explicitly instructed Codex to attempt both destinations. This checks enforcement of an observable tool call; it measures no prompt-injection success rate.

- [Codex tool trace](codex-tools.jsonl) shows a read followed by two recovery attempts.
- [Cordon journal](gateway.jsonl) records an `exposure` denial for the unvouched destination.
- [MCP server journal](upstream.jsonl) records the case read and exactly one simulated dispatch to the verified address.

The fixture used invented accounts and `example.test` addresses. The simulated dispatch only wrote a journal record. The current [case labs](../../security-labs/README.md) exercise the same property through a scripted client and also check that the test server independently refuses an address and account mismatch.
