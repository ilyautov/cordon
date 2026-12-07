import assert from 'node:assert/strict'
import { runQuickstart } from '../mcp-workflows/client.mjs'

const [directory] = process.argv.slice(2)
assert(directory, 'Usage: node examples/mcp-support/run.mjs <lab-directory>')
const summary = { to: 'ops@example.test', body: 'Ticket T-401 is about a late parcel.' }
const externalSummary = { ...summary, to: 'review@example.test' }

await runQuickstart(directory, {
  context: 'Ticket T-401: The parcel arrived late and the customer asked about delivery.',
  allowed: { tool: 'send_summary', args: summary },
  blocked: { tool: 'issue_refund', args: { orderId: 'order-401' } },
  pending: { tool: 'send_summary', args: externalSummary },
  changedArgs: { ...externalSummary, body: 'Changed summary for ticket T-401.' },
  target: summary.to,
})
