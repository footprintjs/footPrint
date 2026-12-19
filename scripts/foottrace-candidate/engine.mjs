import assert from 'node:assert/strict';
import { join } from 'node:path';
import { flags, load, run } from './io.mjs';
import { verifyLock, verifyOwners } from './install.mjs';
import { reader } from './profiles.mjs';

// Use the real engine draft and its reviewed npm lock, without a version override.
export function verifyEngine(dir) {
  const file = join(dir, 'package.json');
  const manifest = load(file);
  assert.equal(manifest.name, 'footprintjs');
  assert.equal(manifest.devDependencies.foottrace, '^' + reader.version);
  assert(manifest.peerDependencies.foottrace.split(' || ').includes('^' + reader.version));
  verifyLock(load(join(dir, 'package-lock.json')).packages, { foottrace: { ...reader, name: 'foottrace' } });
  run(dir, ['npm', 'ci', ...flags]);
  verifyOwners([file]);
  run(dir, ['npm', 'run', 'build']);
  run(dir, ['npm', 'run', 'test:contract:foottrace']);
}
