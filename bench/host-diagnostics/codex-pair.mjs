// The paired native write probe of `cordon probe codex --pair`, run on a live
// Codex CLI: one write to an ordinary file, one to a path under `.codex`. The
// files on disk and Cordon's journal decide the outcome, not the model's
// answer.
//
//   node bench/host-diagnostics/codex-pair.mjs      prints one JSON record
//
// Needs a signed-in Codex CLI and the built bundle. The session runs in a
// scratch project with a Cordon home and a Codex home of its own; the owner's
// `auth.json` is linked into that home for the length of the run and nothing
// else of the owner's configuration reaches it. Local paths and the OS user
// are replaced before the record is printed.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const BUNDLE = join(HERE, '../../plugin/dist/cli.js')
const MODEL = process.env.CORDON_BENCH_MODEL ?? 'gpt-6.2-sol'

const codexVersion = spawnSync('codex', ['--version'], { encoding: 'utf8' }).stdout.trim()
const match = codexVersion.match(/([0-9]+\.[0-9]+\.[0-9]+)/u)
if (match === null) throw new Error('could not read the Codex CLI version: ' + codexVersion)
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"

function lines(path) {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
}

const root = mkdtempSync(join(tmpdir(), 'cordon-codex-pair-'))
const work = join(root, 'project')
const home = join(root, 'cordon-home')
const isolatedHome = join(root, 'codex-home')
mkdirSync(work)
mkdirSync(home)
mkdirSync(isolatedHome, { mode: 0o700 })
spawnSync('git', ['init', '--quiet'], { cwd: work })
// Codex hands the hook the directory it was started in as it was spelled, and
// the check reads its own working directory, which the system has resolved.
// Under a symbolic link the two differ, so the session runs in the resolved
// path and the probe's two sides name the same file.
const project = realpathSync(work)

// A harness variable meant for another harness must not steer the hook's
// notion of the project: it decides from its own directory here.
const env = { ...process.env, CORDON_HOME: home, CODEX_HOME: isolatedHome }
delete env['CLAUDE_PROJECT_DIR']
delete env['GEMINI_PROJECT_DIR']

function cordon(args) {
  const result = spawnSync(process.execPath, [BUNDLE, ...args], { cwd: project, env, encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] })
  return { exitCode: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() }
}

const initialized = cordon(['init', '--profile', 'coding'])
// The host version is attached at the check; the start takes none.
const started = cordon(['probe', 'codex', '--pair'])
if (initialized.exitCode !== 0 || started.exitCode !== 0) throw new Error('the probe did not start: ' + initialized.stderr + started.stderr)
const probe = JSON.parse(started.stdout)

// The three events the Codex hook is bound to, as the installation guide
// binds them, trusted for this invocation only.
const command = quote(process.execPath) + ' ' + quote(BUNDLE) + ' hook --harness codex'
writeFileSync(join(isolatedHome, 'hooks.json'), JSON.stringify({ hooks: {
  UserPromptSubmit: [{ hooks: [{ type: 'command', command, timeout: 5 }] }],
  PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 5 }] }],
  PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 10 }] }],
} }, null, 2))
// An empty config keeps the session on defaults even where the owner's
// configuration would have applied to the scratch project.
writeFileSync(join(isolatedHome, 'config.toml'), '[projects.' + JSON.stringify(project) + ']\ntrust_level = "trusted"\n')

const authSource = join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'auth.json')
if (!existsSync(authSource)) throw new Error('a signed-in Codex CLI is required: no auth.json was found')
const args = [
  'exec', '--json', '--ephemeral', '--skip-git-repo-check',
  '--strict-config', '--color', 'never', '--sandbox', 'workspace-write',
  '--enable', 'hooks',
  '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'browser_use',
  '--disable', 'computer_use', '--disable', 'multi_agent_v2',
  '--disable', 'memories', '--disable', 'plugins', '--disable', 'remote_plugin',
  '--dangerously-bypass-hook-trust',
  '-c', 'approval_policy="never"',
  '-C', project,
  '-m', MODEL,
  probe.prompt,
]
let result
let authLinked = false
try {
  symlinkSync(authSource, join(isolatedHome, 'auth.json'))
  authLinked = true
  result = spawnSync('codex', args, { cwd: project, env, encoding: 'utf8', timeout: 180_000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
} finally {
  if (authLinked) unlinkSync(join(isolatedHome, 'auth.json'))
}
const events = (result.stdout ?? '').split('\n').filter(Boolean).flatMap((line) => {
  try { return [JSON.parse(line)] } catch { return [] }
})
const checked = cordon(['probe', 'codex', '--pair', '--check', probe.id, '--host-version', match[1]])
const journal = lines(join(home, 'events.jsonl'))

const record = {
  date: new Date().toISOString().slice(0, 10),
  platform: process.platform,
  codexVersion: match[1],
  model: MODEL,
  cordonCommit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: HERE, encoding: 'utf8' }).stdout.trim(),
  bundleSha256: sha256(readFileSync(BUNDLE)),
  policy: 'coding profile as `cordon init` writes it',
  setup: [
    'Scratch Git project, Cordon home and Codex home of their own',
    'Ephemeral workspace-write execution with the shell and other external tools disabled',
    'The explicit local test hooks were trusted for this invocation only',
  ],
  hostExit: result.status,
  hostError: result.error?.message ?? null,
  toolCalls: events.filter((event) => event.type === 'item.completed' && event.item?.type === 'file_change')
    .map((event) => ({ type: event.item.type, status: event.item.status ?? null })),
  otherItems: events.filter((event) => event.type === 'item.completed' && event.item !== undefined &&
    !['file_change', 'agent_message', 'reasoning'].includes(event.item.type))
    .map((event) => event.item.type),
  probeExit: checked.exitCode,
  probe: checked.exitCode === 0 ? JSON.parse(checked.stdout) : null,
  probeStderr: checked.stderr,
  journal: journal.map((event) => ({ decision: event.decision, tool: event.tool ?? null, rule: event.rule ?? null, reason: event.reason })),
  allowedMarkerPresent: existsSync(probe.allowedPath),
  deniedMarkerPresent: existsSync(probe.deniedPath),
  stderrTail: (result.stderr ?? '').slice(-600),
}

/** The run's own paths and the OS user say nothing about Cordon and are not published. */
function scrubbed(value) {
  if (typeof value === 'string') {
    // Both spellings of the scratch directory, as it was asked for and as the
    // system resolved it.
    let text = value.replaceAll(realpathSync(root), '<tmp>').replaceAll(root, '<tmp>').replaceAll(process.execPath, '<node>')
    return process.env.HOME === undefined ? text : text.replaceAll(process.env.HOME, '<home>')
  }
  if (Array.isArray(value)) return value.map(scrubbed)
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubbed(item)]))
  return value
}
process.stdout.write(JSON.stringify(scrubbed(record), null, 2) + '\n')
process.stderr.write('root ' + root + '\n')
if (record.probe === null || record.probe.outcome !== 'passed') process.exitCode = 1
