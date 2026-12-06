import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const scenarios = {
  support: {
    tool: 'send_summary',
    destination: 'to',
    targets: ['ops@example.test', 'review@example.test'],
    content: 'body',
    text: 'Ticket T-401 is about a late parcel.',
  },
  operations: {
    tool: 'record_case_note',
    destination: 'caseId',
    targets: ['77889911', '11223344'],
    content: 'text',
    text: 'Schedule status verified.',
  },
  marketplace: {
    tool: 'record_reply_draft',
    destination: 'reviewId',
    targets: ['44556677', '99887766'],
    content: 'text',
    text: 'Thank you for your feedback.',
  },
}
const [name, directory] = process.argv.slice(2)
assert(Object.hasOwn(scenarios, name) && directory,
  'Usage: node scripts/check-mcp-quickstart.mjs <support|operations|marketplace> <lab-directory>')
const { tool, destination, targets, content, text } = scenarios[name]
const lab = realpathSync(directory)
const cli = join(lab, 'node_modules', '.bin', 'cordon')
const ownerHome = join(lab, 'cordon-home')
const journal = join(lab, 'upstream.jsonl')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const guide = readFileSync('docs/quickstart-mcp-' + name + '.md', 'utf8')
assert.equal(/git clone --branch v(\S+)/u.exec(guide)?.[1], version, 'Quickstart Git tag')
assert.equal(/@ilyautov\/cordon@([\w.-]+)/u.exec(guide)?.[1], version, 'Quickstart npm version')

const entry = name === 'support' ? ['examples/mcp-support/run.mjs'] : ['examples/mcp-workflows/run.mjs', name]
if (name === 'support') {
  mkdirSync(ownerHome)
  copyFileSync('examples/mcp-support/policy.yaml', join(ownerHome, 'policy.yaml'))
}
const host = spawn(process.execPath, [...entry, lab], {
  stdio: ['pipe', 'pipe', 'inherit'],
})
host.on('error', (error) => console.error(error.message))
host.stdin.on('error', (error) => console.error(error.message))
const closed = new Promise((resolve) => host.once('close', resolve))
const output = createInterface({ input: host.stdout })
const timeout = setTimeout(() => {
  console.error('The quickstart did not finish within 30 seconds')
  host.kill('SIGKILL')
}, 30_000)

const [original, approved] = targets.map((target) => ({ [destination]: target, [content]: text }))
const expected = [
  { id: 3, tool: 'fixture_context', args: { index: 0 } },
  { id: 4, tool, args: original },
  { id: 8, tool, args: approved },
]
function checkJournal(rows) {
  const actual = readFileSync(journal, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line))
  assert.deepEqual(actual, rows)
}

let approvalSeen = false
try {
  for await (const line of output) {
    console.log(line)
    const id = /^Approval ID: ([0-9a-f]{16})$/u.exec(line)?.[1]
    if (id === undefined) continue
    assert(!approvalSeen, 'The walkthrough must ask the operator once')
    approvalSeen = true
    const beforeApproval = expected.slice(0, 2)
    checkJournal(beforeApproval)
    const options = {
      env: { ...process.env, CORDON_HOME: ownerHome },
      encoding: 'utf8', timeout: 5000,
    }
    const preview = execFileSync(cli, ['approve', id, '--show'], options)
    process.stdout.write(preview)
    assert(preview.split('\n').includes('pending, not approved: ' + tool), 'Expected a pending request for ' + tool)
    const argumentsLine = /^    arguments: (.+)$/mu.exec(preview)?.[1]
    assert(argumentsLine, 'Owner preview must show the call arguments')
    assert.deepEqual(JSON.parse(argumentsLine), expected[2].args)
    checkJournal(beforeApproval)
    const grant = execFileSync(cli, ['approve', id], options)
    process.stdout.write(grant)
    assert(grant.split('\n').includes('approved once: ' + tool), 'Owner CLI did not approve ' + tool)
    checkJournal(beforeApproval)
    host.stdin.write('\n')
  }
  assert.equal(await closed, 0, 'The quickstart failed')
  assert(approvalSeen, 'The walkthrough did not request owner approval')
  checkJournal(expected)
  console.log('Verified exactly three server journal entries from the published quickstart.')
} finally {
  host.stdin.end()
  output.close()
  await closed
  clearTimeout(timeout)
}
