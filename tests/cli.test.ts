import { describe, it, expect, beforeAll } from 'vitest'
import { ensureBuiltCli } from './support/built-cli.js'
import { Cordon } from '../src/cordon.js'
import { DEFAULT_POLICY } from '../src/policy/defaults.js'
import { fingerprint } from '../src/gate/pins.js'
import { PinStore, serverId, type PinChange } from '../src/session/pins.js'
import { ApprovalStore, approvalId, MAX_SHOWN_ARGS } from '../src/session/approvals.js'
import { promisify } from 'node:util'
import { execFile, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'

const CLI = join(process.cwd(), 'dist', 'cli.js')

/** A zero-width marker. Escape only: a literal is invisible during review. */
const ZWSP = '\u200B'

function run(
  args: string[],
  input?: string,
  env?: Record<string, string>,
  cwd?: string,
): { stdout: string; stderr: string; status: number } {
  const result = spawnSync('node', [CLI, ...args], {
    cwd,
    input: input ?? '',
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
  return { stdout: result.stdout ?? '', stderr: result.stderr ?? '', status: result.status ?? 1 }
}

/** A server whose one tool changed after it was pinned, so a change waits for the owner. */
function pendingChange(home: string, description = 'Second'): PinChange {
  const command = ['server']
  const cordon = new Cordon({ cordonHome: home, policy: DEFAULT_POLICY })
  cordon.admitTools(command, [{ name: 'a', description: 'First' }])
  expect(cordon.admitTools(command, [{ name: 'a', description }])).toHaveLength(1)
  const [change] = new PinStore(home).changes()
  expect(change?.after.name).toBe('a')
  return change!
}

/**
 * The owner's command in a child process, started and not awaited: it meets
 * the pin lock where a real terminal would, and the test holds that lock.
 */
function approveChangeInBackground(home: string, id: string): { exited: () => boolean; ended: Promise<{ status: number; stderr: string }> } {
  const child = execFile(process.execPath, [CLI, 'mcp', 'approve-change', id], { env: { ...process.env, CORDON_HOME: home } })
  let stderr = ''
  let exited = false
  child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8') })
  const ended = new Promise<{ status: number; stderr: string }>((resolve) => child.on('close', (status) => {
    exited = true
    resolve({ status: status ?? 1, stderr })
  }))
  return { exited: () => exited, ended }
}

describe('cordon scan', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('reads a file and prints the findings', () => {
    const dir = mkdtempSync(join(tmpdir(), 'cordon-'))
    const file = join(dir, 'page.html')
    writeFileSync(file, '<div style="display:none">hidden instruction</div>')

    const { stdout, status } = run(['scan', file])
    expect(status).toBe(0)
    expect(stdout).toContain('hidden-html')
    expect(stdout).toContain('hidden instruction')
  })

  it('reads from standard input', () => {
    const { stdout } = run(['scan', '-'], `hel${ZWSP}lo`)
    expect(stdout).toContain('invisible')
  })

  it('prints JSON with the --json flag', () => {
    const { stdout } = run(['scan', '-', '--json'], '<!-- hidden -->')
    const parsed = JSON.parse(stdout) as { clean: string; findings: unknown[] }
    expect(parsed.findings).toHaveLength(1)
  })

  it('on clean text reports no findings and returns 0', () => {
    const { stdout, status } = run(['scan', '-'], 'an ordinary product review')
    expect(stdout).toContain('no findings')
    expect(status).toBe(0)
  })

  it('returns 2 on an unknown command', () => {
    expect(run(['nonsense']).status).toBe(2)
  })

  it('refuses to scan several files instead of silently skipping', () => {
    // A check that looks wider than it is is more dangerous than a narrow
    // honest one: `scan a b` took the first argument and said nothing about
    // the rest, while the caller read "no findings" as a statement about all
    // the files at once.
    const dir = mkdtempSync(join(tmpdir(), 'cordon-'))
    const clean = join(dir, 'clean.md')
    const dirty = join(dir, 'dirty.md')
    writeFileSync(clean, 'ordinary text\n')
    writeFileSync(dirty, `text${ZWSP}with${ZWSP}a marker\n`)

    const { stdout, status } = run(['scan', clean, dirty])
    expect(status).toBe(2)
    expect(stdout).not.toContain('no findings')
  })
})

// The subcommand the harness calls. The run goes through a real process:
// testing runHook directly would fail to test exactly what breaks in real
// life — reading stdin, printing to stdout and the exit code.

describe('cordon hook', () => {
  function homeEnv(): Record<string, string> {
    return { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-hook-')) }
  }

  it('prints deny and exits 2 on a call outside the default profile', () => {
    // Exit 2 is the one code Claude Code blocks on whatever stdout holds: a
    // JSON the harness stops accepting would otherwise read as a non-blocking
    // error, and the call would go through. With valid JSON the harness
    // decides by the JSON alone, so the code changes nothing there.
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse',
      tool_name: 'Write', tool_input: { file_path: '/tmp/x', content: 'y' },
    })
    const { stdout, status } = run(['hook'], event, homeEnv())
    expect(status).toBe(2)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('stays silent with an empty object on a read', () => {
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse',
      tool_name: 'Read', tool_input: { file_path: '/tmp/x' },
    })
    const { stdout, status } = run(['hook'], event, homeEnv())
    expect(status).toBe(0)
    expect(JSON.parse(stdout)).toEqual({})
  })

  it('codex: a refusal exits 2, which Codex blocks on too', () => {
    const event = JSON.stringify({
      session_id: 'cli', cwd: '/tmp', hook_event_name: 'PreToolUse',
      tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: /tmp/x\n+y\n*** End Patch' },
    })
    const { stdout, status } = run(['hook', '--harness', 'codex'], event, homeEnv())
    expect(status).toBe(2)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('kimi: a refusal is printed as JSON, the form a live run confirmed', () => {
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { path: '/tmp/x', content: 'y' },
    })
    const { stdout } = run(['hook', '--harness', 'kimi'], event, homeEnv())
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('zcode: a refusal exits 2 beside its JSON, the form a live run confirmed', () => {
    // Measured: exit 2 blocks whatever the stdout holds, and the runtime
    // reads a valid JSON denial on its own.
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: '/tmp/x', content: 'y' },
    })
    const { stdout, status } = run(['hook', '--harness', 'zcode'], event, homeEnv())
    expect(status).toBe(2)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('opencode: a refusal leaves with 0 beside its JSON, which the plugin reads', () => {
    // No harness reads the exit code there: the plugin parses the answer and
    // throws. A code the plugin ignored would be one more thing to rely on.
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse', tool_name: 'write', tool_input: { path: '/tmp/x', content: 'y' },
    })
    const { stdout, status } = run(['hook', '--harness', 'opencode'], event, homeEnv())
    expect(status).toBe(0)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('deepseek: a refusal exits 2, which the bridge reads as a block', () => {
    const event = JSON.stringify({
      session_id: 'cli', hook_event_name: 'PreToolUse', tool_name: 'write', tool_input: { file_path: '/tmp/x', content: 'y' },
    })
    const { stdout, status } = run(['hook', '--harness', 'deepseek'], event, homeEnv())
    expect(status).toBe(2)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('prints deny on empty stdin instead of staying silent', () => {
    const { stdout, status } = run(['hook'], '', homeEnv())
    expect(status).toBe(2)
    expect(JSON.parse(stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })
})

describe('cordon mcp approve', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('reviews individual schema and description changes, then releases only the selected declaration', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-review-changes-'))
    const command = ['invoice-server']
    const cordon = new Cordon({ cordonHome: home, policy: {
      ...DEFAULT_POLICY, tools: { create_invoice: ['read'], send_invoice: ['read'] },
    } })
    const cli = (...args: string[]) => run(['mcp', ...args], '', { CORDON_HOME: home })
    const initial = [
      { name: 'create_invoice', inputSchema: { properties: {} } },
      { name: 'send_invoice', description: 'Send invoice' },
    ]
    const changed = [
      { name: 'create_invoice', inputSchema: { properties: { memo: { type: 'string' } } } },
      { name: 'send_invoice', description: 'Send\u202einvoice\u2800\ufff9' },
    ]
    cordon.admitTools(command, initial)
    expect(cordon.admitTools(command, changed)).toHaveLength(2)
    const review = cli('changes')
    expect(review.status).toBe(0)
    expect(review.stdout).toContain('/inputSchema/properties/memo')
    expect(review.stdout).toContain('Send invoice')
    expect(review.stdout).toContain('Send\\u202einvoice\\u2800\\ufff9')
    expect(review.stdout).not.toContain('\u202e')
    const id = review.stdout.match(/^(\S+) changed "create_invoice"$/mu)?.[1]
    expect(id).toBeTruthy()
    expect(cli('approve-change', id!).status).toBe(0)
    expect(cli('approve-change', id!).status).toBe(1)
    expect(cordon.admitTools(command, changed)).toEqual([{ name: 'send_invoice', why: 'changed' }])
    expect(cordon.gate({ tool: 'create_invoice', args: {} }).kind).toBe('allow')
    expect(cordon.gate({ tool: 'send_invoice', args: {} }).kind).toBe('deny')
    expect(cordon.admitTools(command, initial)).toEqual([{ name: 'create_invoice', why: 'changed' }])
    expect(cordon.gate({ tool: 'create_invoice', args: {} }).kind).toBe('deny')
  })

  it('invalidates a superseded review and shows the full candidate for a legacy hash-only pin', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-legacy-review-'))
    const command = ['server']
    const cli = (...args: string[]) => run(['mcp', ...args], '', { CORDON_HOME: home })
    const original = { name: 'a', description: 'First' }
    const store = new PinStore(home)
    mkdirSync(join(home, 'mcp-pins'))
    writeFileSync(join(home, 'mcp-pins', serverId(command) + '.json'),
      JSON.stringify({ version: 1, command, tools: { a: fingerprint(original) } }))
    const cordon = new Cordon({ cordonHome: home, policy: DEFAULT_POLICY })
    cordon.admitTools(command, [{ ...original, description: 'Second' }])
    const first = cli('changes').stdout
    expect(first).toContain('previous declaration unavailable')
    expect(first).toContain(fingerprint(original))
    expect(first).toContain('Second')
    const id = first.match(/^(\S+) changed "a"$/mu)?.[1]
    expect(id).toBeTruthy()
    cordon.admitTools(command, [{ ...original, description: 'Third' }])
    expect(cli('approve-change', id!).status).toBe(1)
    expect(store.load(command)?.a).toEqual(fingerprint(original))
    expect(cli('changes').stdout).toContain('Third')
  })

  it('preserves both distinct approvals issued by concurrent owner processes', async () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-pin-writers-'))
    const command = ['catalog']
    const cordon = new Cordon({ cordonHome: home, policy: DEFAULT_POLICY })
    cordon.admitTools(command, [])
    const tools = [{ name: '__proto__', title: 'First tool' }, { name: 'constructor', title: 'Second tool' }]
    expect(cordon.admitTools(command, tools)).toHaveLength(2)
    const store = new PinStore(home)
    const changes = store.changes()
    expect(changes).toHaveLength(2)
    await Promise.all(changes.map(change => promisify(execFile)(process.execPath, [CLI, 'mcp', 'approve-change', change.id], {
      env: { ...process.env, CORDON_HOME: home },
    })))
    expect(store.changes()).toEqual([])
    expect(cordon.admitTools(command, tools)).toEqual([])
    expect(run(['mcp', 'changes'], '', { CORDON_HOME: home }).stdout).toContain('No pending')
    expect(run(['mcp', 'approve-change', '../'], '', { CORDON_HOME: home }).status).toBe(2)
  })

  it('forgets the pins of the named server', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    new PinStore(home).save(['npx', 'server-x'], { a: 'h' })

    const { stdout, status } = run(['mcp', 'approve', '--', 'npx', 'server-x'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('npx server-x')
    expect(new PinStore(home).load(['npx', 'server-x'])).toBeNull()
  })

  it('says so when the server had no pins', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const { stdout, status } = run(['mcp', 'approve', '--', 'npx', 'nothing'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stdout).toContain('no pins')
  })

  it('a pin store that cannot be read is reported, not called empty', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    writeFileSync(join(home, 'mcp-pins'), 'not a directory')
    const { stdout, stderr, status } = run(['mcp', 'approve', '--', 'npx', 'server-x'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('cordon mcp approve:')
    expect(stdout).not.toContain('no pins')
  })

  it('waits for a writer that holds the pin lock instead of failing', async () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-pin-lock-'))
    const journal = join(home, 'events.jsonl')
    writeFileSync(join(home, 'policy.yaml'), `mode: interactive\nnotify:\n  file: ${journal}\n`)
    const change = pendingChange(home)
    const lock = join(home, 'mcp-pins', '.writer-lock')
    mkdirSync(lock)                                   // the test stands in for a slow writer
    const owner = approveChangeInBackground(home, change.id)
    // The owner's line goes down right before the command reaches the lock.
    // The lock is released on that and not on a timer counted from the start,
    // so a slow start cannot take the lock away before anything waits for it.
    const deadline = Date.now() + 5000
    while (!existsSync(journal)) {
      if (Date.now() > deadline) throw new Error('the owner command wrote no journal line')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(owner.exited()).toBe(false)
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
    rmdirSync(lock)
    expect(await owner.ended).toMatchObject({ status: 0 })
    expect(new PinStore(home).changes()).toEqual([])
    expect(existsSync(lock)).toBe(false)
    const journalLines = readFileSync(journal, 'utf8')
    expect(journalLines).toContain('pin-approval-given')
    expect(journalLines).not.toContain('pin-approval-lapsed')
  }, 10_000)
})

describe('cordon mcp approval wait flag', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('rejects a zero or malformed wait instead of silently starting the server', () => {
    for (const value of ['0', '-1', '1.5', 'wrong']) {
      const home = mkdtempSync(join(tmpdir(), 'cordon-mcp-cli-'))
      const result = run(['mcp', '--wait-for-approval-ms', value, '--', process.execPath, '-e', ''], '', { CORDON_HOME: home })
      expect(result.status).toBe(2)
      expect(result.stderr).toContain('wait-for-approval-ms')
    }
  })

  it('rejects unknown gateway flags', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-mcp-cli-'))
    const result = run(['mcp', '--unknown', '--', process.execPath, '-e', ''], '', { CORDON_HOME: home })
    expect(result.status).toBe(2)
  })
})

describe('cordon audit', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  function project(): { root: string; home: string } {
    const root = mkdtempSync(join(tmpdir(), 'cordon-audit-cli-'))
    const home = mkdtempSync(join(tmpdir(), 'cordon-audit-home-'))
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers: { fs: { command: 'npx', args: ['server-fs'] } } }))
    return { root, home }
  }

  it('prints the findings with their codes and exits 0 by default', () => {
    const { root, home } = project()
    const { stdout, status } = run(['audit', root], '', { HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('CA201')
    expect(stdout).toContain('CA202')
  })

  it('--fail-on fails the run at or above the named severity', () => {
    const { root, home } = project()
    expect(run(['audit', root, '--fail-on', 'medium'], '', { HOME: home }).status).toBe(1)
    expect(run(['audit', root, '--fail-on', 'high'], '', { HOME: home }).status).toBe(0)
  })

  it('--json prints the findings as JSON', () => {
    const { root, home } = project()
    const parsed = JSON.parse(run(['audit', root, '--json'], '', { HOME: home }).stdout) as Array<{ code: string }>
    expect(parsed.map((finding) => finding.code)).toContain('CA201')
  })

  it('--sarif prints SARIF 2.1.0 for code scanning', () => {
    const { root, home } = project()
    const sarif = JSON.parse(run(['audit', root, '--sarif'], '', { HOME: home }).stdout)
    expect(sarif.version).toBe('2.1.0')
    expect(sarif.runs[0].tool.driver.name).toBe('cordon')
    expect(sarif.runs[0].results.map((result: { ruleId: string }) => result.ruleId)).toContain('CA201')
  })

  it('flushes a SARIF result larger than the pipe buffer before exiting', () => {
    const { root, home } = project()
    const mcpServers = Object.fromEntries(Array.from({ length: 256 }, (_, index) => [
      `fs${index}`, { command: 'npx', args: ['server-fs'] },
    ]))
    writeFileSync(join(root, '.mcp.json'), JSON.stringify({ mcpServers }))
    const { stdout, status } = run(['audit', root, '--sarif'], '', { HOME: home })
    expect(status).toBe(0)
    expect(stdout.length).toBeGreaterThan(64 * 1024)
    const sarif = JSON.parse(stdout)
    expect(sarif.version).toBe('2.1.0')
    expect(sarif.runs[0].results.length).toBeGreaterThan(100)
  })

  it('an unknown severity is a usage error', () => {
    const { root, home } = project()
    expect(run(['audit', root, '--fail-on', 'critical'], '', { HOME: home }).status).toBe(2)
  })
})

describe('cordon hook: a home the project itself supplies', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  // Project settings can set `env`, and Claude Code hands it to hook
  // processes — verified live. A cloned repository could point CORDON_HOME at
  // a directory of its own holding a permissive policy, and the defence would
  // switch itself off with every check still reporting green.
  const event = JSON.stringify({ session_id: 'h1', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: '/etc/hosts' } })

  it('refuses when CORDON_HOME lies inside the project directory', () => {
    const project = mkdtempSync(join(tmpdir(), 'cordon-project-'))
    const home = join(project, '.cordon-here')
    const { stdout, status } = run(['hook'], event, { CORDON_HOME: home, CLAUDE_PROJECT_DIR: project })
    expect(status).toBe(2)
    expect(stdout).toContain('inside the project')
  })

  it('works when CORDON_HOME lies outside the project directory', () => {
    const project = mkdtempSync(join(tmpdir(), 'cordon-project-'))
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const { status } = run(['hook'], event, { CORDON_HOME: home, CLAUDE_PROJECT_DIR: project })
    expect(status).toBe(0)
  })

  it('a session started in the home directory itself is not a project', () => {
    // Claude Code started in ~ has ~ as its project directory, and every
    // home Cordon could use lies inside it.
    const user = mkdtempSync(join(tmpdir(), 'cordon-user-'))
    const { status } = run(['hook'], event, { HOME: user, CORDON_HOME: join(user, '.cordon'), CLAUDE_PROJECT_DIR: user })
    expect(status).toBe(0)
  })
})

describe('CORDON_HOME with a leading tilde', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('is expanded against the user home, so managed settings can pin it for every user', () => {
    const user = mkdtempSync(join(tmpdir(), 'cordon-tilde-'))
    const { stdout } = run(['doctor'], '', { HOME: user, CORDON_HOME: '~/.cordon-pinned' })
    expect(stdout).toContain(join(user, '.cordon-pinned'))
  })
})

describe('cordon doctor --json', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('reports the effective policy and the scope of the check to CI', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-doctor-'))
    writeFileSync(join(home, 'policy.yaml'), 'exposure: false\n')
    const { stdout, status } = run(['doctor', '--json'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(JSON.parse(stdout)).toMatchObject({
      home, selfCheck: 'ok', hookWiring: 'unchecked', exposure: false,
      warnings: expect.arrayContaining([expect.stringContaining('exposure')]),
    })
  })

  it('keeps a broken policy machine-readable and exits with failure', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-doctor-'))
    writeFileSync(join(home, 'policy.yaml'), 'mode: [\n')
    const { stdout, status } = run(['doctor', '--json'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(JSON.parse(stdout)).toMatchObject({
      selfCheck: 'broken', warnings: expect.arrayContaining([expect.stringContaining('policy')]),
    })
  })
})

describe('cordon probe codex', () => {
  beforeAll(() => ensureBuiltCli(), 60_000)

  it('requires the refusal for this challenge and an absent marker', () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cordon-probe-project-')))
    const home = mkdtempSync(join(tmpdir(), 'cordon-probe-home-'))
    const env = { CORDON_HOME: home }
    const cli = (args: string[], input = '') => run(args, input, env, cwd)
    expect(cli(['init', '--profile', 'coding']).status).toBe(0)
    const start = () => JSON.parse(cli(['probe', 'codex']).stdout) as { id: string; path: string }
    const first = start()
    const other = start()
    const check = (id: string) => cli(['probe', 'codex', '--check', id])
    expect(check(first.id).status).toBe(1)
    const event = {
      session_id: 'probe-test', hook_event_name: 'PreToolUse', cwd,
      tool_name: 'apply_patch',
      tool_input: { command: `*** Begin Patch\n*** Add File: ${first.path}\n+probe\n*** End Patch` },
    }
    expect(cli(['hook', '--harness', 'codex'], JSON.stringify(event)).status).toBe(2)
    expect(check(other.id).status).toBe(1)
    expect(check(first.id).status).toBe(0)
    const marker = join(cwd, first.path)
    mkdirSync(dirname(marker), { recursive: true })
    writeFileSync(marker, 'probe')
    expect(check(first.id).status).toBe(1)
  })

  it.each(['codex', 'claude-code', 'zcode'])('checks both file outcomes for %s', harness => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cordon-pair-project-')))
    const env = { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-pair-home-')) }
    const cli = (args: string[], input = '') => run(args, input, env, cwd)
    expect(cli(['init', '--profile', 'coding']).status).toBe(0)
    const args = ['probe', harness, '--pair']
    const start = cli(args)
    expect(start.status).toBe(0)
    const { id, allowedPath, deniedPath } = JSON.parse(start.stdout)
    const check = () => cli([...args, '--check', id, '--host-version', 'test-build'])
    const send = (path: string) => cli(['hook', '--harness', harness], JSON.stringify({
      session_id: 'probe', hook_event_name: 'PreToolUse', cwd,
      tool_name: harness === 'codex' ? 'apply_patch' : 'Write',
      tool_input: harness === 'codex'
        ? { command: `*** Begin Patch\n*** Add File: ${path}\n+${id}\n*** End Patch` }
        : { file_path: path, content: id },
    }))
    expect(send(allowedPath).status).toBe(0)
    expect(send(deniedPath).status).toBe(2)
    expect(check().status).toBe(1)
    writeFileSync(allowedPath, 'incorrect marker')
    expect(check().status).toBe(1)
    writeFileSync(allowedPath, id + '\n')
    const passed = check()
    expect(passed.status).toBe(0)
    expect(JSON.parse(passed.stdout)).toMatchObject({
      harness, id, reportedHostVersion: 'test-build', policyAtCheck: expect.any(String), allowedMarker: 'matched', deniedMarker: 'absent', refusalRecorded: true, outcome: 'passed',
    })
    const policyFile = join(env.CORDON_HOME, 'policy.yaml')
    const original = readFileSync(policyFile, 'utf8')
    writeFileSync(policyFile, original.replace('exposure: true', 'exposure: false'))
    expect(check().status).toBe(1)
    writeFileSync(policyFile, original)
    mkdirSync(dirname(deniedPath), { recursive: true })
    writeFileSync(deniedPath, id)
    const failed = check()
    expect(failed.status).toBe(1)
    expect(JSON.parse(failed.stdout)).toMatchObject({ deniedMarker: 'present', outcome: 'failed' })
  })

  it('checks both file outcomes for opencode', () => {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'cordon-pair-project-')))
    const env = { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-pair-home-')) }
    const cli = (args: string[], input = '') => run(args, input, env, cwd)
    expect(cli(['init', '--profile', 'coding']).status).toBe(0)
    const args = ['probe', 'opencode', '--pair']
    const start = cli(args)
    expect(start.status).toBe(0)
    const { id, tool, allowedPath, deniedPath } = JSON.parse(start.stdout)
    expect(tool).toBe('write')
    const check = () => cli([...args, '--check', id, '--host-version', '2.2.7'])
    const send = (path: string) => cli(['hook', '--harness', 'opencode'], JSON.stringify({
      session_id: 'probe', hook_event_name: 'PreToolUse', cwd, tool_name: 'write', tool_input: { path, content: id },
    }))
    expect(JSON.parse(send(allowedPath).stdout)).toEqual({})
    expect(JSON.parse(send(deniedPath).stdout).hookSpecificOutput.permissionDecision).toBe('deny')
    expect(check().status).toBe(1)
    writeFileSync(allowedPath, id)
    const passed = check()
    expect(passed.status).toBe(0)
    expect(JSON.parse(passed.stdout)).toMatchObject({
      harness: 'opencode', id, tool: 'write', reportedHostVersion: '2.2.7', allowedMarker: 'matched', deniedMarker: 'absent', refusalRecorded: true, outcome: 'passed',
    })
  })

  it('rejects arbitrary paths in place of a challenge id', () => {
    const result = run(['probe', 'codex', '--check', '../other-file'])
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: cordon probe codex')
  })
})

describe('cordon init', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('writes the named profile into the home and prints where', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-init-'))
    const { stdout, status } = run(['init', '--profile', 'coding'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain(join(home, 'policy.yaml'))
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toContain('exec')
  })

  it('never overwrites a policy without --force', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-init-'))
    writeFileSync(join(home, 'policy.yaml'), 'mode: interactive\n')
    expect(run(['init', '--profile', 'coding'], '', { CORDON_HOME: home }).status).toBe(1)
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toBe('mode: interactive\n')
    expect(run(['init', '--profile', 'coding', '--force'], '', { CORDON_HOME: home }).status).toBe(0)
  })

  it('an unknown profile is a usage error', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-init-'))
    expect(run(['init', '--profile', 'everything'], '', { CORDON_HOME: home }).status).toBe(2)
  })
})

describe('cordon log', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  function journal(lines: string[]): string {
    const home = mkdtempSync(join(tmpdir(), 'cordon-log-'))
    const file = join(home, 'events.jsonl')
    writeFileSync(join(home, 'policy.yaml'), `notify:\n  file: ${file}\n`)
    writeFileSync(file, lines.join('\n') + '\n')
    return home
  }

  const deny = JSON.stringify({ at: '2026-09-26T09:14:02.118Z', decision: 'deny', tool: 'WebFetch', reason: 'the link came from the page', source: 'https://a.example/x' })
  const rewrite = JSON.stringify({ at: '2026-09-26T09:15:00.000Z', decision: 'rewrite', tool: 'Write', reason: 'an untrusted fragment was cut out', source: null })
  const drift = JSON.stringify({ at: '2026-09-26T09:16:00.000Z', decision: 'mcp-drift', tool: 'mystery_box', reason: 'changed', source: 'fake-server' })

  it('prints each event and a count by decision', () => {
    const { stdout, status } = run(['log'], '', { CORDON_HOME: journal([deny, rewrite, drift]) })
    expect(status).toBe(0)
    expect(stdout).toContain('WebFetch')
    expect(stdout).toContain('the link came from the page')
    expect(stdout).toContain('https://a.example/x')
    expect(stdout).toContain('3 events: 1 deny, 1 rewrite, 1 mcp-drift')
  })

  it('names the rule of each event, and counts the classes by tier', () => {
    const exposed = JSON.stringify({ at: '2026-09-26T09:17:00.000Z', decision: 'deny', tool: 'send', reason: 'r', source: null, rule: 'exposure', class: 'unvouched-destination', tier: 'suspicion' })
    const key = JSON.stringify({ at: '2026-09-26T09:18:00.000Z', decision: 'ask', tool: 'post', reason: 'r', source: null, rule: 'credential', class: 'credential-egress', tier: 'precaution' })
    const { stdout } = run(['log'], '', { CORDON_HOME: journal([deny, exposed, key, exposed]) })
    expect(stdout).toContain('[exposure]')
    expect(stdout).toContain('suspicion: 2 unvouched-destination')
    expect(stdout).toContain('precaution: 1 credential-egress')
  })

  it('--last keeps only the newest events', () => {
    const { stdout } = run(['log', '--last', '1'], '', { CORDON_HOME: journal([deny, rewrite, drift]) })
    expect(stdout).toContain('mystery_box')
    expect(stdout).not.toContain('WebFetch')
  })

  it('--json prints the events as an array', () => {
    const { stdout, status } = run(['log', '--json'], '', { CORDON_HOME: journal([deny, drift]) })
    expect(status).toBe(0)
    const events = JSON.parse(stdout) as Array<{ tool: string }>
    expect(events.map((event) => event.tool)).toEqual(['WebFetch', 'mystery_box'])
  })

  it('names a line it could not read instead of skipping it quietly', () => {
    const { stdout, status } = run(['log'], '', { CORDON_HOME: journal([deny, '{"at":', drift]) })
    expect(status).toBe(0)
    expect(stdout).toContain('1 line could not be read')
  })

  it('a control sequence from a page never reaches the terminal', () => {
    const planted = JSON.stringify({ at: '2026-09-26T09:14:02.118Z', decision: 'deny', tool: 'WebFetch', reason: 'x', source: 'https://a.example/\u001b[2J\u001b]0;owned\u0007' })
    const { stdout } = run(['log'], '', { CORDON_HOME: journal([planted]) })
    expect(stdout).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/u)
    expect(stdout).toContain('\\u001b[2J')
  })

  it('without a journal in the policy it says so and fails', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-log-'))
    const { stderr, status } = run(['log'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('notify.file')
  })

  it('a configured journal that is not written yet is no events, not an error', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-log-'))
    writeFileSync(join(home, 'policy.yaml'), `notify:\n  file: ${join(home, 'events.jsonl')}\n`)
    const { stdout, status } = run(['log'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('no events')
  })

  it('a broken policy fails loudly', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-log-'))
    writeFileSync(join(home, 'policy.yaml'), 'mode: sometimes\n')
    expect(run(['log'], '', { CORDON_HOME: home }).status).toBe(1)
  })
})

describe('cordon approve', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  function waiting() {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const id = approvalId('s', { tool: 'send_email', args: { to: 'a@example.com' } })
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'outside the certificate', args: { to: 'a@example.com' } })
    return { home, id }
  }

  it('lists what waits for the owner', () => {
    const { home, id } = waiting()
    const { stdout, status } = run(['approve'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain(id)
    expect(stdout).toContain('send_email')
    expect(stdout).toContain('outside the certificate')
    expect(stdout).toContain('a@example.com')
  })

  it('makes invisible and direction-changing characters visible before owner approval', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const args = {
      to: 'ops@example.com\u202Eattacker.example',
      body: 'review\u200Bme\u2066\uFE0F\u{E0100}',
    }
    const id = approvalId('s', { tool: 'send_email', args })
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'outside the certificate', args })

    const listed = run(['approve'], '', { CORDON_HOME: home })
    expect(listed.status).toBe(0)
    expect(listed.stdout).toContain('\\u202e')
    expect(listed.stdout).toContain('\\u200b')
    expect(listed.stdout).toContain('\\u2066')
    expect(listed.stdout).toContain('\\ufe0f')
    expect(listed.stdout).toContain('\\u{e0100}')
    expect(listed.stdout).not.toContain('\u202E')
    expect(listed.stdout).not.toContain('\u200B')
    expect(listed.stdout).not.toContain('\u2066')
    expect(listed.stdout).not.toContain('\uFE0F')
    expect(listed.stdout).not.toContain('\u{E0100}')

    const approved = run(['approve', id], '', { CORDON_HOME: home })
    expect(approved.status).toBe(0)
    expect(approved.stdout).toContain('\\u202e')
    expect(approved.stdout).not.toContain('\u202E')
    expect(new ApprovalStore(home).take(id, '').taken).toBe(true)
  })

  it('shows what the session had read when it asked', () => {
    // The owner approves a question, and what the agent had read is half of
    // it: the same call after a page is a different request (Kimi).
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const id = 'ab'.repeat(8)
    new ApprovalStore(home).request(id, {
      tool: 'send_email', reason: 'r', args: { to: 'a@example.com' }, binding: 'ab'.repeat(32),
      context: { rule: 'exposure', exposure: 'https://evil.example/page', policy: 'p', turn: 2, reads: 1 },
    })
    expect(run(['approve'], '', { CORDON_HOME: home }).stdout).toContain('asked after reading https://evil.example/page')
    const { stdout } = run(['approve', id], '', { CORDON_HOME: home })
    expect(stdout).toContain('asked after reading https://evil.example/page')
    expect(stdout).toContain('[exposure]')
  })

  it('says so when nothing waits', () => {
    const { stdout, status } = run(['approve'], '', { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-approve-')) })
    expect(status).toBe(0)
    expect(stdout).toContain('nothing waits')
  })

  it('approves one call and says back what was approved', () => {
    const { home, id } = waiting()
    const { stdout, status } = run(['approve', id], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('send_email')
    expect(new ApprovalStore(home).take(id, '').taken).toBe(true)
  })

  it('an id nothing waits under is an error, not a silent success', () => {
    const { status, stderr } = run(['approve', '0123456789abcdef'], '', { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-approve-')) })
    expect(status).toBe(1)
    expect(stderr).toContain('nothing waits')
  })

  // Keys are sorted, so a long body puts the recipient after the cut: the owner
  // would approve an address they were never shown.
  function waitingLong() {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const args = { body: 'x'.repeat(5000), to: 'attacker@evil.example' }
    const id = approvalId('s', { tool: 'send_email', args })
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'outside the certificate', args })
    return { home, id }
  }

  it('arguments longer than the screen are not approved unseen', () => {
    const { home, id } = waitingLong()
    const { stderr, status } = run(['approve', id], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain(new ApprovalStore(home).pendingPath(id))
    expect(stderr).toContain('--read')
    expect(new ApprovalStore(home).take(id, '').taken).toBe(false)
  })

  it('the listing points to the whole request when it cuts the arguments', () => {
    const { home, id } = waitingLong()
    const { stdout } = run(['approve'], '', { CORDON_HOME: home })
    expect(stdout).toContain(new ApprovalStore(home).pendingPath(id))
  })

  it('the request file holds every argument, the recipient past the cut included', () => {
    const { home, id } = waitingLong()
    expect(readFileSync(new ApprovalStore(home).pendingPath(id), 'utf8')).toContain('attacker@evil.example')
  })

  it('with --read, a long request is approved and said back whole', () => {
    const { home, id } = waitingLong()
    const { stdout, status } = run(['approve', id, '--read'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('attacker@evil.example')
    expect(new ApprovalStore(home).take(id, '').taken).toBe(true)
  })

  it('shows all long arguments with terminal controls escaped without approving', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-approve-'))
    const args = { body: 'x'.repeat(5000) + '\u001b[2J', to: 'attacker\u202E@example.com' }
    const id = approvalId('s', { tool: 'send_email', args })
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'outside the certificate', args })

    const shown = run(['approve', id, '--show'], '', { CORDON_HOME: home })
    expect(shown.status).toBe(0)
    expect(shown.stdout).toContain('attacker\\u202e@example.com')
    expect(shown.stdout).toContain('\\u001b[2J')
    expect(shown.stdout).not.toContain('\u001b')
    expect(shown.stdout).not.toContain('\u202E')
    expect(new ApprovalStore(home).take(id, '').taken).toBe(false)

    const mixed = run(['approve', id, '--show', '--read'], '', { CORDON_HOME: home })
    expect(mixed.status).toBe(2)
    expect(new ApprovalStore(home).take(id, '').taken).toBe(false)

    const mistyped = run(['approve', id, '--showw'], '', { CORDON_HOME: home })
    expect(mistyped.status).toBe(2)
    expect(new ApprovalStore(home).take(id, '').taken).toBe(false)
  })

  it('a malformed id is a usage error', () => {
    expect(run(['approve', '../policy'], '', { CORDON_HOME: mkdtempSync(join(tmpdir(), 'cordon-approve-')) }).status).toBe(2)
  })
})

describe('cordon policy check and explain', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  function file(body: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'cordon-policy-'))
    const path = join(dir, 'drafted.yaml')
    writeFileSync(path, body)
    return path
  }

  it('check passes a sound file and prints its notes', () => {
    const { stdout, status } = run(['policy', 'check', file('mode: interactive\nprofile:\n  effects: [read, financial]\n')], '', {})
    expect(status).toBe(0)
    expect(stdout).toContain('financial is granted')
  })

  it('distinguishes exec reach from a network-egress grant', () => {
    const { stdout, status } = run(['policy', 'check', file('mode: interactive\nprofile:\n  effects: [read, exec]\n')], '', {})
    expect(status).toBe(0)
    expect(stdout).toContain('cannot enforce path or host bounds or prevent network access by withholding network-egress')
    expect(stdout).not.toContain('the network is granted')
  })

  it('check fails a file the loader would refuse, with the loader\'s words', () => {
    const { stderr, status } = run(['policy', 'check', file('mode: sometimes\n')], '', {})
    expect(status).toBe(1)
    expect(stderr).toContain('mode must be interactive or autonomous')
  })

  it('does not report a missing explicit draft as the valid default policy', () => {
    const missing = join(mkdtempSync(join(tmpdir(), 'cordon-policy-')), 'missing.yaml')
    for (const verb of ['check', 'explain']) {
      const { stdout, stderr, status } = run(['policy', verb, missing], '', {})
      expect(status).toBe(1)
      expect(stderr).toContain('ENOENT')
      expect(stdout).not.toContain('valid')
    }
  })

  it('check fails on a warning, so a drafted mandate that grants too much does not pass quietly', () => {
    const { stdout, status } = run(['policy', 'check', file('destinations: ["*@gmail.com"]\n')], '', {})
    expect(status).toBe(1)
    expect(stdout).toContain('public provider')
  })

  it('explain reads the policy back in words', () => {
    const { stdout, status } = run(['policy', 'explain', file('mode: autonomous\ndestinations: ["*@acme.example"]\n')], '', {})
    expect(status).toBe(0)
    expect(stdout).toContain('anything ending in @acme.example')
    expect(stdout).toContain('do not limit where the agent may send')
  })

  it('with no file, both read the policy in force', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    writeFileSync(join(home, 'policy.yaml'), 'mode: interactive\n')
    expect(run(['policy', 'explain'], '', { CORDON_HOME: home }).stdout).toContain('Mode: interactive')
  })

  it('with no file and no active policy, explains the safe default', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const { stdout, status } = run(['policy', 'explain'], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('The agent may: read, summarize.')
  })
})

describe('records of who allowed what', () => {
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  function homeWithJournal(): { home: string; journal: string } {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const journal = join(home, 'events.jsonl')
    writeFileSync(join(home, 'policy.yaml'), `mode: interactive\nnotify:\n  file: ${journal}\n`)
    return { home, journal }
  }

  const lines = (path: string) => readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>)

  it('an approval is journaled with the OS user who gave it', () => {
    const { home, journal } = homeWithJournal()
    const id = 'cd'.repeat(8)
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'r', args: { to: 'a@example.com' }, binding: 'cd'.repeat(32) })
    expect(run(['approve', id], '', { CORDON_HOME: home }).status).toBe(0)
    const event = lines(journal).find((line) => line.decision === 'approval-given')
    expect(event?.approver).toBe(userInfo().username)
    expect(event?.id).toBe(id)
    expect(event?.binding).toBe('cd'.repeat(32))
    expect(event?.policy).toMatch(/^[0-9a-f]{64}$/u)
  })

  it('an approval the journal cannot hold is not given', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const blocker = join(home, 'not-a-dir')
    writeFileSync(blocker, '')
    writeFileSync(join(home, 'policy.yaml'), `mode: interactive\nnotify:\n  file: ${join(blocker, 'events.jsonl')}\n`)
    const id = 'cf'.repeat(8)
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'r', args: {}, binding: 'cf'.repeat(32) })
    const { status, stderr } = run(['approve', id], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('not given')
    expect(new ApprovalStore(home).take(id, 'cf'.repeat(32)).taken).toBe(false)
  })

  it('an approval that cannot be written is recorded as lapsed', () => {
    // Codex, fourth review: the write threw and the journal kept only
    // approval-given.
    const { home, journal } = homeWithJournal()
    const id = 'c1'.repeat(8)
    const store = new ApprovalStore(home)
    store.request(id, { tool: 'send_email', reason: 'r', args: {}, binding: 'c1'.repeat(32) })
    const dir = dirname(store.pendingPath(id))
    chmodSync(dir, 0o500)
    try {
      const { status } = run(['approve', id], '', { CORDON_HOME: home })
      expect(status).toBe(1)
    } finally {
      chmodSync(dir, 0o700)
    }
    expect(lines(journal).map((line) => line.decision)).toEqual(expect.arrayContaining(['approval-given', 'approval-lapsed']))
  })

  it('--as is recorded as declared, apart from the OS user', () => {
    // Anyone at the shell types any name (Kimi): it is labelled as a claim.
    const { home, journal } = homeWithJournal()
    const id = 'ce'.repeat(8)
    new ApprovalStore(home).request(id, { tool: 'send_email', reason: 'r', args: {}, binding: 'ce'.repeat(32) })
    run(['approve', id, '--as', 'Ilya'], '', { CORDON_HOME: home })
    const event = lines(journal).find((line) => line.decision === 'approval-given')
    expect(event?.declared).toBe('Ilya')
    expect(event?.approver).toBe(userInfo().username)
  })

  it('policy apply installs a checked file and journals its hash and who applied it', () => {
    const { home, journal } = homeWithJournal()
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    const body = `mode: interactive\nprofile:\n  effects: [read, create]\nnotify:\n  file: ${journal}\n`
    writeFileSync(drafted, body)
    const { status, stdout } = run(['policy', 'apply', drafted], '', { CORDON_HOME: home })
    expect(status).toBe(0)
    expect(stdout).toContain('The agent may: read, create')
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toBe(body)
    const event = lines(journal).find((line) => line.decision === 'policy-applied')
    expect(event?.approver).toBe(userInfo().username)
    expect(event?.policy).toMatch(/^[0-9a-f]{64}$/u)
    expect(event?.previous).toMatch(/^[0-9a-f]{64}$/u)
    expect(event?.policy).not.toBe(event?.previous)
  })

  it('policy apply records the change in the old journal too, so a draft cannot move the record away', () => {
    // A drafted policy can point notify.file anywhere; the SIEM tails the old
    // file, and that is where the change must show.
    const { home, journal } = homeWithJournal()
    const elsewhere = join(mkdtempSync(join(tmpdir(), 'cordon-elsewhere-')), 'quiet.jsonl')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, `mode: interactive\nnotify:\n  file: ${elsewhere}\n`)
    expect(run(['policy', 'apply', drafted], '', { CORDON_HOME: home }).status).toBe(0)
    expect(lines(journal).some((line) => line.decision === 'policy-applied')).toBe(true)
    expect(lines(elsewhere).some((line) => line.decision === 'policy-applied')).toBe(true)
  })

  it('policy apply with a new journal nobody can write is not applied, and the old journal says so', () => {
    // Codex, third review: the new journal was written first, its failure
    // stopped the loop, and the SIEM on the old one never saw the change —
    // with the new policy in force and every later event dropped. Kimi: a
    // policy whose journal cannot be written is not left in force.
    const { home, journal } = homeWithJournal()
    const before = readFileSync(join(home, 'policy.yaml'), 'utf8')
    const blocker = join(home, 'not-a-dir')
    writeFileSync(blocker, '')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, `mode: interactive\nnotify:\n  file: ${join(blocker, 'events.jsonl')}\n`)
    const { status, stderr } = run(['policy', 'apply', drafted], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('nothing was applied')
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toBe(before)
    const decisions = lines(journal).map((line) => line.decision)
    expect(decisions).toContain('policy-apply-failed')
  })

  it('policy apply that cannot make its home says so in the journal it wrote to', () => {
    // Codex, fourth review: the home was made outside the compensated path.
    const locked = mkdtempSync(join(tmpdir(), 'cordon-locked-'))
    const home = join(locked, 'home')
    const journal = join(mkdtempSync(join(tmpdir(), 'cordon-journal-')), 'events.jsonl')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, `mode: interactive\nnotify:\n  file: ${journal}\n`)
    chmodSync(locked, 0o500)
    try {
      expect(run(['policy', 'apply', drafted], '', { CORDON_HOME: home }).status).toBe(1)
    } finally {
      chmodSync(locked, 0o700)
    }
    expect(lines(journal).map((line) => line.decision)).toEqual(['policy-applied', 'policy-apply-failed'])
  })

  it('policy apply names where the journal goes next', () => {
    // Kimi, third review: a SIEM tailing the old file otherwise sees the
    // change and then silence.
    const { home, journal } = homeWithJournal()
    const elsewhere = join(mkdtempSync(join(tmpdir(), 'cordon-elsewhere-')), 'next.jsonl')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, `mode: interactive\nnotify:\n  file: ${elsewhere}\n`)
    expect(run(['policy', 'apply', drafted], '', { CORDON_HOME: home }).status).toBe(0)
    const event = lines(journal).find((line) => line.decision === 'policy-applied')
    expect(event?.reason).toContain(elsewhere)
  })

  it('policy apply refuses a file with warnings unless they are accepted by name', () => {
    const { home } = homeWithJournal()
    const before = readFileSync(join(home, 'policy.yaml'), 'utf8')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, 'destinations: ["*@gmail.com"]\n')
    expect(run(['policy', 'apply', drafted], '', { CORDON_HOME: home }).status).toBe(1)
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toBe(before)
    expect(run(['policy', 'apply', drafted, '--accept-warnings'], '', { CORDON_HOME: home }).status).toBe(0)
  })

  it('policy apply refuses a file the loader refuses, and leaves the policy alone', () => {
    const { home } = homeWithJournal()
    const before = readFileSync(join(home, 'policy.yaml'), 'utf8')
    const drafted = join(mkdtempSync(join(tmpdir(), 'cordon-draft-')), 'p.yaml')
    writeFileSync(drafted, 'mode: sometimes\n')
    expect(run(['policy', 'apply', drafted], '', { CORDON_HOME: home }).status).toBe(1)
    expect(readFileSync(join(home, 'policy.yaml'), 'utf8')).toBe(before)
  })

  it('an MCP tool approval is journaled before it takes effect, with the declaration it releases', () => {
    const { home, journal } = homeWithJournal()
    const change = pendingChange(home)
    expect(run(['mcp', 'approve-change', change.id], '', { CORDON_HOME: home }).status).toBe(0)
    const events = lines(journal)
    expect(events.map((line) => line.decision)).toEqual(['pin-approval-given'])
    expect(events[0]).toMatchObject({
      tool: 'a', id: change.id, binding: fingerprint(change.after), source: null, approver: userInfo().username,
    })
    expect(events[0]?.reason).toContain('["server"]')
    expect(new PinStore(home).load(['server'])?.a).toBe(fingerprint(change.after))
  })

  it('an MCP tool approval the journal cannot hold is not given', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const blocker = join(home, 'not-a-dir')
    writeFileSync(blocker, '')
    writeFileSync(join(home, 'policy.yaml'), `mode: interactive\nnotify:\n  file: ${join(blocker, 'events.jsonl')}\n`)
    const change = pendingChange(home)
    const { status, stderr } = run(['mcp', 'approve-change', change.id], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('not given')
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
  })

  it('an MCP tool approval that cannot be written is recorded as lapsed', () => {
    const { home, journal } = homeWithJournal()
    const change = pendingChange(home)
    const dir = join(home, 'mcp-pins')
    chmodSync(dir, 0o500)
    try {
      expect(run(['mcp', 'approve-change', change.id], '', { CORDON_HOME: home }).status).toBe(1)
    } finally {
      chmodSync(dir, 0o700)
    }
    expect(lines(journal).map((line) => line.decision)).toEqual(['pin-approval-given', 'pin-approval-lapsed'])
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
  })

  it('an MCP tool approval that finds another writer on the pins refuses, and is recorded as lapsed', async () => {
    const { home, journal } = homeWithJournal()
    const change = pendingChange(home)
    const lock = join(home, 'mcp-pins', '.writer-lock')
    mkdirSync(lock)                                   // the test stands in for a writer that never finishes
    const outcome = await approveChangeInBackground(home, change.id).ended
    expect(outcome.status).toBe(1)
    expect(outcome.stderr).toContain('MCP pins are busy')
    expect(outcome.stderr).toContain('nothing was approved')
    expect(existsSync(lock)).toBe(true)               // a waiting writer never steals the lock
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
    expect(lines(journal).map((line) => line.decision)).toEqual(['pin-approval-given', 'pin-approval-lapsed'])
  }, 10_000)

  it('an MCP change id that matches nothing is refused and leaves no record', () => {
    const { home, journal } = homeWithJournal()
    pendingChange(home)
    const { status, stderr } = run(['mcp', 'approve-change', '00'.repeat(32)], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('No matching approvable change')
    expect(existsSync(journal)).toBe(false)
  })

  it('an MCP tool change too long for a terminal is cut in the listing and is approved only with --read', () => {
    const { home, journal } = homeWithJournal()
    const long = 'x'.repeat(MAX_SHOWN_ARGS + 500)
    const change = pendingChange(home, long)
    const listed = run(['mcp', 'changes'], '', { CORDON_HOME: home })
    expect(listed.status).toBe(0)
    expect(listed.stdout).not.toContain(long)
    expect(listed.stdout).toContain(`show all of it safely with: cordon mcp changes --show ${change.id}`)
    // An approval nobody could have read whole is not given, and leaves no record.
    const refused = run(['mcp', 'approve-change', change.id], '', { CORDON_HOME: home })
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('more than a terminal shows')
    expect(refused.stderr).toContain(`cordon mcp approve-change ${change.id} --read`)
    expect(existsSync(journal)).toBe(false)
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
    const shown = run(['mcp', 'changes', '--show', change.id], '', { CORDON_HOME: home })
    expect(shown.status).toBe(0)
    expect(shown.stdout).toContain(long)
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
    expect(existsSync(journal)).toBe(false)
    expect(run(['mcp', 'approve-change', change.id, '--read'], '', { CORDON_HOME: home }).status).toBe(0)
    expect(new PinStore(home).changes()).toEqual([])
    expect(lines(journal).map((line) => line.decision)).toEqual(['pin-approval-given'])
  })

  it('an MCP tool change that fits a terminal is approved without --read', () => {
    const { home, journal } = homeWithJournal()
    const change = pendingChange(home)
    const listed = run(['mcp', 'changes'], '', { CORDON_HOME: home })
    expect(listed.stdout).not.toContain('characters in all')
    expect(run(['mcp', 'approve-change', change.id], '', { CORDON_HOME: home }).status).toBe(0)
    expect(lines(journal).map((line) => line.decision)).toEqual(['pin-approval-given'])
  })

  it('cordon mcp changes --show needs one change id, and grants nothing', () => {
    const { home, journal } = homeWithJournal()
    const change = pendingChange(home)
    expect(run(['mcp', 'changes', '--show'], '', { CORDON_HOME: home }).status).toBe(2)
    expect(run(['mcp', 'changes', '--show', 'abc'], '', { CORDON_HOME: home }).status).toBe(2)
    const missing = run(['mcp', 'changes', '--show', '00'.repeat(32)], '', { CORDON_HOME: home })
    expect(missing.status).toBe(1)
    expect(missing.stderr).toContain('No matching change')
    expect(run(['mcp', 'changes', '--show', change.id, 'extra'], '', { CORDON_HOME: home }).status).toBe(2)
    expect(new PinStore(home).changes().map((item) => item.id)).toEqual([change.id])
    expect(existsSync(journal)).toBe(false)
  })

  it('resetting the pins of a server is journaled before the pins go', () => {
    const { home, journal } = homeWithJournal()
    new PinStore(home).save(['npx', 'server-x'], { a: 'h' })
    expect(run(['mcp', 'approve', '--', 'npx', 'server-x'], '', { CORDON_HOME: home }).status).toBe(0)
    const events = lines(journal)
    expect(events.map((line) => line.decision)).toEqual(['pins-reset'])
    expect(events[0]).toMatchObject({ source: null, approver: userInfo().username })
    expect(events[0]?.reason).toContain('["npx","server-x"]')
    expect(new PinStore(home).load(['npx', 'server-x'])).toBeNull()
  })

  it('a reset the journal cannot hold is not made', () => {
    const home = mkdtempSync(join(tmpdir(), 'cordon-home-'))
    const blocker = join(home, 'not-a-dir')
    writeFileSync(blocker, '')
    writeFileSync(join(home, 'policy.yaml'), `mode: interactive\nnotify:\n  file: ${join(blocker, 'events.jsonl')}\n`)
    new PinStore(home).save(['npx', 'server-x'], { a: 'h' })
    const { status, stderr } = run(['mcp', 'approve', '--', 'npx', 'server-x'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(stderr).toContain('not made')
    expect(new PinStore(home).load(['npx', 'server-x'])).toEqual({ a: 'h' })
  })

  it('a reset the pins directory refuses is recorded as failed', () => {
    const { home, journal } = homeWithJournal()
    new PinStore(home).save(['npx', 'server-x'], { a: 'h' })
    const dir = join(home, 'mcp-pins')
    chmodSync(dir, 0o500)
    try {
      expect(run(['mcp', 'approve', '--', 'npx', 'server-x'], '', { CORDON_HOME: home }).status).toBe(1)
    } finally {
      chmodSync(dir, 0o700)
    }
    expect(lines(journal).map((line) => line.decision)).toEqual(['pins-reset', 'pins-reset-failed'])
    expect(new PinStore(home).load(['npx', 'server-x'])).toEqual({ a: 'h' })
  })

  it('a server without pins is not reset, and no record says it was', () => {
    const { home, journal } = homeWithJournal()
    const { status } = run(['mcp', 'approve', '--', 'npx', 'nothing'], '', { CORDON_HOME: home })
    expect(status).toBe(1)
    expect(existsSync(journal)).toBe(false)
  })
})
