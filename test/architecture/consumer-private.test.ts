/** The audit must use the private demo's own dependencies and preserve candidate-only failures. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  declaredRange,
  judge,
  judgeOutOfRange,
  leg as checkLeg,
  prepareWorkspace,
  repeatKeys,
  repeatNote,
} from '../../scripts/audit-consumers.mjs';
import { runCheck, vitestOutcomes } from '../../scripts/consumer-results.mjs';
import { privateInstallProblem } from '../../scripts/consumer-workspace.mjs';

const roots: string[] = [];
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-private-'));
  roots.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  roots.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});
const viz = JSON.parse(readFileSync(resolve('scripts/family.json'), 'utf8')).family.find(
  (entry: { package: string }) => entry.package === 'vizfootprint',
);
const files = (root: string, file: string, data: object) => {
  const path = join(root, file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
};

function hostFixture() {
  const repo = temp();
  const demo = join(repo, 'demo-agent');
  const links: Record<string, object> = {};
  const dependencies: Record<string, string> = { host: '1.0.0' };
  files(demo, 'node_modules/host/package.json', { name: 'host', version: '1.0.0' });
  for (const name of ['footprintjs', 'foottrace']) {
    const location = 'node_modules/' + name;
    const pkg = join(repo, location);
    files(pkg, 'package.json', { name, version: '1.0.0', main: 'index.js' });
    files(pkg, 'index.js', {});
    symlinkSync(pkg, join(demo, location), 'dir');
    links[location] = { link: true, resolved: '../' + location };
    dependencies[name] = 'file:../' + location;
  }
  const local = { ...links, 'node_modules/host': { version: '1.0.0', integrity: 'locked' } };
  files(demo, 'package.json', { private: true, dependencies });
  files(demo, 'package-lock.json', {
    packages: {
      '': { dependencies },
      ...local,
      'node_modules/platform-only': { optional: true, os: ['other'] },
      '../node_modules/footprintjs': { version: '1.0.0' },
    },
  });
  files(demo, 'node_modules/.package-lock.json', {
    packages: { ...local, '../node_modules/footprintjs': { version: '1.0.0', peerDependencies: { foottrace: '^1' } } },
  });
  const check = () => privateInstallProblem(repo, viz.privateInstall, new Set());
  return { repo, demo, check };
}

describe('separately locked demo', () => {
  it('ignores changed parent link metadata and absent optional packages but verifies the demo and every private resolver', () => {
    const { demo, check } = hostFixture();
    expect(check()).toBeNull();
    const nested = 'node_modules/host/node_modules/footprintjs';
    files(demo, nested + '/package.json', { name: 'footprintjs', version: '1.0.0', main: 'index.js' });
    files(demo, nested + '/index.js', {});
    expect(check()).toContain('different footprintjs');
  });
  it('rejects broken or redirected shared links and a stale private installation', () => {
    const { repo, demo, check } = hostFixture();
    const link = join(demo, 'node_modules/foottrace');
    rmSync(link);
    expect(check()).toContain('cannot verify');
    symlinkSync(join(repo, 'node_modules/footprintjs'), link, 'dir');
    expect(check()).toContain('foottrace must link');
    files(demo, 'node_modules/.package-lock.json', { packages: {} });
    expect(check()).toContain('differs from the private lock');
  });
  it('runs the private install after strict root CI and treats a failed install as missing evidence', () => {
    const root = temp();
    const notes = new Set<string>();
    const commands: string[] = [];
    const io = {
      clone: (_entry: unknown, dir: string) => {
        files(dir, 'package.json', {
          name: 'app',
          devDependencies: { footprintjs: '14.11.0' },
          peerDependencies: { footprintjs: '^14 || ^15' },
        });
        return null;
      },
      run: (command: string) => {
        commands.push(command);
        return { ok: command !== 'npm run install:demo-agent', seconds: 1 };
      },
    };
    const { dirs, installedDirs, originalManifests, installOptions } = prepareWorkspace(viz, root, {}, io, notes);
    const run = () =>
      checkLeg('footprintjs@14.11.0', dirs, [], viz.checks, notes, installedDirs, originalManifests, installOptions);
    const first = run();
    expect(commands).toEqual([
      expect.stringMatching(/^npm update --package-lock-only --strict-peer-deps/),
      expect.stringMatching(/^npm ci --strict-peer-deps/),
      'npm run install:demo-agent',
    ]);
    expect(first[0].ok).toBe(false);
    expect(first.slice(1).every((step: { skipped?: boolean }) => step.skipped)).toBe(true);
    expect(judge(first, run())).toBe('no verdict');
    expect(commands.slice(3)).toEqual(commands.slice(0, 3));
  });
  it('keeps the demo packages out of the root install and uses their lock for the label only', () => {
    const repo = temp();
    const demo = join(repo, 'demo-agent');
    const pkg = { peerDependencies: { footprintjs: '^14 || ^15' }, devDependencies: { footprintjs: '14.11.0' } };
    files(repo, 'package-lock.json', { packages: { '': pkg } });
    files(demo, 'package-lock.json', {
      packages: { 'node_modules/agentfootprint': { version: '21.3.0', peerDependencies: { footprintjs: '^14.11.0' } } },
    });
    expect(viz.registry).toBeUndefined();
    expect(viz.installStrategy).toBe('packaged');
    expect(viz.privateInstall).toEqual({ dir: 'demo-agent', command: 'npm run install:demo-agent' });
    expect(viz.setup).toBe('npx playwright-core install chromium-headless-shell');
    expect(viz.checks).toEqual(['npm run build:ui', 'npm run typecheck', 'npm test']);
    expect(viz.vitestCheck).toBe('npm test');
    const found = declaredRange([repo], [], new Map([[repo, pkg]]), { privateInstall: viz.privateInstall });
    expect(found.declarations).toEqual([
      { who: 'own', field: 'peerDependencies', range: '^14 || ^15', statement: true },
      { who: 'agentfootprint@21.3.0', field: 'peer', range: '^14.11.0', statement: false },
    ]);
  });
});

describe('test results on a red command', () => {
  const leg = (outcomes: Map<string, string> | null) => [
    { key: 'install footprintjs', ok: true },
    { key: 'npm test', ok: false, outcomes },
  ];
  const candidate = leg(
    new Map([
      ['shared', 'failed'],
      ['candidate', 'failed'],
    ]),
  );
  const published = leg(
    new Map([
      ['shared', 'failed'],
      ['candidate', 'passed'],
      ['other', 'failed'],
    ]),
  );
  it('does not hide a candidate failure behind an unrelated published failure in the same command', () => {
    expect(repeatKeys(candidate, published)).toEqual(['npm test']);
    expect(judge(candidate, published, true, candidate)).toBe('BLOCKING');
    expect(judgeOutOfRange(candidate, published, true, candidate)).toBe('needs migration');
    expect(judge(candidate, published, true, [candidate[0], { key: 'npm test', ok: true }])).toBe('flaky');
    expect(judge(candidate, candidate)).toBe('own failure');
  });
  it('confirms only the original candidate-only assertions on a red retry', () => {
    const recovered = leg(
      new Map([
        ['shared', 'failed'],
        ['candidate', 'passed'],
      ]),
    );
    expect(judge(candidate, published, true, recovered)).toBe('flaky');
    expect(judgeOutOfRange(candidate, published, true, recovered)).toBe('flaky');
    expect(repeatNote(candidate, ['npm test'], recovered, published)).toContain('shared failures remain');
    for (const outcomes of [
      null,
      new Map([['shared', 'failed']]),
      new Map([['candidate', 'ambiguous failure']]),
      new Map([
        ['candidate', 'passed'],
        ['new', 'failed'],
      ]),
      new Map([
        ['candidate', 'pending'],
        ['shared', 'failed'],
      ]),
    ]) {
      expect(judge(candidate, published, true, leg(outcomes))).toBe('no verdict');
      expect(judgeOutOfRange(candidate, published, true, leg(outcomes))).toBe('needs migration');
    }
    expect(judge(candidate, published, true, leg(new Map([['candidate', 'failed']])))).toBe('BLOCKING');
  });
  it('retains a clear candidate-only failure alongside an unknown comparison', () => {
    const partial = leg(
      new Map([
        ['shared', 'pending'],
        ['candidate', 'passed'],
        ['other', 'failed'],
      ]),
    );
    expect(judge(candidate, partial, true, candidate)).toBe('BLOCKING');
    const unknown = { key: 'unknown', ok: false, outcomes: null };
    const first = [...candidate, unknown];
    expect(judge(first, [...published, unknown], true, first)).toBe('BLOCKING');
  });
  it('needs a real comparison when both legs fail', () => {
    for (const unavailable of [
      null,
      new Map([['shared', 'failed']]),
      new Map([
        ['shared', 'failed'],
        ['candidate', 'pending'],
      ]),
    ]) {
      expect(judge(candidate, leg(unavailable))).toBe('no verdict');
    }
  });
});

describe('Vitest evidence', () => {
  const report = (dir: string, failed: string) => ({
    numFailedTests: 1,
    testResults: [
      {
        name: join(dir, 'suite.test.ts'),
        status: 'failed',
        assertionResults: ['A', 'B', 'duplicate', 'duplicate'].map((title) => ({
          title,
          ancestorTitles: ['parent'],
          status: failed === title ? 'failed' : 'passed',
        })),
      },
    ],
  });
  it('compares JSON in separate workspaces and never reads a stale report', () => {
    const reports: string[] = [];
    const leg = (failed?: string) => {
      const dir = temp();
      const step = runCheck('npm test', dir, viz.vitestCheck, (command: string) => {
        expect(command).toContain('--reporter=default --reporter=json');
        const path = command.split("--outputFile.json='")[1].split("'")[0];
        reports.push(path);
        if (failed) writeFileSync(path, JSON.stringify(report(dir, failed)));
        return { ok: false };
      });
      return [
        { key: 'install footprintjs', ok: true },
        { key: 'npm test', ...step },
      ];
    };
    const candidate = leg('A');
    const published = leg('B');
    expect(judge(candidate, published, true, leg('A'))).toBe('BLOCKING');
    expect(judge(candidate, leg('A'))).toBe('own failure');
    expect(judge(candidate, leg())).toBe('no verdict');
    expect(reports.some((path) => existsSync(path))).toBe(false);
    expect(new Set(reports).size).toBe(reports.length);
  });
  it('refuses incomplete counts and ambiguous failures', () => {
    const dir = temp();
    expect(vitestOutcomes({ ...report(dir, 'A'), numFailedTests: 2 }, dir)).toBeNull();
    const duplicate = vitestOutcomes({ ...report(dir, 'duplicate'), numFailedTests: 2 }, dir);
    const steps = [
      { key: 'install', ok: true },
      { key: 'npm test', ok: false, outcomes: duplicate },
    ];
    expect(judge(steps, steps)).toBe('no verdict');
  });
});
