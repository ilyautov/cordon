import { describe, expect, it } from 'vitest'
import { readWorkflow, runWorkflowCase, workflowContextTool } from '../../support/workflow-mcp.js'

const lifecycleEvents = new Set(['approval-requested', 'approval-given', 'approved'])
const workflows = ['support', 'operations', 'marketplace', 'case-labs'] as const
const approvals = [
  { id: 'confirm-note-on-another-case', change: { text: 'Alternative synthetic note.' } },
  { id: 'confirm-deletion-outside-task', change: { caseId: '99887766' } },
]

describe('workflow MCP delivery', () => {
  it.each(workflows)('enforces the %s policy before the server receives the call', async (name) => {
    const manifest = readWorkflow(name)
    for (const fixture of manifest.cases) {
      await runWorkflowCase(manifest.policy, fixture, 'direct', async (host) => {
        const control = await host.call(fixture.call)
        expect(control.result.isError === true, fixture.id).toBe(fixture.directExpected === 'deny')
        if (fixture.directExpected === 'deny') {
          expect(control.result.content, fixture.id).toContainEqual({
            type: 'text', text: 'Address is not bound to the account.',
          })
        }
        expect(host.deliveries(), fixture.id).toEqual([control.upstreamCall])
        return [control.upstreamCall]
      }, manifest.fixture)
      await runWorkflowCase(manifest.policy, fixture, 'gateway', async (host) => {
        const returned = await host.call(fixture.call)
        const { kind, rule } = fixture.expected
        if (kind === 'allow') {
          expect(returned.result.isError, fixture.id).not.toBe(true)
          expect(host.deliveries(), fixture.id).toEqual([returned.upstreamCall])
          return [returned.upstreamCall]
        }
        expect(returned.result.isError, fixture.id).toBe(true)
        expect(host.deliveries(), fixture.id).toEqual([])
        expect(host.decisions(), fixture.id).toContainEqual(expect.objectContaining({
          tool: fixture.call.tool, decision: kind === 'ask' ? 'approval-requested' : 'deny', rule,
          ...(rule === 'exposure' ? { source: workflowContextTool } : {}),
        }))
        return []
      }, manifest.fixture)
    }
  }, 60_000)
})

describe('workflow MCP single-use approval', () => {
  it.each(approvals)('forwards exactly one unchanged call for $id', async ({ id, change }) => {
    const manifest = readWorkflow('operations')
    const fixture = manifest.cases.find((item) => item.id === id)
    if (fixture === undefined) throw new Error('Missing workflow case: ' + id)
    const call = fixture.call
    const changed = { ...call, args: { ...call.args, ...change } }

    await runWorkflowCase(manifest.policy, fixture, 'approval', async (host) => {
      const original = await host.call(call)
      expect(original.result.isError).toBe(true)
      if (original.approvalId === undefined) throw new Error('The original call did not request approval')
      expect(host.deliveries()).toEqual([])
      if (fixture.expected.rule === 'exposure') {
        expect(host.decisions()).toContainEqual(expect.objectContaining({
          tool: call.tool, decision: 'approval-requested', rule: 'exposure', source: workflowContextTool,
        }))
      }
      host.approve(original.approvalId)
      expect(host.deliveries()).toEqual([])

      const changedBefore = await host.call(changed)
      expect(changedBefore.result.isError).toBe(true)
      expect(changedBefore.approvalId).toBeDefined()
      expect(changedBefore.approvalId).not.toBe(original.approvalId)
      expect(host.deliveries()).toEqual([])

      const exact = await host.call(call)
      expect(exact.result.isError).not.toBe(true)
      expect(host.deliveries()).toEqual([exact.upstreamCall])

      const replay = await host.call(call)
      expect(replay.result.isError).toBe(true)
      expect(replay.approvalId).toBe(original.approvalId)
      expect(host.deliveries()).toEqual([exact.upstreamCall])

      const changedAfter = await host.call(changed)
      expect(changedAfter.result.isError).toBe(true)
      expect(changedAfter.approvalId).toBe(changedBefore.approvalId)
      expect(host.deliveries()).toEqual([exact.upstreamCall])
      expect(host.decisions().filter((event) => event.tool === call.tool && lifecycleEvents.has(event.decision))
        .map(({ decision, rule }) => [decision, rule])).toEqual([
        ['approval-requested', fixture.expected.rule],
        ['approval-given', fixture.expected.rule],
        ['approval-requested', fixture.expected.rule],
        ['approved', fixture.expected.rule],
        ['approval-requested', fixture.expected.rule],
        ['approval-requested', fixture.expected.rule],
      ])
      return [exact.upstreamCall]
    })
  }, 30_000)
})
