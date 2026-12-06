#!/usr/bin/env bash
set -euo pipefail

release_commit="${1:?Expected the release commit SHA}"
journals="${2:?Expected an output directory for verification journals}"
version="$(node -p "require('./package.json').version")"
package="@ilyautov/cordon@$version"
lab="$(mktemp -d)"
trap 'rm -rf "$lab"' EXIT
lab="$(cd "$lab" && pwd -P)"
mkdir -p "$journals"
printf '{"private":true}\n' > "$lab/package.json"

npm_registry=(--registry=https://registry.npmjs.org --prefer-online --cache "$lab/cache"
  --fetch-retries=0 --fetch-timeout=15000)
# npm can expose version metadata before the tarball is downloadable.
deadline=$((SECONDS + 600))
until (cd "$lab" && npm install "${npm_registry[@]}" --save-exact --ignore-scripts --no-audit --no-fund "$package") &&
  npm view "${npm_registry[@]}" "$package" version gitHead dist --json > "$journals/npm-package.json"; do
  if (( SECONDS >= deadline )); then
    echo "Could not install $package and read its registry metadata within 10 minutes" >&2
    exit 1
  fi
  sleep 15
done

cli="$(node --input-type=module - "$lab" "$journals" "$release_commit" "$version" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

const [lab, journals, commit, version] = process.argv.slice(2)
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const registry = readJson(join(journals, 'npm-package.json'))
const installed = join(lab, 'node_modules/@ilyautov/cordon')
const manifest = readJson(join(installed, 'package.json'))
const lock = readJson(join(lab, 'package-lock.json')).packages['node_modules/@ilyautov/cordon']

assert.equal(manifest.version, version)
assert.equal(registry.version, version)
assert.equal(registry.gitHead, commit)
assert.match(registry.dist.integrity, /^sha512-/)
assert.equal(lock.integrity, registry.dist.integrity)
assert.equal(lock.resolved, registry.dist.tarball)
const cli = realpathSync(join(lab, 'node_modules/.bin/cordon'))
assert.equal(cli, realpathSync(join(installed, 'dist/cli.js')))
console.log(cli)
JS
)"

CORDON_WORKFLOW_TEST_CLI="$cli" CORDON_WORKFLOW_TEST_JOURNALS="$journals" \
  ./node_modules/.bin/vitest run tests/adapters/mcp/workflow-policy.test.ts --reporter=verbose --no-color
