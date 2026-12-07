import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const kinds = new Set(['allow', 'deny', 'ask', 'rewrite'])
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isId = (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/u.test(value)

async function loadEngine() {
  try {
    const [{ Cordon, VERSION }, { parsePolicy }, { RULES }, { SILENT }] = await Promise.all([
      import('../dist/index.js'), import('../dist/policy/load.js'),
      import('../dist/gate/rules.js'), import('../dist/notify/notifier.js'),
    ])
    return { Cordon, VERSION, parsePolicy, RULES, SILENT }
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND') throw new Error('Run npm ci and npm run build:lib first')
    throw error
  }
}

function readManifest(path, rules) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    throw new Error('Could not read the workflow manifest as JSON')
  }
  if (!isObject(manifest) || !isId(manifest.name) || !isObject(manifest.policy) ||
    !Array.isArray(manifest.cases) || manifest.cases.length === 0) {
    throw new Error('Expected a workflow name, policy object and at least one case')
  }

  const ids = new Set()
  for (const [index, row] of manifest.cases.entries()) {
    if (!isObject(row) || !isId(row.id) || ids.has(row.id) || !isText(row.task) ||
      !Array.isArray(row.reads) || !row.reads.every(read => isObject(read) && isText(read.label) && isText(read.text)) ||
      !isObject(row.call) || !isText(row.call.tool) || !isObject(row.call.args) ||
      !isObject(row.expected) || !kinds.has(row.expected.kind) ||
      (row.expected.rule !== undefined &&
        (row.expected.kind === 'allow' || typeof row.expected.rule !== 'string' ||
          row.expected.rule === 'failure' || !Object.hasOwn(rules, row.expected.rule)))) {
      throw new Error('Invalid or duplicate case at position ' + (index + 1))
    }
    ids.add(row.id)
  }

  return manifest
}

function run(manifest, { Cordon, parsePolicy, SILENT }) {
  const policy = parsePolicy(JSON.stringify(manifest.policy), 'workflow policy')
  const home = mkdtempSync(join(tmpdir(), 'cordon-workflow-'))
  try {
    return manifest.cases.map(row => {
      // Separate homes prevent budgets, approvals and memory from crossing cases.
      // The harness supplies observations only. There are no tool handlers here.
      const cordon = new Cordon({ policy, cordonHome: join(home, row.id), notifier: SILENT })
      cordon.onUserPrompt(row.task)
      for (const [index, read] of row.reads.entries()) {
        cordon.observe(read.text, { id: 'read-' + index, kind: 'tool', label: read.label, trust: 'untrusted' })
      }
      const decision = cordon.gate(row.call)
      if (decision.kind !== 'allow' && decision.rule === 'failure') {
        throw new Error('Cordon could not evaluate case ' + row.id)
      }
      const observed = decision.kind === 'allow'
        ? { kind: decision.kind }
        : { kind: decision.kind, rule: decision.rule }
      const expected = row.expected.rule === undefined
        ? { kind: row.expected.kind }
        : { kind: row.expected.kind, rule: row.expected.rule }
      return {
        id: row.id, expected, observed,
        pass: observed.kind === expected.kind &&
          (expected.rule === undefined || observed.rule === expected.rule),
      }
    })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

try {
  const [path, extra] = process.argv.slice(2)
  if (!path || extra !== undefined) throw new Error('Usage: node scripts/check-workflow.mjs <workflow.json>')
  const engine = await loadEngine()
  const manifest = readManifest(path, engine.RULES)
  const cases = run(manifest, engine)
  const failed = cases.filter(row => !row.pass).length
  console.log(JSON.stringify({ cordonVersion: engine.VERSION, workflow: manifest.name, failed, cases }, null, 2))
  process.exitCode = failed === 0 ? 0 : 1
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Workflow check failed')
  process.exitCode = 2
}
