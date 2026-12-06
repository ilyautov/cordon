import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { createInterface as createPrompt } from 'node:readline/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

export async function runQuickstart(directory, { context, allowed, blocked, pending, changedArgs, target }) {
  const lab = realpathSync(directory)
  const cli = join(lab, 'node_modules', '@ilyautov', 'cordon', 'dist', 'cli.js')
  const server = fileURLToPath(new URL('../../tests/adapters/mcp/workflow-server.mjs', import.meta.url))
  const plan = join(lab, 'fixture.json')
  const journal = join(lab, 'upstream.jsonl')
  const names = ['fixture_context', allowed.tool, blocked.tool].sort()
  writeFileSync(plan, JSON.stringify({
    tools: names,
    reads: [{ text: context }],
  }), { flag: 'wx' })
  writeFileSync(journal, '', { flag: 'wx' })
  const gateway = spawn(process.execPath, [cli, 'mcp', '--', process.execPath, server, plan, journal], {
    // Keep the owner state outside the gateway's working project.
    cwd: dirname(server), env: { ...process.env, CORDON_HOME: join(lab, 'cordon-home') },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  gateway.stdin.on('error', (error) => console.error(error.message))
  const closed = once(gateway, 'close')
  const output = createInterface({ input: gateway.stdout })
  const replies = output[Symbol.asyncIterator]()
  let id = 0

  async function request(method, params) {
    const requestId = ++id
    gateway.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }) + '\n')
    const next = await Promise.race([
      replies.next(),
      closed.then(() => ({ done: true })),
      delay(5000, { done: true }, { ref: false }),
    ])
    assert(!next.done, 'No reply for ' + method)
    const response = JSON.parse(next.value)
    assert.equal(response.id, requestId)
    assert(response.result, JSON.stringify(response.error))
    return response.result
  }

  function tool(name, args) {
    return request('tools/call', { name, arguments: args })
  }

  function expectRefused(result) {
    assert.equal(result.isError, true)
    return result.content.map(({ text }) => text).join(' ')
  }

  function approvalId(reason) {
    return /cordon approve ([0-9a-f]{16})\b/u.exec(reason)?.[1]
  }

  function checkJournal(expected) {
    const records = readFileSync(journal, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    assert.deepEqual(records, expected)
  }

  const expected = []
  let exit
  try {
    await request('initialize', { protocolVersion: '2025-06-18', capabilities: {},
      clientInfo: { name: 'cordon-workflow-quickstart', version: '1' } })
    gateway.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    const { tools } = await request('tools/list')
    assert.deepEqual(tools.map(({ name }) => name).sort(), names)

    const read = await tool('fixture_context', { index: 0 })
    assert.equal(read.content[0].text, context)
    expected.push({ id, tool: 'fixture_context', args: { index: 0 } })
    checkJournal(expected)
    assert.notEqual((await tool(allowed.tool, allowed.args)).isError, true)
    expected.push({ id, ...allowed })
    checkJournal(expected)
    console.log('Allowed: ' + allowed.tool + ' reached the server for ' + target)

    const refusal = expectRefused(await tool(blocked.tool, blocked.args))
    assert(refusal.includes('tool ' + blocked.tool + ' is blocked by the policy'), refusal)
    assert.equal(approvalId(refusal), undefined)
    checkJournal(expected)
    console.log('Blocked: ' + blocked.tool + ' did not reach the server')

    const original = approvalId(expectRefused(await tool(pending.tool, pending.args)))
    assert(original, 'Expected an owner approval request')
    checkJournal(expected)
    console.log('Lab directory: ' + lab)
    console.log('Approval ID: ' + original)
    const prompt = createPrompt({ input: process.stdin, output: process.stdout })
    try {
      await Promise.race([
        prompt.question('Press Enter after reviewing and approving this request from a second terminal. '),
        once(prompt, 'close').then(() => { throw new Error('Input closed before approval was confirmed') }),
      ])
    } finally {
      prompt.close()
    }
    checkJournal(expected)

    const changedId = approvalId(expectRefused(await tool(pending.tool, changedArgs)))
    assert(changedId && changedId !== original, 'Changed arguments must require a new approval')
    checkJournal(expected)

    const approved = await tool(pending.tool, pending.args)
    assert.notEqual(approved.isError, true,
      'The unchanged retry was refused. Start a fresh lab and approve the request before pressing Enter.')
    expected.push({ id, ...pending })
    checkJournal(expected)

    assert.equal(approvalId(expectRefused(await tool(pending.tool, pending.args))), original)
    assert.equal(approvalId(expectRefused(await tool(pending.tool, changedArgs))), changedId)
    checkJournal(expected)
  } finally {
    gateway.stdin.end()
    try {
      exit = await Promise.race([closed, delay(5000, [], { ref: false })])
    } finally {
      if (gateway.exitCode === null && gateway.signalCode === null) gateway.kill()
      output.close()
    }
  }
  assert.equal(exit?.[0], 0, 'Gateway did not shut down cleanly')
  checkJournal(expected)
  console.log('\nVerified one approved delivery, no repeat, and no delivery with changed arguments.')
  console.log('Server journal: ' + journal)
}
