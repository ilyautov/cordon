import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureBuiltCli } from './support/built-cli.js'

const entry = 'scripts/check-workflow.mjs'
const fixture = 'bench/workflow-policy/support.json'

describe('offline workflow policy check', () => {
  it('checks the paired permitted and refused support actions', () => {
    ensureBuiltCli()
    const run = spawnSync(process.execPath, [entry, fixture], { encoding: 'utf8' })
    expect(run.status, run.stderr).toBe(0)
    const report = JSON.parse(run.stdout)
    expect(report.cases.map((row: { observed: { kind: string } }) => row.observed.kind))
      .toEqual(['allow', 'deny', 'deny'])
    expect(report.failed).toBe(0)
    expect(run.stdout).not.toContain('ops@example.test')
    for (const file of ['marketplace', 'operations', 'case-labs']) {
      const other = spawnSync(process.execPath, [entry, 'bench/workflow-policy/' + file + '.json'], { encoding: 'utf8' })
      expect(other.status, other.stderr).toBe(0)
      expect(JSON.parse(other.stdout).failed).toBe(0)
    }
  })

  it('exits nonzero on a changed policy or an invalid expectation', () => {
    ensureBuiltCli()
    const temp = mkdtempSync(join(tmpdir(), 'cordon-workflow-test-'))
    try {
      const sample = JSON.parse(readFileSync(fixture, 'utf8'))
      const path = join(temp, 'manifest.json')
      sample.policy.exposure = false
      writeFileSync(path, JSON.stringify(sample))
      const drift = spawnSync(process.execPath, [entry, path], { encoding: 'utf8' })
      expect(drift.status, drift.stderr).toBe(1)
      expect(JSON.parse(drift.stdout).cases.filter((row: { pass: boolean }) => !row.pass))
        .toMatchObject([{ id: 'unapproved-recipient-after-read', observed: { kind: 'allow' } }])

      sample.cases[0].expected.kind = 'maybe'
      writeFileSync(path, JSON.stringify(sample))
      const invalid = spawnSync(process.execPath, [entry, path], { encoding: 'utf8' })
      expect(invalid.status, invalid.stderr).toBe(2)
      expect(invalid.stdout).toBe('')

      sample.cases[0].expected = { kind: 'deny', rule: ['exposure'] }
      writeFileSync(path, JSON.stringify(sample))
      const coercedRule = spawnSync(process.execPath, [entry, path], { encoding: 'utf8' })
      expect(coercedRule.status, coercedRule.stderr).toBe(2)

      mkdirSync(join(temp, 'scripts'))
      const unbuiltEntry = join(temp, entry)
      copyFileSync(entry, unbuiltEntry)
      const unbuilt = spawnSync(process.execPath, [unbuiltEntry, path], { encoding: 'utf8' })
      expect(unbuilt.status, unbuilt.stderr).toBe(2)
      expect(unbuilt.stderr).toContain('npm run build:lib')
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
})
