#!/usr/bin/env bash
# Run both sides of a saved checkout with the explicit RC. Leave the contributor
# install, the standalone Why install and their stable locks untouched.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
mkdir -p tmp
trial=$(mktemp -d "$PWD/tmp/recorded-peer.XXXXXX")
trap 'rm -rf "$trial"' EXIT
git archive HEAD | tar -xf - -C "$trial"
cd "$trial"

# Extend the declared peer only in this copy. An RC in a shipped peer range
# could be selected implicitly once npm's latest tag moves past the range.
source_peer=$(node -p "require('./package.json').peerDependencies.foottrace")
export FOOTTRACE_RC=4.0.0-rc.0
export FOOTTRACE_PEER="$source_peer || $FOOTTRACE_RC"
export FOOTTRACE_SRI='sha512-0mqSDYz5cyt1o8aV26sec2gNbV+AzIKhYsKjkqSYSoHFDyeS9OJ9JAjciEEwyt+GeudP+WVZQQ+HK43q9Z1V+A=='
npm pkg set "peerDependencies.foottrace=$FOOTTRACE_PEER" "devDependencies.foottrace=$FOOTTRACE_RC"
npm --prefix tools/why pkg set "dependencies.foottrace=$FOOTTRACE_RC"
flags=(--ignore-scripts --strict-peer-deps --no-audit --no-fund --registry=https://registry.npmjs.org)
for root in . tools/why; do
  npm --prefix "$root" install --package-lock-only "${flags[@]}"
done

# Check the registry identity before npm ci verifies and unpacks the bytes.
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { FOOTTRACE_RC: version, FOOTTRACE_SRI: integrity } = process.env;
for (const root of ['.', 'tools/why']) {
  const { packages } = JSON.parse(readFileSync(root + '/package-lock.json', 'utf8'));
  const manifest = packages[''];
  if (root === '.') assert.equal(manifest.peerDependencies.foottrace, process.env.FOOTTRACE_PEER);
  assert.equal((root === '.' ? manifest.devDependencies : manifest.dependencies).foottrace, version);
  const reader = packages['node_modules/foottrace'];
  assert.equal(reader.version, version);
  assert.equal(reader.resolved, `https://registry.npmjs.org/foottrace/-/foottrace-${version}.tgz`);
  assert.equal(reader.integrity, integrity);
}
JS
for root in . tools/why; do
  npm --prefix "$root" ci "${flags[@]}"
done

node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { inspectFoottrace } from './scripts/foottrace-install.mjs';
for (const root of ['.', 'tools/why']) {
  const installed = inspectFoottrace(root, { required: true });
  assert.ok(installed.ok, installed.message);
  assert.equal(installed.version, process.env.FOOTTRACE_RC);
  assert.equal(installed.path, resolve(root, 'node_modules/foottrace'));
  const load = createRequire(resolve(root, 'package.json'));
  assert.equal(typeof load('foottrace/write').RecordFrame.prototype.writeDerived, 'function');
  console.log(root, installed.message);
}
JS

npm run build
npm run test:contract:foottrace
node_modules/.bin/vitest run --maxWorkers=2 \
  src/lib/decide/derive/rule.test.mjs src/lib/filter/invalid-rule.test.mjs \
  test/lib/decide/scenario/ordinary-rule-bytes.test.ts \
  test/lib/runner/derivation-*.test.ts test/lib/runner/derived-*.test.ts
node_modules/.bin/vitest run --config vitest.examples.config.ts test/architecture/door-sizes.test.ts
npm test --prefix tools/why
FOOTPRINT_TEST_COMPUTATIONS=required npm run test:native --prefix tools/why
