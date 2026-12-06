import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const [directory] = process.argv.slice(2)
assert(directory, 'Expected the quickstart install directory')
const lab = realpathSync(directory)
const cli = join(lab, 'node_modules', '.bin', 'cordon')
const ownerHome = join(lab, 'cordon-home')
const journal = join(lab, 'upstream.jsonl')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const guide = readFileSync('docs/quickstart-mcp-support.md', 'utf8')
assert.equal(/git clone --branch v(\S+)/u.exec(guide)?.[1], version, 'Quickstart Git tag')
assert.equal(/@ilyautov\/cordon@([\w.-]+)/u.exec(guide)?.[1], version, 'Quickstart npm version')

mkdirSync(ownerHome)
copyFileSync('examples/mcp-support/policy.yaml', join(ownerHome, 'policy.yaml'))
const host = spawn(process.execPath, ['examples/mcp-support/run.mjs', lab], {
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

const body = 'Ticket T-401 is about a late parcel.'
const expected = [
  { id: 3, tool: 'fixture_context', args: { index: 0 } },
  { id: 4, tool: 'send_summary', args: { to: 'ops@example.test', body } },
  { id: 8, tool: 'send_summary', args: { to: 'review@example.test', body } },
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
    assert.match(preview, /^pending, not approved: send_summary$/m)
    const argumentsLine = /^    arguments: (.+)$/mu.exec(preview)?.[1]
    assert(argumentsLine, 'Owner preview must show the call arguments')
    assert.deepEqual(JSON.parse(argumentsLine), expected[2].args)
    checkJournal(beforeApproval)
    const grant = execFileSync(cli, ['approve', id], options)
    process.stdout.write(grant)
    assert.match(grant, /^approved once: send_summary$/m)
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
