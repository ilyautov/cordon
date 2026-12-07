import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * `cordon plugin opencode`: the file OpenCode loads to reach Cordon.
 *
 * OpenCode 2.2.7 loads a plugin from every `.opencode/plugins/` directory it
 * discovers and from `plugins/` under its config directory (measured; the
 * documentation of the tag says the same). A direct `.js` file and a
 * directory with an `index.js` both count.
 *
 * The file is the whole plugin: the built bundle of the adapter, then a
 * default export naming the command. It imports nothing from the Cordon
 * package, so a package moved or removed does not leave OpenCode with a
 * plugin that fails to load, which it skips in silence (measured). The plugin
 * stays loaded and every call is refused until the command runs again.
 */

export const PLUGIN_ID = 'cordon'

/** The bundle of the plugin entry, committed beside the Claude Code plugin's `cli.js`. */
export const BUNDLE = 'opencode.js'

/** The start of the first line of the file this command writes. */
const OWNED = "// Cordon's plugin for OpenCode, written by `cordon plugin opencode`"

export function marker(version: string): string {
  return `${OWNED} (Cordon ${version}). Do not edit: run the command again instead.`
}

/** Where OpenCode looks for the plugin: in a project, or for every project under its config directory. */
export function pluginPath(target: 'project' | 'global', cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  // OpenCode follows the XDG base directory for its configuration.
  const config = env['XDG_CONFIG_HOME'] || join(homedir(), '.config')
  const root = target === 'global' ? join(config, 'opencode') : join(cwd, '.opencode')
  return join(root, 'plugins', PLUGIN_ID, 'index.js')
}

/**
 * The built plugin beside the entry that is running, given by its real path:
 * beside the bundle of a checkout or of the Claude Code plugin, or one
 * directory up in the npm package, which ships it beside `dist`.
 */
export function pluginBundle(entry: string): string | null {
  const here = dirname(entry)
  const beside = join(here, BUNDLE)
  const packaged = join(here, '..', 'plugin', 'dist', BUNDLE)
  if (existsSync(beside)) return beside
  if (existsSync(packaged)) return packaged
  return null
}

/** The file OpenCode loads, for one command. */
export function pluginSource(bundle: string, command: string[], version: string): string {
  return `${marker(version)}\n${bundle.trimEnd()}\nexport default Plugin.define(cordonPlugin(${JSON.stringify(command)}))\n`
}

export interface Written {
  path: string
  written: boolean
  /** Why nothing was written, when nothing was. */
  reason?: string
}

/**
 * Writes the plugin, over the one Cordon wrote before and over nothing else.
 * A file of somebody else's at that path is left alone and named: replacing
 * it would be this command deciding what may run in OpenCode.
 */
export function writePlugin(source: string, path: string): Written {
  if (existsSync(path)) {
    const first = readFileSync(path, 'utf8').split('\n')[0] ?? ''
    if (!first.startsWith(OWNED)) return { path, written: false, reason: 'a file is there that Cordon did not write' }
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, source, 'utf8')
  return { path, written: true }
}
