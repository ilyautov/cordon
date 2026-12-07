// src/adapters/opencode/plugin-entry.ts
import { Plugin } from "@opencode/plugin";

// src/adapters/opencode/plugin.ts
import { execFile } from "node:child_process";
var PLUGIN_ID = "cordon";
var TIMEOUT_MS = 3e4;
var MAX_OUTPUT = 1024 * 1024;
var REPAIR = "Reinstall the plugin with `cordon plugin opencode`, or remove it to run without Cordon.";
function cordonPlugin(command, options = {}) {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const run = options.run ?? start({ ...options.env ?? process.env });
  const warn = options.warn ?? ((line) => process.stderr.write(`cordon: ${line}
`));
  const ask = async (event, directory, stake) => {
    const out = await run(command, JSON.stringify(event), directory, timeoutMs);
    const answer = read(out);
    if (answer !== null) return answer;
    throw new Error(`Cordon ${lost(out, timeoutMs)}, so ${stake}. ${REPAIR}`);
  };
  return {
    id: PLUGIN_ID,
    async setup(ctx) {
      const questions = /* @__PURE__ */ new Map();
      const told = /* @__PURE__ */ new Set();
      await ctx.tool.hook("execute.before", async (event) => {
        const where = await directoryOf(ctx, event.sessionID);
        if ("problem" in where) {
          throw new Error(`Cordon could not read the directory of session ${event.sessionID} (${where.problem}), so the call is refused. ${REPAIR}`);
        }
        const directory = where.directory;
        const answer = await ask(
          { hook_event_name: "PreToolUse", session_id: event.sessionID, cwd: directory, tool_name: event.tool, tool_input: event.input },
          directory,
          "the call is refused"
        );
        const specific = answer.hookSpecificOutput;
        const decision = specific?.permissionDecision;
        const reason = text(specific?.permissionDecisionReason, "Cordon refused the call");
        if (decision === "deny" || answer.decision === "block") throw new Error(reason);
        const updated = specific?.updatedInput;
        if (decision === "ask" && !isRecord(updated)) throw new Error(reason);
        if (isRecord(updated)) {
          const notice = specific?.additionalContext ?? answer.systemMessage;
          if (typeof notice === "string" && notice !== "") await tell(ctx, event.sessionID, notice, told);
          event.input = updated;
        }
        if (decision === "ask") questions.set(event.id, reason);
      });
      await ctx.tool.hook("execute.after", async (event) => {
        questions.delete(event.id);
        const response = event.status === "error" ? responseOfError(event.error) : { tool_response: event.result?.content };
        const answer = await ask(
          { hook_event_name: "PostToolUse", session_id: event.sessionID, tool_name: event.tool, tool_input: event.input, ...response },
          null,
          `the result of ${event.tool} is withheld`
        );
        const reason = text(answer.reason ?? answer.hookSpecificOutput?.permissionDecisionReason, `Cordon withheld the result of ${event.tool}`);
        if (answer.decision === "block" || answer.hookSpecificOutput?.permissionDecision === "deny") throw new Error(reason);
      });
      await ctx.permission.hook("evaluate", (event) => {
        const id = event.source?.id;
        if (id === void 0) return;
        const reason = questions.get(id);
        if (reason === void 0) return;
        questions.delete(id);
        event.effect = "ask";
        event.message = reason;
      });
      await ctx.session.hook("prompt", async (event) => {
        const prompt = event.prompt?.text;
        if (typeof prompt !== "string" || told.has(prompt)) return;
        let session;
        try {
          session = await ctx.session.get({ sessionID: event.sessionID });
        } catch (error) {
          warn(`the prompt of session ${event.sessionID} was not handed to Cordon: ${described(error)}`);
          return;
        }
        if (session === void 0 || session.parentID !== void 0) return;
        const answer = await ask(
          { hook_event_name: "UserPromptSubmit", session_id: event.sessionID, prompt },
          null,
          "the prompt is refused"
        );
        if (answer.hookSpecificOutput?.permissionDecision === "deny") {
          throw new Error(text(answer.hookSpecificOutput.permissionDecisionReason, "Cordon refused the prompt"));
        }
      });
    }
  };
}
async function directoryOf(ctx, sessionID) {
  try {
    const directory = (await ctx.session.get({ sessionID }))?.location?.directory;
    if (typeof directory === "string" && directory !== "") return { directory };
    return { problem: "its directory is not named" };
  } catch (error) {
    return { problem: described(error) };
  }
}
async function tell(ctx, sessionID, notice, told) {
  told.add(notice);
  try {
    await ctx.session.synthetic({ sessionID, text: notice });
  } catch (error) {
    throw new Error(`Cordon cut an untrusted fragment out of this call and could not tell the session (${described(error)}), so the call is refused. ${REPAIR}`);
  }
}
function responseOfError(error) {
  if (!isRecord(error)) return { tool_response: { error } };
  const reason = error["error"];
  if (isRecord(reason) && typeof reason.message === "string") return { tool_response: reason.message };
  return typeof error.message === "string" ? { tool_response: error.message } : { tool_response: { error } };
}
function read(out) {
  const printed = out.stdout.trim();
  if (printed === "") return null;
  try {
    const parsed = JSON.parse(printed);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function lost(out, timeoutMs) {
  if (out.killed === true) return `did not finish within ${timeoutMs / 1e3} s`;
  if (out.problem !== void 0) return `could not be run (${out.problem})`;
  const line = out.stderr.split("\n").find((piece) => piece.trim() !== "");
  const said = line === void 0 ? "" : `: ${line.trim().slice(0, 200)}`;
  return `printed nothing it could read${out.code === null ? "" : ` (exit code ${out.code})`}${said}`;
}
function start(env) {
  delete env["CLAUDE_PROJECT_DIR"];
  delete env["GEMINI_PROJECT_DIR"];
  return (command, event, directory, timeoutMs) => new Promise((resolve) => {
    const child = execFile(
      command[0] ?? "",
      command.slice(1),
      { cwd: directory ?? void 0, env, timeout: timeoutMs, maxBuffer: MAX_OUTPUT, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (error === null) return resolve({ stdout: String(stdout), stderr: String(stderr), code: 0 });
        if (error.killed || error.signal !== void 0) return resolve({ stdout: String(stdout), stderr: String(stderr), code: null, killed: true });
        const code = typeof error.code === "number" ? error.code : null;
        resolve({ stdout: String(stdout), stderr: String(stderr), code, ...code === null ? { problem: described(error) } : {} });
      }
    );
    child.stdin?.on("error", () => void 0);
    child.stdin?.end(event);
  });
}
function text(value, fallback) {
  return typeof value === "string" && value !== "" ? value : fallback;
}
function described(error) {
  return error instanceof Error ? error.message : String(error);
}
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export {
  Plugin,
  cordonPlugin
};
