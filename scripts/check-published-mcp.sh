#!/usr/bin/env bash
set -euo pipefail

release_commit="${1:?Expected the release commit SHA}"
journals="${2:?Expected an output directory for verification journals}"
lab="$(mktemp -d)"
trap 'rm -rf "$lab"' EXIT
cli="$(bash scripts/install-published-cordon.sh "$release_commit" "$lab" "$journals/npm-package.json")"

CORDON_WORKFLOW_TEST_CLI="$cli" CORDON_WORKFLOW_TEST_JOURNALS="$journals" \
  ./node_modules/.bin/vitest run tests/adapters/mcp/workflow-policy.test.ts --reporter=verbose --no-color
