import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/** The compiled entry point the CLI tests start as a separate process. */
export const BUILT_CLI = join(process.cwd(), 'dist', 'cli.js')

/**
 * Whether `dist/` has to be built before a test starts it: the entry point is
 * missing, or a source under `src/` was written after it. A clone that pulled
 * a source change and went straight to `npm test` ran the old build against the
 * new tests, and the PR review handshake test failed on a fix the pull had
 * brought, because `dist/pr-workflow/cli.js` still held the code without it.
 */
export function buildNeeded(distCli: string = BUILT_CLI, sources: string = join(process.cwd(), 'src')): boolean {
  if (!existsSync(distCli)) return true
  return newest(sources) > statSync(distCli).mtimeMs
}

/** The latest write under a directory, its subdirectories included. */
function newest(dir: string): number {
  let latest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    const time = entry.isDirectory() ? newest(path) : statSync(path).mtimeMs
    if (time > latest) latest = time
  }
  return latest
}

/**
 * Builds `dist/` when a test needs it and it is not current.
 *
 * vitest's global setup calls this once, before any worker starts. A worker
 * that found a stale `dist/` and rebuilt it would race the others writing the
 * same files, and a test that started `dist/cli.js` mid-write would read half
 * of it.
 *
 * Only the library half of the build, never `bundle`. The bundle at
 * `plugin/dist/cli.js` is committed, and one of the tests checks that it still
 * matches the sources: that check is the only thing standing between a reader
 * and an artifact built from different code. A test that quietly regenerates
 * the bundle first would make that check pass by construction and catch
 * nothing, which is how it behaved until this helper existed.
 */
export function ensureBuiltCli(): void {
  if (!buildNeeded()) return
  execFileSync('npm', ['run', 'build:lib'], { stdio: ['ignore', 'inherit', 'inherit'] })
}

/** vitest's `globalSetup`: one build, ahead of the workers. */
export default function setup(): void {
  ensureBuiltCli()
}
