import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { flags, load, run, save } from './io.mjs';
import { reader } from './profiles.mjs';

export function candidate(manifest) {
  const next = structuredClone(manifest);
  if (next.peerDependencies?.foottrace) next.peerDependencies.foottrace += ' || ' + reader.version;
  const deps = next.dependencies?.foottrace ? 'dependencies' : 'devDependencies';
  next[deps] ??= {};
  next[deps].foottrace = reader.version;
  return next;
}

function workspaces(dir, name, manifest) {
  const files = (manifest.workspaces ?? []).map((root) => join(dir, root, 'package.json'));
  if (name === 'vizfootprint') {
    const demo = join(dir, 'demo-agent/package.json');
    manifest.devDependencies.agentthinkingui = load(demo).dependencies.agentthinkingui;
    files.push(demo);
  }
  for (const file of files) {
    const sub = load(file);
    if (name === 'hcifootprint') sub.dependencies.agentfootprint = manifest.devDependencies.agentfootprint;
    if (sub.name === 'vizfootprint-studio') sub.devDependencies.storydeck = manifest.devDependencies.storydeck;
    if (name === 'hcifootprint' || sub.name === 'vizfootprint-studio') save(file, sub);
  }
  return files;
}

export function verifyLock(packages, expected) {
  for (const [name, spec] of Object.entries(expected)) {
    const root = 'node_modules/' + name;
    const matches = Object.entries(packages).filter(
      ([k, v]) => k === root || k.endsWith('/' + root) || v.name === spec.name,
    );
    // The fixed 9.x golden writer has no Foottrace dependency.
    if (name === 'footprintjs' && packages[''].name === 'footprint-explainable-ui') {
      const golden = matches.findIndex(([k]) => k === 'node_modules/footprintjs-golden');
      assert.ok(golden >= 0);
      const [, entry] = matches.splice(golden, 1)[0];
      assert.equal(entry.version, '9.15.1');
      assert(!entry.dependencies?.foottrace && !entry.peerDependencies?.foottrace);
      assert.equal(
        entry.integrity,
        'sha512-NYXu4saWNn7WLf2z465io5PVMtnk28l3nnhMbE9il/wMQiwW9oAJvJt1DCQu4E5+alrOBiSbz78H09x2glv5CA==',
      );
    }
    assert.deepEqual(
      matches.map(([key]) => key),
      [root],
      name + ' missing or duplicated',
    );
    const item = packages[root];
    assert.equal(item.version, spec.version);
    assert.equal(item.integrity, spec.integrity);
    if (name === 'foottrace')
      assert.equal(item.resolved, 'https://registry.npmjs.org/foottrace/-/foottrace-' + spec.version + '.tgz');
  }
}

export function verifyOwners(manifests) {
  const [root] = manifests;
  const resolve = (path, name) => realpathSync(createRequire(path).resolve(name + '/package.json'));
  for (const pkg of ['foottrace', 'footprintjs']) {
    const owner = resolve(root, pkg);
    for (const file of manifests) assert.equal(resolve(file, pkg), owner, file + ' sees a different ' + pkg);
    console.log(pkg, load(owner).version, owner);
  }
  const local = createRequire(root);
  assert.equal(local('foottrace/package.json').version, reader.version);
  assert.equal(typeof local('foottrace/write').RecordFrame.prototype.writeDerived, 'function');
}

export function install(dir, repo, manifest, inputs) {
  const expected = { foottrace: { ...reader, name: 'foottrace' } };
  const staged = structuredClone(manifest);
  for (const [id, spec] of Object.entries(inputs)) {
    const key = id === 'storydeck' && repo === 'vizfootprint' ? 'storydeck' : spec.name;
    const deps = staged.dependencies?.[key] ? 'dependencies' : 'devDependencies';
    staged[deps] ??= {};
    staged[deps][key] = 'file:' + relative(dir, spec.file);
    expected[key] = spec;
  }
  const root = join(dir, 'package.json');
  const files = workspaces(dir, repo, staged);
  save(root, staged);
  const lock = join(dir, 'package-lock.json');
  if (existsSync(lock)) {
    const old = load(lock);
    // npm can retain an old link or registry entry with the same name and version.
    for (const key of Object.keys(old.packages)) {
      if (key.startsWith('../') || Object.hasOwn(expected, key.split('/').at(-1))) delete old.packages[key];
    }
    save(lock, old);
  }
  run(dir, ['npm', 'install', '--package-lock-only', ...flags]);
  const frozen = readFileSync(lock);
  verifyLock(JSON.parse(frozen).packages, expected);
  run(dir, ['npm', 'ci', ...flags]);
  run(dir, ['npm', 'ls', '--all', ...Object.keys(expected)]);
  for (const [name, spec] of Object.entries(expected)) {
    const path = join(dir, 'node_modules', name, 'package.json');
    assert.equal(load(path).name, spec.name);
    assert.equal(load(path).version, spec.version);
    files.push(path);
  }
  verifyOwners([root, ...files]);
  return () => assert.deepEqual(readFileSync(lock), frozen, 'candidate lock drifted');
}
