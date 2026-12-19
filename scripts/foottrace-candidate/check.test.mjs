import assert from 'node:assert/strict';
import test from 'node:test';
import { candidate, verifyLock } from './install.mjs';
import { profiles, reader, sources } from './profiles.mjs';

const installed = {
  ...reader,
  resolved: 'https://registry.npmjs.org/foottrace/-/foottrace-' + reader.version + '.tgz',
};
const expected = { foottrace: { ...reader, name: 'foottrace' } };
const lock = { '': { name: 'example' }, 'node_modules/foottrace': installed };

test('the checked-in manifest stays untouched when the disposable one opts in', () => {
  const original = { peerDependencies: { foottrace: '^3.3.1' }, devDependencies: { foottrace: '3.5.0' } };
  const snapshot = structuredClone(original);
  const trial = candidate(original);
  assert.deepEqual(original, snapshot);
  assert.equal(trial.peerDependencies.foottrace, '^3.3.1 || ' + reader.version);
  assert.equal(trial.devDependencies.foottrace, reader.version);
  assert.equal(candidate({ dependencies: { foottrace: '^3.3.1' } }).dependencies.foottrace, reader.version);
});

test('a single official RC is required, even through aliases', () => {
  verifyLock(lock, expected);
  for (const field of ['integrity', 'version', 'resolved']) {
    assert.throws(() =>
      verifyLock({ ...lock, 'node_modules/foottrace': { ...installed, [field]: 'different' } }, expected),
    );
  }
  assert.throws(() => verifyLock({ ...lock, 'node_modules/x/node_modules/foottrace': installed }, expected));
  assert.throws(() => verifyLock({ ...lock, 'node_modules/alias': { ...installed, name: 'foottrace' } }, expected));
});

test('every prerequisite is immutable and every consumer has native tests', () => {
  for (const profile of Object.values(profiles)) {
    for (const parent of ['footPrint', ...(profile.parents ?? [])]) assert.match(sources[parent], /^[a-f0-9]{40}$/);
    assert(profile.checks.some((command) => /test/.test(command)));
  }
});
