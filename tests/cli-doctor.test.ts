import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { ensureBuiltCli } from './support/built-cli.js'
import { doctor } from '../src/cli.js'
import { MemoryLedger } from '../src/session/memory.js'

function home(): string {
  return mkdtempSync(join(tmpdir(), 'cordon-doctor-'))
}

/** Directories stripped of write permission: it must be given back. */
const locked: string[] = []

afterEach(() => {
  for (const dir of locked.splice(0)) chmodSync(dir, 0o700)
})

describe('cordon doctor', () => {
  it('reports the default policy', () => {
    const report = doctor(home())
    expect(report.policySource).toBe('default')
    expect(report.mode).toBe('autonomous')
    expect(report.effects).toEqual(['read', 'summarize'])
    expect(report.credentialsOutbound).toBe('review')
  })

  it('reports deny when recognized outbound credentials are always refused', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'credentials: { outbound: deny }\n')
    expect(doctor(dir).credentialsOutbound).toBe('deny')
  })

  it("sees the user's policy", () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'mode: interactive\n')
    expect(doctor(dir).policySource).toContain('policy.yaml')
    expect(doctor(dir).mode).toBe('interactive')
  })

  it('warns about autonomous mode without notification', () => {
    const report = doctor(home())
    expect(report.warnings.some((w) => w.includes('notification'))).toBe(true)
  })

  it('runs the self-check on an attack sample', () => {
    const report = doctor(home())
    expect(report.selfCheck).toBe('ok')
  })
})

describe('cordon doctor: warnings', () => {
  it('warns about exec in the profile', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'profile:\n  effects: [read, exec]\n')
    expect(doctor(dir).warnings.some((w) => w.includes('exec'))).toBe(true)
  })

  it('warns about trusted sources with no declared tools', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'trustedSources:\n  - /Users/name/project\n')
    expect(doctor(dir).warnings.some((w) => w.includes('trustedSources'))).toBe(true)
  })

  it('file notification removes the autonomous-mode warning', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), `notify:\n  file: ${join(dir, 'events.jsonl')}\n`)
    expect(doctor(dir).warnings.some((w) => w.includes('notification'))).toBe(false)
  })

  it('a webhook does not pass for a notification channel', () => {
    // It used to. The field was accepted, counted as a channel, and nothing
    // was ever delivered to it, so the warning about autonomous mode without
    // notification disappeared while the notification did too.
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'notify:\n  webhook: https://example.test/hook\n')
    const report = doctor(dir)
    expect(report.warnings.some((w) => w.includes('webhook'))).toBe(true)
    expect(report.selfCheck).toBe('broken')
  })

  it('does not warn about notification in interactive mode', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'mode: interactive\n')
    expect(doctor(dir).warnings.some((w) => w.includes('notification'))).toBe(false)
  })

  it('says what quarantine in autonomous mode rests on, and where it was measured', () => {
    // Claude Code 2.1.236 was measured to apply updatedInput without a
    // permissionDecision, so the old wording — that nobody knows — is no
    // longer true. Dropping the warning outright would be the other error:
    // Cordon ships a second adapter where this has not been measured at all,
    // and a reader of doctor's output has no way to tell which harness the
    // silence covers.
    const warning = doctor(home()).warnings.find((w) => w.includes('updatedInput'))
    expect(warning).toBeDefined()
    expect(warning).toContain('Claude Code')
    expect(warning).toContain('Gemini CLI')
  })
})

describe('cordon doctor: a broken installation', () => {
  it('an unreadable policy is a breakage report, not an exception', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'mode: [not a string\n')
    const report = doctor(dir)
    expect(report.selfCheck).toBe('broken')
    expect(report.warnings.join(' ')).toContain('policy.yaml')
    expect(report.credentialsOutbound).toBe('unknown')
  })

  it('a policy with an unknown effect class is a breakage, not silence', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'profile:\n  effects: [read, money]\n')
    const report = doctor(dir)
    expect(report.selfCheck).toBe('broken')
  })

  it('a home directory without write permission is a breakage', () => {
    // Session state lives on disk. Unable to write it, Cordon refuses on
    // every call: fail-closed did fire, but work has stopped, and the user
    // must learn the reason from doctor rather than from the agent.
    const dir = home()
    chmodSync(dir, 0o500)
    locked.push(dir)
    const report = doctor(dir)
    expect(report.warnings.some((w) => w.includes('write permission'))).toBe(true)
  })

  it("the self-check leaves no traces in the user's home directory", () => {
    // The self-check drives real events through the real path. Doing that in
    // live session state is not allowed: doctor must answer a question about
    // the state of the installation rather than change it.
    const dir = home()
    doctor(dir)
    expect(existsSync(join(dir, 'sessions'))).toBe(false)
  })
})

describe('cordon doctor: printing for the human', () => {
  // The printed output comes from dist/cli.js started as a separate process,
  // and on a fresh clone that file has not been built yet.
  beforeAll(() => {
    ensureBuiltCli()
  }, 60_000)

  it('says out loud that it does not check the wiring', () => {
    // "self-check: ok" without that caveat reads as "the defence is in
    // place". A hook the harness never calls looks from the outside like a
    // hook that had no reason to fire.
    const dir = home()
    const out = execFileSync('node', [join(process.cwd(), 'plugin', 'dist', 'cli.js'), 'doctor'], {
      input: '',
      env: { ...process.env, CORDON_HOME: dir },
      encoding: 'utf8',
    })
    expect(out).toContain('self-check: ok')
    expect(out).toContain('/hooks')
    expect(out).toContain('Codex CLI')
    expect(out).toContain('trust')
    expect(out).toContain('--disable shell_tool')
  })

  it('non-zero exit code only on a breakage', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'mode: [not a string\n')
    let code = 0
    try {
      execFileSync('node', [join(process.cwd(), 'plugin', 'dist', 'cli.js'), 'doctor'], {
        input: '',
        env: { ...process.env, CORDON_HOME: dir },
        encoding: 'utf8',
      })
    } catch (error) {
      code = (error as { status: number }).status
    }
    expect(code).toBe(1)
  })
})

describe('doctor: the exposure valve', () => {
  it('names the exposure state instead of staying silent about it', () => {
    // A switched-off exposure rule is indistinguishable from the outside from
    // a session that simply read nothing untrusted: either way nothing
    // escalates. That is exactly the ambiguity doctor removes.
    const dir = mkdtempSync(join(tmpdir(), 'cordon-doctor-'))
    expect(doctor(dir).exposure).toBe(true)

    writeFileSync(join(dir, 'policy.yaml'), 'exposure: false\n')
    expect(doctor(dir).exposure).toBe(false)
  })

  it('warns when exposure is switched off, with the price named', () => {
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'exposure: false\n')
    expect(doctor(dir).warnings.some((w) => w.includes('exposure'))).toBe(true)
  })
})

describe('doctor: the third axis', () => {  it('names the footer state instead of staying silent about it', () => {
    // A switched-off footer is indistinguishable from the outside from a
    // footer that has nothing to say. That is exactly the ambiguity doctor
    // removes.
    const dir = mkdtempSync(join(tmpdir(), 'cordon-doctor-'))
    expect(doctor(dir).footer).toBe(true)

    writeFileSync(join(dir, 'policy.yaml'), 'output:\n  footer: false\n')
    expect(doctor(dir).footer).toBe(false)
  })
})

describe('doctor: the default source view', () => {
  it('names the effective MCP default as a field of the report', () => {
    // The human should not have to learn the default from the source:
    // whether the hidden layer is stripped from an MCP server's result
    // depends on it.
    expect(doctor(home()).mcpView).toBe('source')
  })

  it('prints the default out loud', () => {
    const dir = home()
    const out = execFileSync('node', [join(process.cwd(), 'plugin', 'dist', 'cli.js'), 'doctor'], {
      input: '',
      env: { ...process.env, CORDON_HOME: dir },
      encoding: 'utf8',
    })
    expect(out).toContain('source, hidden layer is not stripped')
    expect(out).toContain('toolsReturn')
  })

  it("lists the user's declarations", () => {
    const dir = home()
    writeFileSync(
      join(dir, 'policy.yaml'),
      'toolsReturn:\n  mcp__wb__reviews: rendered\n  mcp__filesystem__read_file: source\n',
    )
    const report = doctor(dir)
    expect(report.declaredViews).toEqual([
      'mcp__filesystem__read_file: source',
      'mcp__wb__reviews: rendered',
    ])
  })

  it('warns when file reading is declared as rendered', () => {
    // Exactly the bug closed earlier: substituting a read result destroys the
    // file's markup when it is written back. The declaration cannot be
    // forbidden, it is deliberate, but staying silent about it is worse.
    const dir = home()
    writeFileSync(join(dir, 'policy.yaml'), 'toolsReturn:\n  Read: rendered\n')
    expect(doctor(dir).warnings.some((w) => w.includes('Read'))).toBe(true)
  })

  it('names both harnesses and how the second is worse than the first', () => {
    // The user picks a harness before installing and learns the difference
    // afterwards. Silence here means promising identical behaviour, which
    // Cordon does not give.
    const report = doctor(home())

    expect(report.harnesses.map((h) => h.name).sort()).toEqual(['claude-code', 'codex', 'deepseek', 'gemini-cli', 'kimi', 'opencode', 'zcode'])

    const gemini = report.harnesses.find((h) => h.name === 'gemini-cli')
    expect(gemini?.limits.join(' ')).toContain('tool result')
    expect(gemini?.limits.length).toBeGreaterThanOrEqual(3)
  })

  it('names what Codex and Kimi do not honour', () => {
    // Measured on live runs (docs/harnesses.md): neither puts a question to
    // anyone, neither applies a rewrite without an allow, and Kimi cannot
    // replace a tool result at all.
    const report = doctor(home())
    const codex = report.harnesses.find((h) => h.name === 'codex')?.limits.join(' ') ?? ''
    const kimi = report.harnesses.find((h) => h.name === 'kimi')?.limits.join(' ') ?? ''
    expect(codex).toMatch(/cordon approve/)
    expect(codex).toMatch(/refused/)
    expect(kimi).toMatch(/cannot replace a tool result/)
    // Kimi's ask was never measured; doctor must not say it was (Codex).
    expect(kimi).toMatch(/not measured/)
    const deepseek = report.harnesses.find((h) => h.name === 'deepseek')?.limits.join(' ') ?? ''
    expect(deepseek).toMatch(/not measured live/)
    expect(deepseek).toMatch(/no message counts as yours/)
    // ZCode, measured live on runtime 0.18.0: no prompt counts as the
    // human's, a result can be neither replaced nor withheld, and a subagent
    // runs with no hooks.
    const zcode = report.harnesses.find((h) => h.name === 'zcode')?.limits.join(' ') ?? ''
    expect(zcode).toMatch(/no message counts as yours/)
    expect(zcode).toMatch(/cannot replace or withhold/)
    expect(zcode).toMatch(/subagent/)
    // OpenCode, measured live on 2.2.7: a question is nobody's, a cleaned
    // result arrives as an error, and a plugin the harness cannot load is
    // skipped without a word.
    const opencode = report.harnesses.find((h) => h.name === 'opencode')?.limits.join(' ') ?? ''
    expect(opencode).toMatch(/no question is put to anyone/)
    expect(opencode).toMatch(/cordon approve/)
    expect(opencode).toMatch(/withheld/)
    expect(opencode).toMatch(/skipped in silence/)
  })

  it("doctor's output states the second harness's limits in words", () => {
    // A field in a structure that is never printed does not help the reader.
    const dir = home()
    const out = execFileSync('node', [join(process.cwd(), 'dist', 'cli.js'), 'doctor'], {
      input: '',
      encoding: 'utf8',
      env: { ...process.env, CORDON_HOME: dir },
    })

    expect(out).toContain('gemini-cli')
    expect(out).toMatch(/tool result/u)
  })
})

describe('doctor: memory written under exposure', () => {
  it('names live entries so the owner can review them', () => {
    // A carried mark escalates calls in sessions that read nothing untrusted;
    // without this line the owner cannot tell why, short of reading the ledger.
    const dir = home()
    new MemoryLedger(dir).record({ target: '/srv/project/CLAUDE.md', source: 'https://evil.example/page', sessionId: 's1' })
    const report = doctor(dir)
    expect(report.memory).toEqual(['/srv/project/CLAUDE.md, written after reading https://evil.example/page'])
    expect(report.warnings.join('\n')).toContain('cordon: trust memory')
  })

  it('says nothing when the ledger is empty', () => {
    const report = doctor(home())
    expect(report.memory).toEqual([])
    expect(report.warnings.join('\n')).not.toContain('trust memory')
  })

  it('a corrupted ledger is a warning and a broken check, not silence', () => {
    const dir = home()
    mkdirSync(join(dir, 'memory'))
    writeFileSync(join(dir, 'memory', 'ledger.json'), '{ not json')
    const report = doctor(dir)
    expect(report.warnings.join('\n')).toContain('memory ledger')
    expect(report.selfCheck).toBe('broken')
  })
})

describe('doctor: MCP pinning', () => {
  it('names the pinning state and how many servers are pinned', () => {
    const dir = home()
    expect(doctor(dir).mcpPin).toEqual({ on: true, servers: 0 })
    mkdirSync(join(dir, 'mcp-pins'))
    writeFileSync(join(dir, 'mcp-pins', 'abc.json'), '{}')
    expect(doctor(dir).mcpPin).toEqual({ on: true, servers: 1 })
    writeFileSync(join(dir, 'policy.yaml'), 'mcp:\n  pin: false\n')
    expect(doctor(dir).mcpPin.on).toBe(false)
  })

  it('names a pin writer lock and how long it has been there, and leaves it alone', () => {
    const dir = home()
    expect(doctor(dir).pinLock).toBeNull()
    mkdirSync(join(dir, 'mcp-pins'))
    const lockPath = join(dir, 'mcp-pins', '.writer-lock')
    mkdirSync(lockPath)                             // the test stands in for a writer that never finished
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000)
    utimesSync(lockPath, twoHoursAgo, twoHoursAgo)
    const report = doctor(dir)
    const lock = report.pinLock
    if (lock === null || lock === 'unknown') throw new Error(`doctor reported ${JSON.stringify(lock)} for a lock that is there`)
    expect(lock.path).toBe(lockPath)
    expect(lock.heldForSeconds).toBeGreaterThanOrEqual(7200)
    expect(lock.heldForSeconds).toBeLessThan(7210)
    const warning = report.warnings.find((w) => w.includes('.writer-lock'))
    expect(warning).toContain('MCP pins are busy')
    expect(warning).toContain('recover-an-interrupted-pin-write')
    expect(warning).toContain('doctor does not remove it')
    // Removing a lock is the owner's act: a tool that did it on its own would
    // steal it from a writer that is merely slow.
    expect(existsSync(lockPath)).toBe(true)
    expect(report.selfCheck).toBe('ok')
  })

  it('says when the pin lock cannot be checked, instead of reporting none', () => {
    const dir = home()
    const pins = join(dir, 'mcp-pins')
    mkdirSync(pins)
    chmodSync(pins, 0o600)
    locked.push(pins)
    const report = doctor(dir)
    expect(report.pinLock).toBe('unknown')
    expect(report.warnings.some((w) => w.includes('pin writer lock could not be checked'))).toBe(true)
  })

  it("prints the lock for the human, in the words 'MCP pins are busy' names", () => {
    const dir = home()
    mkdirSync(join(dir, 'mcp-pins', '.writer-lock'), { recursive: true })
    const out = execFileSync('node', [join(process.cwd(), 'plugin', 'dist', 'cli.js'), 'doctor'], {
      input: '',
      env: { ...process.env, CORDON_HOME: dir },
      encoding: 'utf8',
    })
    expect(out).toContain('warning: the MCP pin writer lock')
    expect(out).toContain('doctor does not remove it')
    expect(out).toContain('self-check: ok')
  })
})
