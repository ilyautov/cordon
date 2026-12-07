import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PLUGIN_ID } from '../src/adapters/opencode/install.js'
import { APPROVAL_TTL_MS } from '../src/session/approvals.js'
import { MEMORY_TTL_MS } from '../src/session/memory.js'
import { MAX_JOURNAL_BYTES } from '../src/notify/notifier.js'
import { DRAFT_TTL_MS, SESSION_TTL_MS, SWEEP_MARK } from '../src/session/sweep.js'

// Three pages once listed what Cordon keeps and for how long, and no two of
// them agreed: one said the journal is never rotated after a cap had been
// added, none listed every directory, and one described an approval without
// its arguments. A privacy page is a claim about the source, so the claims
// are held to it from here.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const PAGES = [
  ['PRIVACY.md', '## What it stores, where, and for how long'],
  ['PRIVACY_POLICY.md', '## What is written to disk'],
] as const
const HOUR = 3_600_000

/**
 * How a lifetime is said on the page. A constant outside this table fails
 * the test on purpose: a period changed in the source is a period both pages
 * have to put into words before the change lands.
 */
const IN_WORDS: Record<number, string> = { 1: 'an hour', 24: 'a day', 720: 'thirty days' }

function said(ms: number): string {
  const words = IN_WORDS[ms / HOUR]
  if (words === undefined) throw new Error(`${ms} ms has no agreed wording`)
  return words
}

/** The rows of the first table under a heading, without the header and the divider. */
function rows(file: string, heading: string): string[][] {
  const text = readFileSync(join(ROOT, file), 'utf8')
  const lines = text.slice(text.indexOf(`${heading}\n`)).split('\n')
  const table: string[] = []
  for (const line of lines.slice(lines.findIndex((candidate) => candidate.startsWith('|')))) {
    if (!line.startsWith('|')) break
    table.push(line)
  }
  expect(table[0], `${file}: the table under ${heading}`).toBe('| What | Where | How long it lives |')
  return table.slice(2).map((line) => line.slice(1, -1).split('|').map((cell) => cell.trim()))
}

/** What the rows name directly under Cordon's home. The journal's row names a path of the owner's instead. */
function named(table: string[][]): string[] {
  return table.flatMap((row) => (row[1] ?? '').match(/~\/\.cordon\/([A-Za-z0-9_.-]+)/u)?.slice(1) ?? []).sort()
}

/** Constants that stand for a name under the home in the source. A new one is listed here, and so is its row. */
const CONSTANTS = { SWEEP_MARK }

/**
 * Every name the source places directly under Cordon's home. The stores all
 * name their directory in one `join` with the home, and that is what this
 * reads: a directory written some other way is not seen.
 */
function homeEntries(): string[] {
  const found = new Set<string>()
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (name.endsWith('.ts')) {
        const pattern = /join\((?:this\.cordonHome|cordonHome\(\)|cordonHome|home),\s*('[^']+'|[A-Z][A-Z_]+)/gu
        for (const match of readFileSync(path, 'utf8').matchAll(pattern)) {
          const token = match[1] ?? ''
          const entry = token.startsWith("'") ? token.slice(1, -1)
            : CONSTANTS[token as keyof typeof CONSTANTS]
          if (entry === undefined) throw new Error(`${path}: ${token} names a place under Cordon's home and is not known to this test`)
          found.add(entry)
        }
      }
    }
  }
  walk(join(ROOT, 'src'))
  // The default `cordon init` writes for the journal. The row says "the path in notify.file".
  found.delete('events.jsonl')
  return [...found].sort()
}

describe('what Cordon keeps, as the privacy pages state it', () => {
  it('is one table on the short page and on the full one', () => {
    expect(rows(PAGES[1][0], PAGES[1][1])).toEqual(rows(PAGES[0][0], PAGES[0][1]))
  })

  for (const [file, heading] of PAGES) {
    it(`names every directory the source creates under its home, and no other, on ${file}`, () => {
      expect(named(rows(file, heading))).toEqual(homeEntries())
    })
  }

  it('states the lifetimes the code keeps', () => {
    for (const [file, heading] of PAGES) {
      const table = rows(file, heading)
      const lifetime = (where: string): string => {
        const row = table.find((candidate) => (candidate[1] ?? '').includes(where))?.[2]
        if (row === undefined) throw new Error(`${file} has no row whose place is ${where}`)
        return row
      }
      expect(lifetime('~/.cordon/sessions/'), file).toContain(said(SESSION_TTL_MS))
      expect(lifetime('~/.cordon/drafts/'), file).toContain(said(DRAFT_TTL_MS))
      expect(lifetime('~/.cordon/approvals/'), file).toContain(said(APPROVAL_TTL_MS))
      expect(lifetime('~/.cordon/memory/'), file).toContain(said(MEMORY_TTL_MS))
      expect(lifetime('`notify.file`'), file).toContain(`at ${MAX_JOURNAL_BYTES / 1024 / 1024} MB`)
    }
  })

  it('names the one file Cordon writes outside its home, beside the journal', () => {
    // `cordon plugin opencode` is the second thing to write outside Cordon's
    // home, after the journal, and both pages went on saying the journal was
    // the only one. The directory is read from the source, so a plugin
    // renamed there fails here until the pages say the new name.
    for (const [file, heading] of PAGES) {
      const plugin = rows(file, heading).find((row) => row[1]?.includes(`.opencode/plugins/${PLUGIN_ID}/index.js`))
      expect(plugin, `${file}: no row names the plugin the OpenCode command writes`).toBeDefined()
      expect(plugin?.[0], file).toContain('cordon plugin opencode')
    }
  })

  it('is not copied onto a page that would drift from the two', () => {
    const others = [ROOT, join(ROOT, 'docs')]
      .flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith('.md')).map((name) => join(dir, name)))
      .filter((path) => !path.endsWith('/PRIVACY.md') && !path.endsWith('/PRIVACY_POLICY.md'))
    const copied = others.filter((path) =>
      /^\|[^|\n]*\| `~\/\.cordon\/[A-Za-z0-9_.-]+\/?` \|/mu.test(readFileSync(path, 'utf8')))
    expect(copied).toEqual([])
  })
})
