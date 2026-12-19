import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const load = (file) => JSON.parse(readFileSync(file));
export const save = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
export const integrity = (path) => 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64');
export const flags = [
  '--strict-peer-deps',
  '--ignore-scripts',
  '--no-fund',
  '--no-audit',
  '--registry=https://registry.npmjs.org',
];

export function run(cwd, args, capture = false) {
  const [name, ...rest] = args;
  if (!capture) console.log('$', ...args);
  return execFileSync(name, rest, {
    cwd,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    maxBuffer: 100 << 20,
  });
}

// Export exact commits. Local replays can supply cached objects, never substitute a checkout's working tree.
export function snapshot(dir, repo, revision, source, paths = []) {
  assert.match(revision, /^[0-9a-f]{40}$/);
  mkdirSync(dir);
  if (!source) {
    source = dir + '.git-source';
    run(dir, ['git', 'init', '-q', source]);
    run(source, [
      'git',
      'fetch',
      '--no-tags',
      '--depth=1',
      'https://github.com/footprintjs/' + repo + '.git',
      revision,
    ]);
  }
  const archive = join(dir, 'checkout.tar');
  run(source, ['git', 'archive', '--format=tar', '--output=' + archive, revision, ...paths]);
  run(dir, ['tar', '-xf', archive]);
  unlinkSync(archive);
  console.log(
    repo,
    revision,
    run(source, ['git', 'rev-parse', revision + '^{tree}'], true)
      .toString()
      .trim(),
  );
}

export function pack(dir, dest, manifest) {
  // Drop all disposable root file references before using the producer as an input.
  if (manifest.name !== 'footprintjs') save(join(dir, 'package.json'), manifest);
  const [item] = JSON.parse(
    run(dir, ['npm', 'pack', '--ignore-scripts', '--offline', '--json', '--pack-destination', dest], true),
  );
  const file = join(dest, item.filename);
  assert(item.files.every(({ path }) => !path.split('/').some((part) => part === '.git' || part === 'checkout.tar')));
  assert.equal(item.integrity, integrity(file));
  assert.equal(item.name, manifest.name);
  assert.equal(item.version, manifest.version);
  console.log('Packed', item.name, item.version, item.integrity);
  return { name: item.name, version: item.version, file, integrity: item.integrity };
}
