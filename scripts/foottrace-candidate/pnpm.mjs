import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { integrity, load, run, save } from './io.mjs';
import { verifyOwners } from './install.mjs';
import { reader } from './profiles.mjs';

// The release jobs for these two libraries require stable pins. Trial-only
// overrides go into a private workspace, never the source or release locks.
export function installPnpm(dir, repo, manifest, inputs) {
  assert.equal(process.versions.node.split('.')[0], '24');
  assert.equal(manifest.packageManager, 'pnpm@12.11.2');
  const tools = join(dir, '..', repo + '-tools');
  mkdirSync(tools);
  const binary = '@pnpm/exe.' + process.platform + '-' + process.arch;
  const pkg = binary + '@12.11.2';
  run(tools, ['npm', 'install', '--prefix', tools, '--ignore-scripts', '--no-audit', '--no-fund', pkg]);
  const lock = join(dir, 'pnpm-lock.yaml');
  const source = readFileSync(lock, 'utf8');
  const toolIntegrity = load(join(tools, 'package-lock.json')).packages['node_modules/' + binary].integrity;
  assert(source.includes("'" + pkg + "':\n    resolution: {integrity: " + toolIntegrity + '}'));
  const pnpm = join(tools, 'node_modules', binary, 'pnpm');
  assert.equal(run(tools, [pnpm, '--version'], true).toString().trim(), '12.11.2');
  const root = join(dir, 'package.json');
  const overrides = ['packages:', '  - .', 'overrides:'];
  manifest.private = true;
  const url = 'https://registry.npmjs.org/foottrace/-/foottrace-' + reader.version + '.tgz';
  const [item] = JSON.parse(run(tools, ['npm', 'pack', '--ignore-scripts', '--json', url], true));
  const archives = [...Object.values(inputs), { ...reader, file: join(tools, item.filename), name: 'foottrace' }];
  mkdirSync(join(dir, 'vendor'), { recursive: true });
  for (const spec of archives) {
    assert.equal(integrity(spec.file), spec.integrity);
    manifest.dependencies[spec.name] = spec.version;
    const rel = 'vendor/candidate-' + spec.name + '.tgz';
    copyFileSync(spec.file, join(dir, rel));
    overrides.push('  ' + spec.name + ': file:' + rel);
  }
  save(root, manifest);
  writeFileSync(join(dir, 'pnpm-workspace.yaml'), overrides.join('\n') + '\n');
  const install = [pnpm, 'install', '--ignore-scripts', '--strict-peer-dependencies'];
  run(dir, [...install, '--lockfile-only', '--no-frozen-lockfile']);
  const frozen = readFileSync(lock, 'utf8');
  for (const spec of archives) assert(frozen.includes(spec.integrity));
  run(dir, [...install, '--frozen-lockfile']);
  const files = [root, createRequire(root).resolve('footprintjs/package.json')];
  if (repo === 'smallbusiness-footprint') {
    const file = join(createRequire(root).resolve('footprint-blueprint'), '../../package.json');
    assert.equal(load(file).name, 'footprint-blueprint');
    files.push(file);
  }
  verifyOwners(files);
  return () => assert.equal(readFileSync(lock, 'utf8'), frozen);
}
