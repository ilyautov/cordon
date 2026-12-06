import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ensureBuiltCli } from '../support/built-cli.js'

describe('PR review MCP handshake', () => {
  it('returns a method-not-found error for discovery and accepts legacy initialization', () => {
    ensureBuiltCli()
    const root = mkdtempSync(join(tmpdir(), 'cordon-pr-handshake-'))
    try {
      const requests = [
        { jsonrpc: '2.0', id: 1, method: 'server/discover', params: {} },
        { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} },
      ]
      const run = spawnSync(process.execPath, [
        'dist/pr-workflow/cli.js', 'serve', 'example/repo', '1', 'a'.repeat(40), 'main',
        'b'.repeat(40), join(root, 'ledger.jsonl'),
      ], {
        encoding: 'utf8',
        input: requests.map((request) => JSON.stringify(request)).join('\n') + '\n',
        timeout: 10_000,
      })
      expect(run.error).toBeUndefined()
      expect(run.status, run.stderr).toBe(0)
      const replies = run.stdout.trim().split('\n').map((line) => JSON.parse(line))
      expect(replies).toHaveLength(3)
      expect(replies[0]).toEqual({
        jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'Method not found' },
      })
      expect(replies[1]).toMatchObject({ id: 2, result: { protocolVersion: '2025-06-18' } })
      expect(replies[2].result.tools.map((tool: { name: string }) => tool.name)).toEqual([
        'read_pr', 'read_diff', 'propose_merge',
      ])
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
