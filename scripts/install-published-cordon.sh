#!/usr/bin/env bash
set -euo pipefail

release_commit="${1:?Expected the release commit SHA}"
lab="${2:?Expected a fresh npm install directory}"
metadata="${3:?Expected an output path for registry metadata}"
version="$(node -p "require('./package.json').version")"
package="@ilyautov/cordon@$version"
lab="$(cd "$lab" && pwd -P)"
mkdir -p "$(dirname "$metadata")"
printf '{"private":true}\n' > "$lab/package.json"

npm_registry=(--registry=https://registry.npmjs.org --prefer-online --cache "$lab/cache"
  --fetch-retries=0 --fetch-timeout=15000)
# npm can expose version metadata before the tarball is downloadable.
deadline=$((SECONDS + 600))
until (cd "$lab" && npm install "${npm_registry[@]}" --save-exact --ignore-scripts --no-audit --no-fund "$package" >&2) &&
  npm view "${npm_registry[@]}" "$package" version gitHead dist --json > "$metadata"; do
  if (( SECONDS >= deadline )); then
    echo "Could not install $package and read its registry metadata within 10 minutes" >&2
    exit 1
  fi
  sleep 15
done

node --input-type=module - "$lab" "$metadata" "$release_commit" "$version" <<'JS'
import assert from 'node:assert/strict'
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

const [lab, metadata, commit, version] = process.argv.slice(2)
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const registry = readJson(metadata)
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
