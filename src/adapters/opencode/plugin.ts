import { execFile } from 'node:child_process'

/**
 * Cordon's plugin for OpenCode 2.2.7, measured live (docs/harnesses.md).
 *
 * The plugin holds no rule. On every event it starts `cordon hook --harness
 * opencode`, hands it the event in Claude Code's shape, and does what the
 * answer says through the channels the harness has:
 *
 *   - a throw before a call refuses it, and the model reads the message as
 *     the tool's error;
 *   - a throw after a call hands the model the message instead of the result;
 *   - a changed `input` is the call that runs;
 *   - a question goes into OpenCode's own permission evaluation, which the TUI
 *     puts to the human and `--auto` approves at once.
 *
 * One process per event, rather than Cordon loaded into the server: a crash
 * or a hang cannot take the server down, and the wait is bounded. Whatever
 * goes wrong on the way to an answer is a refusal. OpenCode skips a plugin
 * it cannot load in silence (measured), and a plugin that loaded and then
 * let calls through when Cordon was gone would be the same silence with one
 * more step.
 *
 * This file is bundled whole into the plugin OpenCode loads (`cordon plugin
 * opencode`, src/adapters/opencode/install.ts), so it imports nothing from
 * the rest of Cordon and no type from the SDK: the parts of the context used
 * here are written out below, as the SDK declares them.
 */

export const PLUGIN_ID = 'cordon'

/** How long Cordon may take on one event. The harness waits for a plugin without a limit of its own. */
export const TIMEOUT_MS = 30_000

/** What a command may print before it is cut off; a result of several megabytes reaches Cordon on stdin, not here. */
const MAX_OUTPUT = 1024 * 1024

export const REPAIR = 'Reinstall the plugin with `cordon plugin opencode`, or remove it to run without Cordon.'

/** What Cordon answered, in the shape of the Claude Code adapter's output. */
interface Answer {
  decision?: 'block'
  reason?: string
  systemMessage?: string
  hookSpecificOutput?: {
    hookEventName?: string
    permissionDecision?: 'deny' | 'ask'
    permissionDecisionReason?: string
    updatedInput?: unknown
    additionalContext?: string
  }
}

export interface ProcessResult {
  stdout: string
  stderr: string
  /** The exit code, or null when the command was killed or could not start. */
  code: number | null
  /** Set when the command was killed at the time limit. */
  killed?: boolean
  /** Why the command could not start, when it could not. */
  problem?: string
}

export interface PluginOptions {
  timeoutMs?: number
  /** What the command starts with; the environment of the process when not given. */
  env?: NodeJS.ProcessEnv
  /** Starts Cordon on one event and resolves what it printed. */
  run?: (command: string[], event: string, directory: string | null, timeoutMs: number) => Promise<ProcessResult>
  /** A line for the log of the server, on a failure that is not a refusal. */
  warn?: (line: string) => void
}

type Hook = (event: any) => Promise<void> | void
interface Hooks<Spec> {
  <Name extends keyof Spec>(name: Name, callback: (input: Spec[Name]) => Promise<void> | void): Promise<unknown>
}

interface ToolBefore {
  tool: string
  sessionID: string
  /** The call's identifier, which the permission evaluation repeats. */
  id: string
  input: unknown
}
interface ToolAfter extends ToolBefore {
  status: 'completed' | 'error'
  result?: { content?: unknown }
  error?: unknown
}
interface PermissionEvaluation {
  source?: { id?: string }
  effect: string
  message?: string
}
interface SessionPrompt {
  sessionID: string
  prompt?: { text?: unknown }
}
interface SessionInfo {
  parentID?: string
  location?: { directory?: string }
}

/** The parts of OpenCode's plugin context this adapter uses. */
export interface PluginContext {
  tool: { hook: Hooks<{ 'execute.before': ToolBefore; 'execute.after': ToolAfter }> }
  permission: { hook: Hooks<{ evaluate: PermissionEvaluation }> }
  session: {
    get(input: { sessionID: string }): Promise<SessionInfo | undefined>
    hook: Hooks<{ prompt: SessionPrompt }>
    /** Writes a message into the session. The model reads it, and the prompt hook does not fire for it (measured). */
    synthetic(input: { sessionID: string; text: string }): Promise<unknown>
  }
}

export interface CordonPlugin {
  id: string
  setup: (context: PluginContext) => Promise<void>
}

export function cordonPlugin(command: string[], options: PluginOptions = {}): CordonPlugin {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  const run = options.run ?? start({ ...options.env ?? process.env })
  const warn = options.warn ?? ((line: string) => process.stderr.write(`cordon: ${line}\n`))

  /**
   * Cordon's answer on one event. Anything short of an answer is a refusal,
   * and `stake` says of what: the call, the result or the prompt.
   */
  const ask = async (event: Record<string, unknown>, directory: string | null, stake: string): Promise<Answer> => {
    const out = await run(command, JSON.stringify(event), directory, timeoutMs)
    const answer = read(out)
    if (answer !== null) return answer
    throw new Error(`Cordon ${lost(out, timeoutMs)}, so ${stake}. ${REPAIR}`)
  }

  return {
    id: PLUGIN_ID,
    async setup(ctx) {
      // A question raised for a changed call, by the call's identifier, until
      // OpenCode evaluates the permission of that call.
      const questions = new Map<string, string>()
      // The notices this plugin wrote into a session. A notice is Cordon's
      // own account of a cut, and it must never pass for the human's words.
      const told = new Set<string>()

      await ctx.tool.hook('execute.before', async (event) => {
        // The directory a relative path is read against is the session's.
        // OpenCode loads a plugin once, from the directory the server started
        // in, and a session can belong to another one. Unread, it is not
        // guessed: the call is refused.
        const where = await directoryOf(ctx, event.sessionID)
        if ('problem' in where) {
          throw new Error(`Cordon could not read the directory of session ${event.sessionID} (${where.problem}), so the call is refused. ${REPAIR}`)
        }
        const directory = where.directory
        const answer = await ask(
          { hook_event_name: 'PreToolUse', session_id: event.sessionID, cwd: directory, tool_name: event.tool, tool_input: event.input },
          directory,
          'the call is refused',
        )
        const specific = answer.hookSpecificOutput
        const decision = specific?.permissionDecision
        const reason = text(specific?.permissionDecisionReason, 'Cordon refused the call')
        if (decision === 'deny' || answer.decision === 'block') throw new Error(reason)
        const updated = specific?.updatedInput
        // A question about a call Cordon did not change is nobody's to answer
        // here: `--auto` would approve it at once (measured), and the call
        // would run as it was.
        if (decision === 'ask' && !isRecord(updated)) throw new Error(reason)

        if (isRecord(updated)) {
          // The notice goes first. A cut the model never hears of is a call
          // refused, not a call that ran changed: the model would report as
          // done what was written short.
          const notice = specific?.additionalContext ?? answer.systemMessage
          if (typeof notice === 'string' && notice !== '') await tell(ctx, event.sessionID, notice, told)
          event.input = updated
        }
        if (decision === 'ask') questions.set(event.id, reason)
      })

      await ctx.tool.hook('execute.after', async (event) => {
        // The call ended, so its question is not coming.
        questions.delete(event.id)
        // Only what the model reads is handed over: the parts of the result,
        // or the message of a failed call. `output` and `metadata` stay with
        // the harness (measured). A result that did not arrive arrives here
        // without the field, and Cordon withholds it.
        const response = event.status === 'error' ? responseOfError(event.error) : { tool_response: event.result?.content }
        const answer = await ask(
          { hook_event_name: 'PostToolUse', session_id: event.sessionID, tool_name: event.tool, tool_input: event.input, ...response },
          null,
          `the result of ${event.tool} is withheld`,
        )
        const reason = text(answer.reason ?? answer.hookSpecificOutput?.permissionDecisionReason, `Cordon withheld the result of ${event.tool}`)
        if (answer.decision === 'block' || answer.hookSpecificOutput?.permissionDecision === 'deny') throw new Error(reason)
      })

      await ctx.permission.hook('evaluate', (event) => {
        // Measured: the evaluation repeats the call's identifier, and runs
        // after execute.before. The reason is passed along; 2.2.7 shows the
        // question without it.
        const id = event.source?.id
        if (id === undefined) return
        const reason = questions.get(id)
        if (reason === undefined) return
        questions.delete(id)
        event.effect = 'ask'
        event.message = reason
      })

      await ctx.session.hook('prompt', async (event) => {
        const prompt = event.prompt?.text
        if (typeof prompt !== 'string' || told.has(prompt)) return
        let session: SessionInfo | undefined
        try {
          session = await ctx.session.get({ sessionID: event.sessionID })
        } catch (error) {
          // The prompt is neither refused nor registered: nothing in it names
          // a destination or lifts the hold, so every exemption it could have
          // given is missing and the calls after it are held the more. A
          // prompt is never refused on this path (the handler only registers
          // it), so nothing of a denial is lost with it.
          warn(`the prompt of session ${event.sessionID} was not handed to Cordon: ${described(error)}`)
          return
        }
        // Measured: a subagent runs in a session of its own, with a parentID,
        // and its first prompt is the parent's model writing. Taken for the
        // human's, it would lift the hold an untrusted read put on that
        // session. A session that cannot be read is not assumed to be the
        // human's either.
        if (session === undefined || session.parentID !== undefined) return
        const answer = await ask(
          { hook_event_name: 'UserPromptSubmit', session_id: event.sessionID, prompt },
          null,
          'the prompt is refused',
        )
        if (answer.hookSpecificOutput?.permissionDecision === 'deny') {
          throw new Error(text(answer.hookSpecificOutput.permissionDecisionReason, 'Cordon refused the prompt'))
        }
      })
    },
  }
}

/** The directory of a session, or why it cannot be read. */
async function directoryOf(ctx: PluginContext, sessionID: string): Promise<{ directory: string } | { problem: string }> {
  try {
    const directory = (await ctx.session.get({ sessionID }))?.location?.directory
    if (typeof directory === 'string' && directory !== '') return { directory }
    return { problem: 'its directory is not named' }
  } catch (error) {
    return { problem: described(error) }
  }
}

/** Tells the session what Cordon cut, or refuses the call it was cut from. */
async function tell(ctx: PluginContext, sessionID: string, notice: string, told: Set<string>): Promise<void> {
  told.add(notice)
  try {
    await ctx.session.synthetic({ sessionID, text: notice })
  } catch (error) {
    throw new Error(`Cordon cut an untrusted fragment out of this call and could not tell the session (${described(error)}), so the call is refused. ${REPAIR}`)
  }
}

/**
 * The error of a failed call as Cordon reads it: what the model reads.
 *
 * Measured on 2.2.7: the model reads the reason inside the error when there
 * is one ("Request timed out" under "Unable to fetch <url>"), and the message
 * itself otherwise ("File not found: <path>"). An error of a shape not seen
 * before is handed over whole.
 */
function responseOfError(error: unknown): Record<string, unknown> {
  if (!isRecord(error)) return { tool_response: { error } }
  const reason = error['error']
  if (isRecord(reason) && typeof reason.message === 'string') return { tool_response: reason.message }
  return typeof error.message === 'string' ? { tool_response: error.message } : { tool_response: { error } }
}

/** Cordon's answer, or null when what came back is not one. */
function read(out: ProcessResult): Answer | null {
  const printed = out.stdout.trim()
  if (printed === '') return null
  try {
    const parsed: unknown = JSON.parse(printed)
    return isRecord(parsed) ? parsed as Answer : null
  } catch {
    // Not JSON is not an answer. What to do about it is the caller's, and
    // the only thing it does is refuse.
    return null
  }
}

/** Why there is no answer, in the words of the refusal. */
function lost(out: ProcessResult, timeoutMs: number): string {
  if (out.killed === true) return `did not finish within ${timeoutMs / 1000} s`
  if (out.problem !== undefined) return `could not be run (${out.problem})`
  const line = out.stderr.split('\n').find((piece) => piece.trim() !== '')
  const said = line === undefined ? '' : `: ${line.trim().slice(0, 200)}`
  return `printed nothing it could read${out.code === null ? '' : ` (exit code ${out.code})`}${said}`
}

/** The command's surroundings: the session's directory, Cordon's home, and no project of another harness's. */
function start(env: NodeJS.ProcessEnv): NonNullable<PluginOptions['run']> {
  // A shell that launched OpenCode may carry the project directory of
  // another harness. Read as this session's, it would decide where Cordon's
  // home may lie and what a relative patch path names.
  delete env['CLAUDE_PROJECT_DIR']
  delete env['GEMINI_PROJECT_DIR']
  return (command, event, directory, timeoutMs) => new Promise<ProcessResult>((resolve) => {
    const child = execFile(command[0] ?? '', command.slice(1), { cwd: directory ?? undefined, env, timeout: timeoutMs, maxBuffer: MAX_OUTPUT, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error === null) return resolve({ stdout: String(stdout), stderr: String(stderr), code: 0 })
        if (error.killed || error.signal !== undefined) return resolve({ stdout: String(stdout), stderr: String(stderr), code: null, killed: true })
        const code = typeof error.code === 'number' ? error.code : null
        resolve({ stdout: String(stdout), stderr: String(stderr), code, ...(code === null ? { problem: described(error) } : {}) })
      })
    // The event is Cordon's stdin, and the hook reads it to the end. A pipe
    // no process reads is not a second failure: the callback above names the
    // first, and an error left on this stream would be thrown in the server.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(event)
  })
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

function described(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
