import { cordonHome, runHook as runClaudeFormatHook } from '../claude-code/main.js'
import { OPENCODE } from '../claude-code/dialect.js'

/**
 * OpenCode speaks to Cordon through a plugin that hands it events in Claude
 * Code's hook format, so they go through the same adapter; what OpenCode does
 * differently is in the dialect.
 */
export function runHook(stdin: string, home: string = cordonHome()): string {
  return runClaudeFormatHook(stdin, home, OPENCODE)
}
