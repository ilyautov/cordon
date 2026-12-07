import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { BUNDLE, marker, pluginBundle, pluginPath, pluginSource, writePlugin } from '../../../src/adapters/opencode/install.js'
import { VERSION } from '../../../src/index.js'
import { BUILT_CLI, ensureBuiltCli } from '../../support/built-cli.js'

/**
 * `cordon plugin opencode` writes the file OpenCode loads. The file is the
 * whole plugin: the built bundle, then a default export naming the command.
 * It has to work with nothing beside it, as an installed plugin must, and
 * every path to a missing Cordon has to end in a refusal rather than in a
 * plugin OpenCode skips in silence (measured on 2.2.7).
 */

const COMMAND = ['/usr/bin/node', '/pkg/dist/cli.js', 'hook', '--harness', 'opencode']

function scratch(name: string): string {
  return mkdtempSync(join(tmpdir(), `cordon-opencode-${name}-`))
}

function cli(args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(process.execPath, [BUILT_CLI, ...args], { cwd, env: { ...process.env, ...env }, encoding: 'utf8' })
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

/** The command named in a plugin file, read back from its last line. */
function commandOf(file: string): string[] {
  const last = readFileSync(file, 'utf8').trimEnd().split('\n').at(-1)!
  return JSON.parse(last.slice('export default Plugin.define(cordonPlugin('.length, -2)) as string[]
}

describe('where the plugin goes', () => {
  it('into the project, or under the config directory for every project', () => {
    // OpenCode discovers .opencode/plugins in a project and plugins/ under
    // its config directory, which follows XDG_CONFIG_HOME.
    expect(pluginPath('project', '/w/proj', {})).toBe('/w/proj/.opencode/plugins/cordon/index.js')
    expect(pluginPath('global', '/w/proj', { XDG_CONFIG_HOME: '/xdg' })).toBe('/xdg/opencode/plugins/cordon/index.js')
    expect(pluginPath('global', '/w/proj', {})).toBe(join(homedir(), '.config', 'opencode', 'plugins', 'cordon', 'index.js'))
  })
})

describe('what is written', () => {
  it('is the bundle under a marker, closed by the default export', () => {
    const source = pluginSource('// the bundle\nexport { cordonPlugin, Plugin }\n', COMMAND, '9.9.9')
    expect(source.split('\n')[0]).toBe(marker('9.9.9'))
    expect(source).toContain('\n// the bundle\nexport { cordonPlugin, Plugin }\n')
    expect(source.trimEnd().endsWith(`export default Plugin.define(cordonPlugin(${JSON.stringify(COMMAND)}))`)).toBe(true)
  })

  it('overwrites the file Cordon wrote and nothing else', () => {
    const dir = scratch('write')
    const path = join(dir, 'plugins', 'cordon', 'index.js')
    const first = `${marker('1.0.0')}\nthe plugin\n`
    const again = `${marker('1.1.0')}\nthe plugin, newer\n`
    expect(writePlugin(first, path)).toEqual({ path, written: true })
    expect(readFileSync(path, 'utf8')).toBe(first)
    // The marker is compared without the version: an older Cordon wrote it.
    expect(writePlugin(again, path).written).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe(again)

    writeFileSync(path, ' somebody else\'s plugin\n')
    const kept = writePlugin('third\n', path)
    expect(kept.written).toBe(false)
    expect(kept.reason).toMatch(/Cordon did not write/)
    expect(readFileSync(path, 'utf8')).toBe(' somebody else\'s plugin\n')
  })

  it('the bundle lies beside the entry that runs, in a checkout and in the package', () => {
    // The npm package ships plugin/dist beside dist; the bundle of a checkout
    // lies in plugin/dist itself.
    const root = scratch('layout')
    mkdirSync(join(root, 'pkg', 'dist'), { recursive: true })
    mkdirSync(join(root, 'pkg', 'plugin', 'dist'), { recursive: true })
    writeFileSync(join(root, 'pkg', 'dist', 'cli.js'), '')
    writeFileSync(join(root, 'pkg', 'dist', BUNDLE), '')
    writeFileSync(join(root, 'pkg', 'plugin', 'dist', BUNDLE), '')
    expect(pluginBundle(join(root, 'pkg', 'dist', 'cli.js'))).toBe(join(root, 'pkg', 'dist', BUNDLE))
    expect(pluginBundle(join(root, 'pkg', 'plugin', 'dist', 'cli.js'))).toBe(join(root, 'pkg', 'plugin', 'dist', BUNDLE))
    writeFileSync(join(root, 'pkg', 'plugin', 'cli.js'), '')
    expect(pluginBundle(join(root, 'pkg', 'plugin', 'cli.js'))).toBe(join(root, 'pkg', 'plugin', 'dist', BUNDLE))
    mkdirSync(join(root, 'bare'))
    writeFileSync(join(root, 'bare', 'cli.js'), '')
    expect(pluginBundle(join(root, 'bare', 'cli.js'))).toBeNull()
  })
})

describe('the committed bundle', () => {
  const file = join('plugin', 'dist', BUNDLE)

  it('lies in the repository and imports nothing but the SDK and node', () => {
    // The SDK is resolved by OpenCode when it loads the plugin; everything
    // else is inside the file, or the plugin fails to load once installed.
    expect(existsSync(file)).toBe(true)
    const source = readFileSync(file, 'utf8')
    const external = [...source.matchAll(/(?:(?:^|[\s}])from\s*|require\(|\bimport\s*\(?\s*)['"]([^'"]+)['"]/gmu)]
      .map((match) => match[1]!)
      .filter((specifier) => !specifier.startsWith('.'))
      .filter((specifier) => !builtinModules.includes(specifier.replace(/^node:/u, '')))
    expect([...new Set(external)]).toEqual(['@opencode/plugin'])
    expect(source).toMatch(/export \{\s*Plugin,\s*cordonPlugin\s*\};\s*$/u)
  })

  it('matches the sources', () => {
    // A rebuild must not change the file (the same check as for cli.js, and
    // for the same reason: the repository would hold code nobody reviewed).
    const out = join(scratch('rebuild'), 'cli.js')
    const script = (JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }).scripts.bundle!
    execFileSync('/bin/sh', ['-c', script.replaceAll('plugin/dist/', join(out, '..') + '/')], {
      input: '', encoding: 'utf8',
      env: { ...process.env, PATH: `${join(process.cwd(), 'node_modules', '.bin')}:${process.env.PATH ?? ''}` },
    })
    expect(readFileSync(join(out, '..', BUNDLE), 'utf8')).toBe(readFileSync(file, 'utf8'))
  }, 60_000)
})

describe('cordon plugin opencode', () => {
  beforeAll(() => ensureBuiltCli(), 60_000)

  it('writes the plugin into the project and names a command that answers', () => {
    const project = realpathSync(scratch('project'))
    const home = scratch('home')
    const out = cli(['plugin', 'opencode'], project, { CORDON_HOME: home })
    expect(out.status, out.stderr).toBe(0)
    const file = join(project, '.opencode', 'plugins', 'cordon', 'index.js')
    expect(out.stdout).toContain(`wrote ${file}`)
    const source = readFileSync(file, 'utf8')
    expect(source.split('\n')[0]).toBe(marker(VERSION))
    expect(source).toContain(readFileSync(join('plugin', 'dist', BUNDLE), 'utf8').trimEnd())

    // The file parses as a module on its own, with nothing beside it.
    const alone = scratch('alone')
    writeFileSync(join(alone, 'index.mjs'), source)
    expect(spawnSync(process.execPath, ['--check', join(alone, 'index.mjs')], { encoding: 'utf8' }).status).toBe(0)

    // The command names the node that is running and the entry that is
    // running, by their real paths, and it refuses a write into Cordon.
    const command = commandOf(file)
    expect(command.slice(1)).toEqual([BUILT_CLI, 'hook', '--harness', 'opencode'])
    const answered = spawnSync(command[0]!, command.slice(1), {
      input: JSON.stringify({ session_id: 's', hook_event_name: 'PreToolUse', tool_name: 'write', tool_input: { path: join(home, 'policy.yaml'), content: 'x' } }),
      env: { ...process.env, CORDON_HOME: home }, encoding: 'utf8',
    })
    expect(JSON.parse(answered.stdout).hookSpecificOutput.permissionDecision).toBe('deny')
  })

  it('writes it for every project with --global, under the config directory OpenCode reads', () => {
    const project = scratch('global')
    const xdg = scratch('xdg')
    const out = cli(['plugin', 'opencode', '--global'], project, { CORDON_HOME: scratch('home'), XDG_CONFIG_HOME: xdg })
    expect(out.status, out.stderr).toBe(0)
    expect(existsSync(join(xdg, 'opencode', 'plugins', 'cordon', 'index.js'))).toBe(true)
    expect(existsSync(join(project, '.opencode'))).toBe(false)
  })

  it('leaves a file it did not write and says so', () => {
    const project = scratch('foreign')
    const file = join(project, '.opencode', 'plugins', 'cordon', 'index.js')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, '// another cordon\n')
    const out = cli(['plugin', 'opencode'], project, { CORDON_HOME: scratch('home') })
    expect(out.status).toBe(1)
    expect(out.stdout).toMatch(/was not written: a file is there that Cordon did not write/)
    expect(readFileSync(file, 'utf8')).toBe('// another cordon\n')
  })

  it('refuses to write when the built bundle is not beside the entry', () => {
    // A package that lost its plugin bundle says so, rather than writing a
    // plugin that names nothing OpenCode could load.
    const root = scratch('bare')
    cpSync('dist', join(root, 'dist'), { recursive: true })
    cpSync('package.json', join(root, 'package.json'))
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'))
    const out = spawnSync(process.execPath, [join(root, 'dist', 'cli.js'), 'plugin', 'opencode'], { cwd: scratch('p'), encoding: 'utf8' })
    expect(out.status).toBe(1)
    expect(out.stderr).toMatch(/the built plugin \(opencode\.js\) was not found beside/)
  })

  it('wants the harness named', () => {
    for (const args of [['plugin'], ['plugin', 'claude'], ['plugin', 'opencode', '--other'], ['plugin', 'opencode', '--global', 'x']]) {
      const out = cli(args, scratch('usage'))
      expect(out.status, args.join(' ')).toBe(2)
      expect(out.stderr).toContain('usage: cordon plugin opencode [--global]')
    }
  })
})

