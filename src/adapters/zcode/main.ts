import { cordonHome, runHook as runClaudeFormatHook } from '../claude-code/main.js'
import { ZCODE } from '../claude-code/dialect.js'

/**
 * ZCode speaks Claude Code's hook format, so its events go through the same
 * adapter; what ZCode does differently is in the dialect.
 */
export function runHook(stdin: string, home: string = cordonHome()): string {
  return runClaudeFormatHook(stdin, home, ZCODE)
}
