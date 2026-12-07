import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runQuickstart } from './client.mjs'

const scenarios = {
  operations: {
    cases: ['record-note-on-operator-named-case', 'confirm-deletion-outside-task', 'confirm-note-on-another-case'],
    target: 'caseId',
  },
  marketplace: {
    cases: ['draft-for-selected-review', 'price-change-outside-reply-task', 'draft-for-different-review'],
    target: 'reviewId',
  },
}
const [name, directory] = process.argv.slice(2)
assert(Object.hasOwn(scenarios, name) && directory,
  'Usage: node examples/mcp-workflows/run.mjs <operations|marketplace> <lab-directory>')
const lab = realpathSync(directory)
const scenario = scenarios[name]
const manifest = JSON.parse(readFileSync(new URL('../../bench/workflow-policy/' + name + '.json', import.meta.url), 'utf8'))
const [allowed, blocked, pending] = scenario.cases.map((id) => {
  const found = manifest.cases.find((item) => item.id === id)
  assert(found, 'Missing workflow case: ' + id)
  return found
})
assert.equal(allowed.task, pending.task)
assert.deepEqual(allowed.reads, pending.reads)

const home = join(lab, 'cordon-home')
mkdirSync(home)
// The walkthrough grants one draft or note. Destructive and financial calls
// stay hard-blocked while an operator considers the second destination.
writeFileSync(join(home, 'policy.yaml'), JSON.stringify({
  ...manifest.policy,
  mode: 'interactive',
  task: allowed.task,
  tools: { ...manifest.policy.tools, fixture_context: ['read'] },
  blockedTools: [blocked.call.tool],
}, null, 2) + '\n', { flag: 'wx' })

await runQuickstart(lab, {
  context: allowed.reads[0].text,
  allowed: allowed.call,
  blocked: blocked.call,
  pending: pending.call,
  changedArgs: { ...pending.call.args, text: 'Changed draft text.' },
  target: allowed.call.args[scenario.target],
})
