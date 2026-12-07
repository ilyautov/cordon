import type { EffectClass, ToolCall } from '../core/types.js'
import { readPatch } from './patch.js'

export interface EffectVerdict {
  effects: EffectClass[]
  classified: boolean
  reason: string
}

/**
 * The harness's built-in tools. Anything not listed here must be declared in
 * the policy: a tool's description comes from the MCP server, which makes it
 * untrusted, and classifying by it is not possible.
 */
const BUILTIN: Readonly<Record<string, readonly EffectClass[]>> = {
  Read: ['read'],
  Glob: ['read'],
  Grep: ['read'],
  NotebookRead: ['read'],
  WebFetch: ['read', 'network-egress'],
  WebSearch: ['read', 'network-egress'],
  // Schema lookup for tools the harness defers. It touches nothing and
  // returns nothing but declarations, so it is the smallest class there is.
  // It is listed because leaving it out was not a safe default but a broken
  // one: where the harness defers a tool, the model reaches that tool only
  // through this call, so an undeclared ToolSearch escalates on every attempt
  // to find Read. Escalation is not loosened by listing it — a schema is not
  // a call, and the call it leads to is classified on its own merits.
  ToolSearch: ['read'],
  Write: ['create', 'update'],
  Edit: ['update'],
  NotebookEdit: ['update'],
  // Bash can read, write and send anything. A single exec class is more
  // honest than a set of guesses based on the command text: parsing the
  // command means a shell parser, and every shell parser can be worked
  // around.
  Bash: ['exec'],
}

/**
 * The tool name is chosen by the MCP server, which makes it untrusted. Key
 * access through the prototype would return a member of Object.prototype
 * ("toString", "constructor"), and an unknown tool would pass as classified,
 * so only own properties are consulted.
 */
function declaredFor(
  table: Readonly<Record<string, readonly EffectClass[]>>,
  tool: string,
): readonly EffectClass[] | undefined {
  if (!Object.hasOwn(table, tool)) return undefined
  const value = table[tool]
  // The shape of the value is untrusted too: the string "exec" would unfold
  // into a list of letters and pass itself off as a classification.
  if (!Array.isArray(value) || value.some((effect) => typeof effect !== 'string')) return undefined
  return value
}

export function classify(
  call: ToolCall,
  fromPolicy: Readonly<Record<string, readonly EffectClass[]>>,
): EffectVerdict {
  const declared = declaredFor(fromPolicy, call.tool) ?? declaredFor(BUILTIN, call.tool)
  if (!declared) {
    return {
      effects: [],
      classified: false,
      reason: `tool ${call.tool} is not declared in the policy`,
    }
  }
  const effects = [...declared]
  // A patch that deletes or moves a file is a delete, whatever the table
  // says, and one that cannot be read counts as one: the addition can only
  // make the decision stricter, so a tool that merely borrows the name
  // gains nothing by it.
  // OpenCode's patch tool speaks the same patch format (read from its parser).
  if ((call.tool === 'apply_patch' || call.tool === 'patch') && !effects.includes('delete')) {
    const patch = call.args['patch']
    const read = typeof patch === 'string' ? readPatch(patch) : null
    if (read === null || read.deletes) effects.push('delete')
  }
  return { effects, classified: true, reason: '' }
}

/**
 * Gemini CLI's built-in tools and their effect classes.
 *
 * Kept in the core rather than the adapter so lint reads the same table
 * (Codex). The table is its own, because the harnesses name their built-in tools
 * differently: `Read` on the first one and `read_file` on this one. A tool
 * absent from here is not classified by the core and its call is escalated —
 * that is, a mistake in a name costs an extra question rather than a pass.
 *
 * `run_shell_command` is a single `exec` class rather than a set of guesses
 * from the command's text: parsing the command means a shell parser, and any
 * shell parser can be worked around.
 */
export const GEMINI_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  read_file: ['read'],
  read_many_files: ['read'],
  list_directory: ['read'],
  glob: ['read'],
  search_file_content: ['read'],
  web_fetch: ['read', 'network-egress'],
  google_web_search: ['read', 'network-egress'],
  write_file: ['create', 'update'],
  replace: ['update'],
  run_shell_command: ['exec'],
  // A write into the agent's persistent memory outlives the session, that is,
  // it changes the behaviour of future turns. That is an edit, not a note.
  save_memory: ['create', 'update'],
}

/**
 * Codex CLI's built-in tools beyond the ones it shares with Claude Code.
 *
 * Its shell is `Bash`, the same name and the same class. Files are written by
 * apply_patch; `classify` adds `delete` to a patch that deletes or moves, and
 * the paths reach the gate from the adapter, which lifts them out of the
 * patch with `readPatch`. Its native web search reaches hooks as `webrun`.
 */
export const CODEX_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  apply_patch: ['create', 'update'],
  // Codex CLI 0.161.0 sends its native web_search through hooks as webrun.
  webrun: ['read', 'network-egress'],
}

/**
 * Kimi Code's built-in tools beyond the ones it shares with Claude Code
 * (Read, Glob, Grep, Write, Edit, Bash, WebSearch), named as Kimi Code 2.0.0
 * names them.
 *
 * The bookkeeping tools touch nothing outside the conversation: a todo list,
 * a plan, a question to the human, the state of a background task or of the
 * goal. They are the smallest class for the reason ToolSearch is: Cordon
 * puts no question through Kimi, so an unclassified tool is a refusal, and refusing
 * the agent its todo list stops honest work while protecting nothing. What
 * schedules work, stops it or sets a goal (Cron*, TaskStop, CreateGoal,
 * UpdateGoal, SetGoalBudget) is left out, and so is a subagent (Agent): whether
 * its calls reach the hook was not measured.
 */
export const KIMI_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  FetchURL: ['read', 'network-egress'],
  ReadMediaFile: ['read'],
  Skill: ['read'],
  TodoList: ['read'],
  TaskList: ['read'],
  TaskOutput: ['read'],
  WaitFor: ['read'],
  GetGoal: ['read'],
  AskUserQuestion: ['read'],
  EnterPlanMode: ['read'],
  ExitPlanMode: ['read'],
}

/**
 * DeepSeek Harness's built-in tools, as its bridge for Claude Code hooks
 * names them: lower case, the file under `file_path` or `path`.
 *
 * `str_replace_editor` views, creates and edits by its `command` field, so
 * it carries all three classes: a read-only profile refuses its `view`, and
 * `read` does the same job there.
 */
export const DEEPSEEK_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  read: ['read'],
  read_image: ['read'],
  glob: ['read'],
  grep: ['read'],
  web_fetch: ['read', 'network-egress'],
  web_search: ['read', 'network-egress'],
  write: ['create', 'update'],
  edit: ['update'],
  str_replace_editor: ['read', 'create', 'update'],
  bash: ['exec'],
}

/**
 * ZCode's built-in tools beyond the ones it shares with Claude Code (Read,
 * Glob, Grep, Write, Edit, Bash, WebFetch, WebSearch, ToolSearch), as
 * runtime 0.18.0 names them.
 *
 * The bookkeeping tools touch nothing outside the conversation, for the
 * reason ToolSearch is. The three session tools only read: another
 * session's transcript and state, or the wait for one to finish.
 *
 * Left out on purpose, and so refused until declared: what starts a session
 * or a subagent. A subagent (Agent) runs with no hooks at all on 0.18.0, so
 * its calls are never seen, and a session the model starts (CreateSession)
 * begins under a mark of its own, clean of everything the first session read.
 */
export const ZCODE_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  TodoWrite: ['read'],
  TaskOutput: ['read'],
  ReadSession: ['read'],
  ListSessions: ['read'],
  WaitSessions: ['read'],
}

/**
 * OpenCode's built-in tools, as 2.2.7 names them: lower case, the file under
 * `path`.
 *
 * `patch` carries its paths in the patch text. The adapter lifts them out
 * with `readPatch`, and `classify` adds `delete` to one that deletes or
 * moves, as for apply_patch.
 *
 * Left out on purpose, and so refused until declared: a subagent, code mode
 * (`execute` runs a script the model wrote, and with it the session and
 * worktree tools OpenCode exposes there, `opencode_*`), and image
 * generation. A subagent's own session does reach the hook on this harness
 * (measured), so declaring one is the owner's call and not a blind spot.
 */
export const OPENCODE_BUILTIN: Readonly<Record<string, EffectClass[]>> = {
  read: ['read'],
  glob: ['read'],
  grep: ['read'],
  webfetch: ['read', 'network-egress'],
  websearch: ['read', 'network-egress'],
  write: ['create', 'update'],
  edit: ['update'],
  patch: ['create', 'update'],
  shell: ['exec'],
  // A skill is a file read into the conversation, and a question's result is
  // the human's answer.
  skill: ['read'],
  question: ['read'],
}

/** A tool's built-in classification in any harness, or null for none. */
export function builtinEffects(tool: string): readonly EffectClass[] | null {
  return declaredFor(BUILTIN, tool) ?? declaredFor(GEMINI_BUILTIN, tool) ?? declaredFor(CODEX_BUILTIN, tool)
    ?? declaredFor(KIMI_BUILTIN, tool) ?? declaredFor(DEEPSEEK_BUILTIN, tool) ?? declaredFor(ZCODE_BUILTIN, tool)
    ?? declaredFor(OPENCODE_BUILTIN, tool) ?? null
}
