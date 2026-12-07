import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildNeeded } from './built-cli.js'

describe('buildNeeded', () => {
  let root: string
  let dist: string
  let src: string

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'cordon-build-needed-'))
    dist = join(root, 'dist', 'cli.js')
    src = join(root, 'src')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const written = (path: string, seconds: number): void => {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '')
    const at = new Date(seconds * 1000)
    utimesSync(path, at, at)
  }

  it('asks for a build when the entry point is not there', () => {
    written(join(src, 'index.ts'), 100)
    expect(buildNeeded(dist, src)).toBe(true)
  })

  it('does not ask when the build is newer than every source', () => {
    written(join(src, 'gate', 'gate.ts'), 100)
    written(dist, 200)
    expect(buildNeeded(dist, src)).toBe(false)
  })

  it('asks for a build when a source was written after the build, wherever it sits', () => {
    written(join(src, 'index.ts'), 100)
    written(dist, 200)
    written(join(src, 'pr-workflow', 'cli.ts'), 300)
    expect(buildNeeded(dist, src)).toBe(true)
  })
})
