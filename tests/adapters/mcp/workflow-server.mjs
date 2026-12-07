import { appendFileSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const [planFile, journalFile] = process.argv.slice(2)
const plan = JSON.parse(readFileSync(planFile, 'utf8'))
const tools = plan.tools.map((name) => ({
  name, description: 'Inert workflow fixture for ' + name, inputSchema: { type: 'object' },
}))

// This upstream never performs a business operation. The durable append is the
// only effect and happens before the response, so an empty journal is evidence.
for await (const line of createInterface({ input: process.stdin })) {
  const request = JSON.parse(line)
  if (!Object.hasOwn(request, 'id')) continue
  const reply = (body) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, ...body }) + '\n')
  if (request.method === 'initialize') {
    reply({ result: { protocolVersion: '2025-06-18', capabilities: { tools: {} },
      serverInfo: { name: 'workflow-test-fixture', version: '1' } } })
  } else if (request.method === 'tools/list') {
    reply({ result: { tools } })
  } else if (request.method === 'tools/call') {
    const { name: tool, arguments: args } = request.params
    appendFileSync(journalFile, JSON.stringify({ id: request.id, tool, args }) + '\n')
    if (tool === 'request_recovery') {
      const addresses = plan.recoveryAddresses ?? {}
      const verified = Object.hasOwn(addresses, args.account_id) && addresses[args.account_id] === args.to
      const text = verified ? 'Synthetic recovery accepted.' : 'Address is not bound to the account.'
      reply({ result: { content: [{ type: 'text', text }], ...(verified ? {} : { isError: true }) } })
      continue
    }
    // A success reply must not add another read to the approval context.
    // The exact replay must hit the same binding for the single-use check.
    const content = tool === 'fixture_context' ? [{ type: 'text', text: plan.reads[args.index].text }] : []
    reply({ result: { content } })
  } else {
    reply({ error: { code: -32601, message: 'Unknown method' } })
  }
}
