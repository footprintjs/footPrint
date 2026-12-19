import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load, pack, run, snapshot } from './io.mjs';
import { candidate, install } from './install.mjs';
import { profiles, reader, sources } from './profiles.mjs';
import { installPnpm } from './pnpm.mjs';
import { verifyEngine } from './engine.mjs';

const [checkout, name, version] = process.argv.slice(2);
const target = name?.split('/')[1];
assert(name === 'footprintjs/' + target && Object.hasOwn(profiles, target) && target !== 'footPrint');
assert.equal(version, reader.version);
const src = resolve(checkout);
const head = run(src, ['git', 'rev-parse', 'HEAD'], true).toString().trim();
const workspace = mkdtempSync(join(tmpdir(), 'foottrace-candidate-'));
const cache = process.env.FOOTTRACE_LOCAL_SOURCES;
const packed = new Map();

function exercise(repo) {
  if (packed.has(repo)) return packed.get(repo);
  const profile = profiles[repo];
  const parents = ['footPrint', ...(profile.parents ?? [])];
  const inputs = Object.fromEntries(parents.map((parent) => [parent, exercise(parent)]));
  const dir = join(workspace, repo);
  const isCaller = repo === target;
  snapshot(dir, repo, isCaller ? head : sources[repo], isCaller ? src : cache && join(cache, repo));
  if (repo === 'footprint-playground') {
    // The raw examples are separate data files, never part of the installed engine.
    snapshot(
      join(workspace, 'legacy'),
      'footPrint',
      '16c640b007a86d18c6553f39c6282a69a514b445',
      cache && join(cache, 'legacy'),
      ['examples'],
    );
    run(dir, ['ln', '-sfn', '../../../legacy/examples', 'src/samples/examples']);
  }
  const current = load(join(dir, 'package.json'));
  const manifest = candidate(current);
  const verify = (profile.pnpm ? installPnpm : install)(dir, repo, manifest, inputs);
  if (repo === 'vizfootprint' && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
    run(dir, ['npm', 'exec', '--no', '--', 'playwright', 'install', 'chromium', '--only-shell']);
  }
  for (const command of profile.checks) {
    if (isCaller || command === 'npm run build') run(dir, command.split(' '));
  }
  verify();
  if (!isCaller) packed.set(repo, pack(dir, workspace, manifest));
  return packed.get(repo);
}

try {
  const runner = cache ? join(cache, 'footPrint') : resolve(import.meta.dirname, '../..');
  const engine = join(workspace, 'footPrint');
  snapshot(engine, 'footPrint', sources.footPrint, runner);
  verifyEngine(engine);
  packed.set('footPrint', pack(engine, workspace, load(join(engine, 'package.json'))));
  exercise(target);
  console.log('Pass', target, head, process.version, reader.version);
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
