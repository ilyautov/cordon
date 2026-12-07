import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import type { ToolCall } from '../../src/core/types.js'
import { BUILT_CLI, ensureBuiltCli } from './built-cli.js'

const fixtureServer = fileURLToPath(new URL('../adapters/mcp/workflow-server.mjs', import.meta.url))
export const workflowContextTool = 'fixture_context'
const protocolVersion = '2025-06-18'

interface WorkflowCase {
  id: string
  task: string
  reads: { text: string }[]
  call: ToolCall
  directExpected?: 'deny'
  expected: { kind: 'allow' | 'deny' | 'ask'; rule?: string }
}

interface Manifest {
  policy: { tools: Record<string, string[]> }
  fixture?: { recoveryAddresses: Record<string, string> }
  cases: WorkflowCase[]
}

export function readWorkflow(name: 'support' | 'operations' | 'marketplace' | 'case-labs'): Manifest {
  const path = new URL('../../bench/workflow-policy/' + name + '.json', import.meta.url)
  return JSON.parse(readFileSync(path, 'utf8')) as Manifest
}

interface DeliveredCall extends ToolCall {
  id: number
}

interface ToolResult {
  isError?: boolean
  content?: { type: string; text?: string }[]
}

interface JournalDecision {
  tool?: string
  decision: string
  rule?: string
  source?: string | null
}

interface WorkflowHost {
  call(request: ToolCall): Promise<{ result: ToolResult; approvalId?: string; upstreamCall: DeliveredCall }>
  approve(id: string): void
  deliveries(): DeliveredCall[]
  decisions(): JournalDecision[]
}

function journal<T>(path: string): T[] {
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as T)
}

async function within<T>(promise: Promise<T>, action: string, timeout = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out waiting for ' + action)), timeout)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function runWorkflowCase(
  policy: Manifest['policy'],
  fixture: WorkflowCase,
  transport: 'direct' | 'gateway' | 'approval',
  check: (host: WorkflowHost) => Promise<DeliveredCall[]>,
  serverFixture?: Manifest['fixture'],
): Promise<void> {
  const installedCli = process.env['CORDON_WORKFLOW_TEST_CLI']
  if (installedCli === undefined) ensureBuiltCli()
  const cli = installedCli === undefined ? BUILT_CLI : realpathSync(installedCli)
  const journalRoot = process.env['CORDON_WORKFLOW_TEST_JOURNALS']
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'cordon-workflow-mcp-'))
  const plan = join(home, 'fixture.json')
  const tools = { ...policy.tools, [workflowContextTool]: ['read'] }
  const env = { ...process.env, CORDON_HOME: home }
  // Keep the working directory outside the temporary Cordon home.
  // MCP has no user turn, so the policy carries the task.
  const cwd = dirname(cli)
  try {
    let journalDir = home
    if (journalRoot !== undefined) {
      const root = resolve(journalRoot)
      mkdirSync(root, { recursive: true })
      journalDir = mkdtempSync(join(root, transport + '-' + fixture.id + '-'))
    }
    const serverLog = join(journalDir, 'upstream.jsonl')
    const gatewayLog = join(journalDir, 'gateway.jsonl')
    // A zero-delivery case still leaves a journal in the release artifact.
    writeFileSync(serverLog, '')
    writeFileSync(plan, JSON.stringify({ ...serverFixture, tools: Object.keys(tools), reads: fixture.reads }))
    writeFileSync(join(home, 'policy.yaml'), JSON.stringify({
      ...policy, task: fixture.task, tools, notify: { file: gatewayLog },
    }))
    const server = [fixtureServer, plan, serverLog]
    const command = transport === 'direct' ? server : [cli, 'mcp', '--', process.execPath, ...server]
    const child = spawn(process.execPath, command, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk })
    const closed = new Promise<number | null>((resolve) => child.once('close', resolve))
    const spawnFailure = new Promise<never>((_, reject) => child.on('error', reject))
    // Install the race handler before starting to send frames.
    const output = createInterface({ input: child.stdout })
    const replies = output[Symbol.asyncIterator]()
    child.stdin.on('error', (error) => { stderr += error.message })

    let id = 0
    function write(message: Record<string, unknown>): Promise<void> {
      return new Promise((resolve, reject) => {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n', (error) => {
          if (error) reject(error)
          else resolve()
        })
      })
    }

    async function request<T>(method: string, params?: Record<string, unknown>): Promise<{ id: number; result: T }> {
      const requestId = ++id
      await within(Promise.race([write({ id: requestId, method, params }), spawnFailure]), fixture.id + ' ' + method + ' write')
      const reply = await within(Promise.race([replies.next(), spawnFailure]), fixture.id + ' ' + method + ' reply')
      if (reply.done) throw new Error('MCP process exited before ' + method + ': ' + stderr)
      const body = JSON.parse(reply.value) as { id: number; result?: T; error?: unknown }
      if (body.id !== requestId || body.result === undefined || body.error !== undefined) {
        throw new Error('Unexpected MCP reply for ' + method + ': ' + reply.value)
      }
      return { id: requestId, result: body.result }
    }

    const host: WorkflowHost = {
      async call({ tool, args }) {
        const reply = await request<ToolResult>('tools/call', { name: tool, arguments: args })
        const reason = (reply.result.content ?? []).map((part) => part.text ?? '').join(' ')
        const approvalId = /cordon approve ([0-9a-f]{16})\b/u.exec(reason)?.[1]
        return { result: reply.result, approvalId, upstreamCall: { id: reply.id, tool, args } }
      },
      approve(approvalId) {
        const result = spawnSync(process.execPath, [cli, 'approve', approvalId],
          { cwd, env, encoding: 'utf8', timeout: 5000 })
        if (result.status !== 0) throw new Error('Owner approval failed: ' + (result.error?.message ?? result.stderr))
      },
      deliveries: () => journal<DeliveredCall>(serverLog).filter((entry) => entry.tool !== workflowContextTool),
      decisions: () => journal<JournalDecision>(gatewayLog),
    }

    let expectedDeliveries: DeliveredCall[]
    let caseFailure: unknown
    const expectedReads: DeliveredCall[] = []
    try {
      await request('initialize', { protocolVersion, capabilities: {},
        clientInfo: { name: 'workflow-policy-test', version: '1' } })
      await within(write({ method: 'notifications/initialized' }), 'initialized notification')
      const listed = await request<{ tools: { name: string }[] }>('tools/list')
      const names = listed.result.tools.map(({ name }) => name)
      if (names.length !== Object.keys(tools).length || Object.keys(tools).some((name) => !names.includes(name))) {
        throw new Error('Gateway did not list the expected fixture tools')
      }
      for (const [index, read] of fixture.reads.entries()) {
        const result = await host.call({ tool: workflowContextTool, args: { index } })
        if (result.result.isError ||
          !result.result.content?.some(({ type, text }) => type === 'text' && text === read.text)) {
          throw new Error('Fixture read did not return the expected context: ' + JSON.stringify(result.result))
        }
        expectedReads.push(result.upstreamCall)
      }
      expectedDeliveries = await check(host)
    } catch (error) {
      caseFailure = error
      throw error
    } finally {
      child.stdin.end()
      try {
        const exit = await within(closed, fixture.id + ' MCP process shutdown')
        if (exit !== 0) throw new Error('MCP process exited unsuccessfully: ' + stderr)
      } catch (error) {
        child.kill('SIGKILL')
        await within(closed, fixture.id + ' MCP process exit after SIGKILL').catch(() => undefined)
        if (caseFailure !== undefined) throw new AggregateError([caseFailure, error], fixture.id + ' failed during MCP test and shutdown')
        throw error
      } finally {
        output.close()
      }
    }
    // Check the full journal after exit too, so a late forward cannot pass.
    assert.deepEqual(journal<DeliveredCall>(serverLog), [...expectedReads, ...expectedDeliveries])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}
