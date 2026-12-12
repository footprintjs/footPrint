/**
 * The fence — tests for `scripts/check-layering.mjs` + `scripts/layering.config.cjs`.
 *
 *   unit      the matcher: most specific pattern wins, an unplaced file is an error
 *   boundary  small fixture trees: every way the analysis must say FAIL (and the ways it must not)
 *   boundary  the closed record (C6): an import of any kind out of RECORD_FILES fails
 *   scenario  THE REAL TREE is clean — 0 value-level cycles, every upward edge named, the extracted record cannot return
 *   scenario  the ESLint zones say the same thing the script says; and the lint is live
 *
 * A fence nobody can see fail is a fence nobody can trust, so most of this file is the
 * failing half.
 */
import { ESLint } from 'eslint';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { afterAll, describe, expect, it } from 'vitest';

import { analyse, extractionProblems, format, isExtracted, readEdges } from '../../scripts/check-layering.mjs';
import { recordSymbolsAt } from '../../scripts/doors.mjs';
import layering from '../../scripts/layering.config.cjs';

const { LAYERS, EXCEPTIONS, TYPE_ONLY_ALLOWANCES, RECORD_FILES, compileLayers, rankOf, listSourceFiles, layerZones } =
  layering;
const REPO = resolve(__dirname, '../..');

// Both scenarios need the same source view. The outside-inclusive scan also contains the internal edges.
const sourceFiles: string[] = listSourceFiles(REPO);
const sourceEdges: { from: string; to: string | null; spec: string; kind: string }[] = readEdges(REPO, sourceFiles, {
  outside: true,
});

// ── fixtures ─────────────────────────────────────────────────────────────────

const FIXTURE_LAYERS = [
  { rank: 0, name: 'low', files: ['src/lib/low/**'] },
  { rank: 1, name: 'mid', files: ['src/lib/mid/**'] },
  { rank: 2, name: 'high', files: ['src/lib/high/**'] },
  { rank: 3, name: 'entry', files: ['src/*.ts'] },
];
const made: string[] = [];
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Build a tree of `{ 'src/lib/low/a.ts': 'source' }` under a temp dir and analyse it. */
function run(tree: Record<string, string>, config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'layering-'));
  made.push(root);
  for (const [file, source] of Object.entries(tree)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
  }
  return analyse({
    root,
    config: {
      layers: FIXTURE_LAYERS,
      recordFiles: [],
      exceptions: [],
      typeOnlyAllowances: [],
      ...config,
    },
  });
}

// ── unit: the matcher ────────────────────────────────────────────────────────

describe('the external record-owner boundary', () => {
  it.each([
    { name: 'no record owner', pkg: {}, extracted: false },
    { name: 'an ordinary dependency', pkg: { dependencies: { foottrace: '^1.11.1' } }, extracted: true },
    { name: 'a required peer', pkg: { peerDependencies: { foottrace: '^2.0.0' } }, extracted: true },
    {
      name: 'an optional peer alone',
      pkg: { peerDependencies: { foottrace: '^2.0.0' }, peerDependenciesMeta: { foottrace: { optional: true } } },
      extracted: false,
    },
    { name: 'a development dependency alone', pkg: { devDependencies: { foottrace: '^2.0.0' } }, extracted: false },
  ])('recognizes $name without weakening the source fence', ({ pkg, extracted }) => {
    const root = mkdtempSync(join(tmpdir(), 'layering-owner-'));
    made.push(root);
    writeFileSync(join(root, 'package.json'), JSON.stringify(pkg));
    expect(isExtracted(root)).toBe(extracted);
  });

  it('retains the historical record-import inventory under a required peer', () => {
    expect(recordSymbolsAt(REPO, 'src/advanced.ts')).toContain('SharedMemory');
  });
});

describe('layering config — which layer a file is in', () => {
  const layers = compileLayers([
    { rank: 5, name: 'dir', files: ['src/lib/scope/**'] },
    { rank: 0, name: 'leaf', files: ['src/lib/scope/protection/readonlyInput.ts'] },
    { rank: 3, name: 'deeper dir', files: ['src/lib/scope/protection/**'] },
  ]);

  it('an exact path beats a directory glob, and a deeper directory beats a shallower one', () => {
    expect(rankOf('src/lib/scope/ScopeFacade.ts', layers)).toBe(5);
    expect(rankOf('src/lib/scope/protection/other.ts', layers)).toBe(3);
    expect(rankOf('src/lib/scope/protection/readonlyInput.ts', layers)).toBe(0);
  });

  it('a file no pattern matches has no layer (the fence calls it an error, never a default)', () => {
    expect(rankOf('src/lib/elsewhere/x.ts', layers)).toBeNull();
  });

  it('two equally specific patterns in different layers are refused, not guessed', () => {
    const tied = compileLayers([
      { rank: 1, name: 'a', files: ['src/lib/x/**'] },
      { rank: 2, name: 'b', files: ['src/lib/x/**'] },
    ]);
    expect(() => rankOf('src/lib/x/y.ts', tied)).toThrow(/equally/);
  });
});

// ── boundary: the analysis, on small trees ───────────────────────────────────

describe('check-layering — fixture trees', () => {
  const low = 'export const low = 1;\n';

  it('a tree that only imports downward is clean', () => {
    const r = run({
      'src/lib/low/a.ts': low,
      'src/lib/mid/b.ts': "import { low } from '../low/a.js';\nexport const b = low;\n",
      'src/lib/high/c.ts':
        "import { b } from '../mid/b.js';\nimport { low } from '../low/a.js';\nexport const c = [b, low];\n",
      'src/index.ts': "export { c } from './lib/high/c.js';\n",
    });
    expect(r.ok).toBe(true);
    expect(r.upward).toEqual([]);
    expect(r.moduleCycles).toEqual([]);
  });

  it('a RUNTIME import of a higher layer fails, and the report names the edge', () => {
    const r = run({
      'src/lib/low/a.ts': "import { c } from '../high/c.js';\nexport const a = c;\n",
      'src/lib/high/c.ts': 'export const c = 1;\n',
    });
    expect(r.ok).toBe(false);
    expect(r.upwardUnnamed.map((e) => `${e.from} -> ${e.to}`)).toEqual(['src/lib/low/a.ts -> src/lib/high/c.ts']);
    expect(format(r)).toMatch(/FAIL/);
    expect(format(r)).toMatch(/low\/a\.ts:1 \(L0\) -> high\/c\.ts \(L2\) {3}\[NOT NAMED\]/);
  });

  it('the same edge, NAMED in the config, passes — and is still listed', () => {
    const r = run(
      {
        'src/lib/low/a.ts': "import { c } from '../high/c.js';\nexport const a = c;\n",
        'src/lib/high/c.ts': 'export const c = 1;\n',
      },
      { exceptions: [{ from: 'src/lib/low/a.ts', to: 'src/lib/high/c.ts', reason: 'test' }] },
    );
    expect(r.ok).toBe(true);
    expect(r.upward).toHaveLength(1);
    expect(r.upwardUnnamed).toEqual([]);
    expect(r.namedEdges[0]).toMatchObject({ live: true, upwardUnderTable: true });
  });

  it('a naming covers ONE importer and ONE target — not its neighbours', () => {
    const r = run(
      {
        'src/lib/low/a.ts': "import { c } from '../high/c.js';\nexport const a = c;\n",
        'src/lib/low/other.ts': "import { c } from '../high/c.js';\nexport const o = c;\n",
        'src/lib/high/c.ts': 'export const c = 1;\n',
      },
      { exceptions: [{ from: 'src/lib/low/a.ts', to: 'src/lib/high/c.ts', reason: 'test' }] },
    );
    expect(r.upwardUnnamed.map((e) => e.from)).toEqual(['src/lib/low/other.ts']);
  });

  it('type-only imports are not edges: `import type`, `{ type X }`, and an import used only as a type', () => {
    const tree = {
      'src/lib/high/h.ts': 'export interface H { x: number }\nexport const h = 1;\n',
      'src/lib/low/a.ts': "import type { H } from '../high/h.js';\nexport type A = H;\n",
      'src/lib/low/b.ts': "import { type H } from '../high/h.js';\nexport type B = H;\n",
      // not marked `type`, but only ever used in a type position: tsc erases it, so it is not an edge
      'src/lib/low/c.ts': "import { H } from '../high/h.js';\nexport type C = H;\n",
    };
    const r = run(tree, {
      typeOnlyAllowances: [{ from: 'src/lib/low/*.ts', to: 'src/lib/high/h.ts', reason: 'types' }],
    });
    expect(r.ok).toBe(true);
    expect(r.upward).toEqual([]);
    expect(r.edges.typeOnly).toBe(3);
    expect(r.typeUpward).toHaveLength(3);
    // not a runtime edge — but an upward type reference is still named, or the fence fails
    const unnamed = run(tree);
    expect(unnamed.upward).toEqual([]);
    expect(unnamed.typeUnallowed).toHaveLength(3);
    expect(unnamed.ok).toBe(false);
  });

  it('an `import(…)` TYPE reference is a type edge too — no import declaration shows it, ESLint cannot see it', () => {
    const tree = {
      'src/lib/high/h.ts': 'export interface H { x: number }\n',
      'src/lib/low/a.ts': "export type A = import('../high/h.js').H;\n",
      'src/lib/low/b.ts': "export type B = typeof import('../high/h.js');\n",
    };
    const r = run(tree);
    expect(r.upward).toEqual([]);
    expect(r.typeUnallowed.map((e) => [e.from, e.kind, e.line, e.names])).toEqual([
      ['src/lib/low/a.ts', 'type', 1, ['H']],
      ['src/lib/low/b.ts', 'type', 1, ['*']],
    ]);
    expect(r.ok).toBe(false);
    expect(format(r)).toMatch(/low\/a\.ts:1 \(L0\) -> high\/h\.ts \(L2\) {3}\[NOT ALLOWED/);
    const allowed = run(tree, {
      typeOnlyAllowances: [{ from: 'src/lib/low/*.ts', to: 'src/lib/high/h.ts', reason: 'named' }],
    });
    expect(allowed.ok).toBe(true);
  });

  it('a type import placed BEFORE a value import of the same module does not take its slot (the usual order)', () => {
    const r = run({
      'src/lib/high/h.ts': 'export interface H { x: number }\nexport const h = 1;\n',
      'src/lib/low/a.ts':
        "import type { H } from '../high/h.js';\nimport { h } from '../high/h.js';\nexport const a: H = { x: h };\n",
    });
    expect(r.upwardUnnamed.map((e) => [e.kind, e.line])).toEqual([['value', 2]]);
    expect(r.typeUpward.map((e) => e.line)).toEqual([1]);
  });

  it('a value import next to a type import is still a runtime edge', () => {
    const r = run({
      'src/lib/high/h.ts': 'export interface H { x: number }\nexport const h = 1;\n',
      'src/lib/low/a.ts': "import { type H, h } from '../high/h.js';\nexport const a: H = { x: h };\n",
    });
    expect(r.upwardUnnamed).toHaveLength(1);
  });

  it('a module cycle is reported even when no single file cycles', () => {
    const r = run({
      'src/lib/low/a.ts': "import { b } from '../mid/b.js';\nexport const a = b;\n",
      'src/lib/mid/b.ts': "import { c } from '../low/c.js';\nexport const b = c;\n",
      'src/lib/low/c.ts': 'export const c = 1;\n',
    });
    expect(r.moduleCycles).toEqual([['low', 'mid']]);
    expect(r.fileCycles).toEqual([]);
    expect(r.ok).toBe(false);
  });

  it('a file cycle is reported', () => {
    const r = run({
      'src/lib/low/a.ts': "import { b } from './b.js';\nexport const a = () => b;\n",
      'src/lib/low/b.ts': "import { a } from './a.js';\nexport const b = () => a;\n",
    });
    expect(r.fileCycles).toEqual([['src/lib/low/a.ts', 'src/lib/low/b.ts']]);
    expect(r.ok).toBe(false);
  });

  it('a cycle that goes through a type-only import is not a cycle', () => {
    const r = run({
      'src/lib/low/a.ts': "import type { B } from '../mid/b.js';\nexport type A = B;\nexport const a = 1;\n",
      'src/lib/mid/b.ts': "import { a } from '../low/a.js';\nexport type B = typeof a;\n",
    });
    expect(r.moduleCycles).toEqual([]);
    expect(r.fileCycles).toEqual([]);
  });

  it('a dynamic import() counts for layering but cannot close a load-time cycle', () => {
    const r = run({
      'src/lib/low/a.ts': "export const a = () => import('../high/c.js');\n",
      'src/lib/high/c.ts': "import { a } from '../low/a.js';\nexport const c = a;\n",
    });
    expect(r.edges.lazy).toBe(1);
    expect(r.moduleCycles).toEqual([]);
    expect(r.upwardUnnamed.map((e) => e.kind)).toEqual(['dynamic']);
  });

  it('a file in no layer fails', () => {
    const r = run({ 'src/lib/low/a.ts': low, 'src/lib/stray/x.ts': low });
    expect(r.unassigned).toEqual(['src/lib/stray/x.ts']);
    expect(r.ok).toBe(false);
  });

  it('a named edge that no longer exists fails (the list cannot outlive its reason)', () => {
    const r = run(
      { 'src/lib/low/a.ts': low, 'src/lib/high/c.ts': low },
      { exceptions: [{ from: 'src/lib/low/a.ts', to: 'src/lib/high/c.ts', reason: 'gone' }] },
    );
    expect(r.staleNames).toHaveLength(1);
    expect(r.ok).toBe(false);
  });

  it('a type-only allowance that became a runtime import fails', () => {
    const r = run(
      {
        'src/lib/low/a.ts': "import { c } from '../high/c.js';\nexport const a = c;\n",
        'src/lib/high/c.ts': 'export const c = 1;\n',
      },
      { typeOnlyAllowances: [{ from: 'src/lib/low/a.ts', to: 'src/lib/high/c.ts', reason: 'was type-only' }] },
    );
    expect(r.staleNames[0].why).toMatch(/RUNTIME import now/);
    expect(r.ok).toBe(false);
  });
});

// ── boundary: the closed record (C6) ─────────────────────────────────────────

describe('check-layering — the record names nothing outside itself', () => {
  const record = { recordFiles: ['src/lib/low/rec/**', 'src/lib/mid/rec.ts'] };
  const leaf = 'export const leaf = 1;\nexport interface Leaf { x: number }\n';

  it('a record that imports only record files is clean — and anything may import the record', () => {
    const r = run(
      {
        'src/lib/low/rec/a.ts': leaf,
        'src/lib/mid/rec.ts': "import { leaf } from '../low/rec/a.js';\nexport const rec = leaf;\n",
        'src/lib/high/user.ts': "import { rec } from '../mid/rec.js';\nexport const user = rec;\n",
      },
      record,
    );
    expect(r.ok, format(r)).toBe(true);
    expect(r.recordFiles).toBe(2);
    expect(r.recordEscapes).toEqual([]);
  });

  it('a VALUE import out of the record fails, even downward — and the report names it', () => {
    const r = run(
      {
        'src/lib/low/other.ts': leaf,
        'src/lib/mid/rec.ts': "import { leaf } from '../low/other.js';\nexport const rec = leaf;\n",
      },
      record,
    );
    expect(r.ok).toBe(false);
    expect(r.upward).toEqual([]); // the layering is fine; the record is not
    expect(r.recordEscapes.map((e) => `${e.from} -> ${e.to} (${e.kind})`)).toEqual([
      'src/lib/mid/rec.ts -> src/lib/low/other.ts (value)',
    ]);
    expect(format(r)).toMatch(/mid\/rec\.ts:1 -> low\/other\.ts {3}\[value: a record file imports only record files\]/);
  });

  it('a TYPE-only import out of the record fails too — a record cut along the list must compile alone', () => {
    const r = run(
      {
        'src/lib/low/other.ts': leaf,
        'src/lib/mid/rec.ts': "import type { Leaf } from '../low/other.js';\nexport type Rec = Leaf;\n",
      },
      record,
    );
    expect(r.recordEscapes.map((e) => e.kind)).toEqual(['type']);
    expect(r.ok).toBe(false);
  });

  it('what no import declaration shows — an import() TYPE reference, a package — fails: the record compiled alone', () => {
    const typeRef = run(
      { 'src/lib/low/other.ts': leaf, 'src/lib/mid/rec.ts': "export type Rec = import('../low/other.js').Leaf;\n" },
      record,
    );
    // not an import declaration, but the edge reader sees it — and the compile does too
    expect(typeRef.recordEscapes.map((e) => [e.kind, e.spec])).toEqual([['type', '../low/other.js']]);
    expect(typeRef.recordCompile).toEqual(['compiled alone, the record loads src/lib/low/other.ts']);
    expect(typeRef.ok).toBe(false);

    const pkg = run(
      { 'src/lib/mid/rec.ts': "import type { Thing } from 'not-a-package';\nexport type Rec = Thing;\n" },
      record,
    );
    expect(pkg.recordCompile.join('\n')).toMatch(
      /compiled alone: src\/lib\/mid\/rec\.ts:1 Cannot find module 'not-a-package'/,
    );
    expect(pkg.ok).toBe(false);
  });

  it('a lazy import() out of the record fails', () => {
    const r = run(
      { 'src/lib/low/other.ts': leaf, 'src/lib/mid/rec.ts': "export const rec = () => import('../low/other.js');\n" },
      record,
    );
    expect(r.recordEscapes.map((e) => e.kind)).toEqual(['dynamic']);
    expect(r.ok).toBe(false);
  });

  it('a RECORD_FILES entry that matches nothing, or a record file above L3, is a config error', () => {
    const stale = run({ 'src/lib/low/rec/a.ts': leaf }, { recordFiles: ['src/lib/low/rec/**', 'src/lib/gone/**'] });
    expect(stale.recordProblems).toEqual(['src/lib/gone/** matches no file']);
    expect(stale.ok).toBe(false);

    const above = run(
      { 'src/lib/low/rec/a.ts': leaf, 'src/lib/top/rec.ts': leaf },
      {
        layers: [...FIXTURE_LAYERS, { rank: 4, name: 'top', files: ['src/lib/top/**'] }],
        recordFiles: ['src/lib/low/rec/**', 'src/lib/top/rec.ts'],
      },
    );
    expect(above.recordProblems).toEqual(['src/lib/top/rec.ts is at L4: the record is L0-L3']);
    expect(above.ok).toBe(false);
  });
});

// ── scenario: the real tree ──────────────────────────────────────────────────

describe('the footprintjs source tree', () => {
  const result = analyse({ root: REPO });

  it('passes the fence: 0 value-level cycles, every upward edge named, every file in a layer', () => {
    expect(result.ok, `\n${format(result)}`).toBe(true);
    expect(result.moduleCycles).toEqual([]);
    expect(result.fileCycles).toEqual([]);
    expect(result.unassigned).toEqual([]);
  });

  it('allows the pause capture codec at L0 without an exception', () => {
    const from = 'src/lib/pause/record.ts';
    const to = 'src/lib/capture/checkpointCapture.ts';
    expect(sourceEdges.some((edge) => edge.from === from && edge.to === to && edge.kind === 'value')).toBe(true);
    expect(rankOf(from)).toBe(0);
    expect(rankOf(to)).toBe(0);
    expect(
      EXCEPTIONS.some(
        (edge: { from: string; to: string }) => layering.globToRegExp(edge.from).test(from) && edge.to === to,
      ),
    ).toBe(false);
  });

  it('names exactly the three edges the layering table was written with — and no more', () => {
    expect(EXCEPTIONS.map((e: { from: string; to: string }) => `${e.from} -> ${e.to}`)).toEqual([
      'src/lib/builder/FlowChartBuilder.ts -> src/lib/runner/RunnableChart.ts',
      'src/lib/engine/** -> src/lib/reactive/handles.ts',
      'src/lib/scope/ScopeFacade.ts -> src/lib/detach/spawn.ts',
    ]);
    expect(result.namedEdges.every((n: { live: boolean }) => n.live)).toBe(true);
  });

  it('every upward RUNTIME edge in the tree is one of the named ones', () => {
    expect(result.upward.map((u: { from: string; to: string }) => `${u.from} -> ${u.to}`)).toEqual([
      'src/lib/scope/ScopeFacade.ts -> src/lib/detach/spawn.ts',
    ]);
  });

  it('every upward TYPE-ONLY import is on the allowance list, and the list is short (none below L4 since C6)', () => {
    expect(result.typeUpward.filter((t: { allowance: unknown }) => t.allowance === null)).toEqual([]);
    // 7: the four detach-signature references were hidden `import('…')` types until the fence saw them
    expect(TYPE_ONLY_ALLOWANCES.length).toBeLessThanOrEqual(7);
    expect(TYPE_ONLY_ALLOWANCES.filter((a: { from: string }) => (rankOf(a.from) ?? 0) < 4)).toEqual([]);
  });

  it('the extracted record cannot return, and private, namespace and old-path imports are caught', () => {
    expect(result.extracted).toBe(true);
    expect(result.recordFiles).toBe(0);
    expect(result.extractionProblems).toEqual([]);
    // memory/ has no directory entry, so a former memory/ record file recreated there is unassigned as well as refused.
    const formerMemory = RECORD_FILES.filter((f: string) => f.startsWith('src/lib/memory/'));
    expect(formerMemory.length).toBeGreaterThan(0);
    expect(formerMemory.filter((f: string) => rankOf(f) !== null)).toEqual([]);
    // R1 of the extraction plan: no L0–L3 file names an L4+ file, by value or by type.
    const below = (e: { from: string; to: string }) => (rankOf(e.from) ?? 9) <= 3 && (rankOf(e.to) ?? 0) >= 4;
    expect(result.typeUpward.filter(below)).toEqual([]);
    expect(result.upward.filter(below)).toEqual([]);
    const root = mkdtempSync(join(tmpdir(), 'extraction-boundary-'));
    made.push(root);
    mkdirSync(join(root, 'src/lib/ids'), { recursive: true });
    writeFileSync(
      join(root, 'src/lib/ids/probe.ts'),
      [
        "import type { X } from 'foottrace/lib/private';",
        "import * as trace from 'foottrace';",
        "type Old = import('../memory/types').CommitBundle;",
        "const later = import('foottrace/write');",
      ].join('\n'),
    );
    const problems = extractionProblems(root);
    expect(problems).toHaveLength(4);
    expect(problems.join('\n')).toMatch(/private foottrace path/);
    expect(problems.join('\n')).toMatch(/former record path/);
    expect(problems.filter((p: string) => p.includes('must name their symbols'))).toHaveLength(2);
    // 9.48.2 added this private record leaf after the original extraction inventory.
    // Its historical ownership must still reject a copy restored by a later merge.
    mkdirSync(join(root, 'src/lib/capture'), { recursive: true });
    writeFileSync(join(root, 'src/lib/capture/ownData.ts'), 'export const probe = true;\n');
    expect(extractionProblems(root)).toEqual(['record source remains: src/lib/capture/ownData.ts', ...problems]);
  });
});

// ── scenario: the one Node-only door (10.1, P6) ──────────────────────────────

describe('Node built-ins stay behind footprintjs/sinks', () => {
  const nodeBuiltin = (spec: string) =>
    spec.startsWith('node:') || ['fs', 'path', 'os', 'child_process', 'worker_threads'].includes(spec);

  it('only src/lib/sinks/** imports a Node built-in (the file sink needs node:fs; nothing else may)', () => {
    const importers = sourceEdges
      .filter((e) => e.kind !== 'type' && nodeBuiltin(e.spec))
      .map((e) => e.from)
      .filter((f, i, all) => all.indexOf(f) === i);
    expect(importers.length).toBeGreaterThan(0);
    expect(importers.filter((f) => !f.startsWith('src/lib/sinks/'))).toEqual([]);
  });

  it('only the sinks door reaches src/lib/sinks/** — every other door stays loadable in a browser', () => {
    const graph = new Map<string, string[]>();
    for (const e of sourceEdges) if (e.to && e.kind !== 'type') graph.set(e.from, [...(graph.get(e.from) ?? []), e.to]);
    const reaches = (door: string) => {
      const seen = new Set<string>([door]);
      const stack = [door];
      while (stack.length > 0) {
        for (const next of graph.get(stack.pop()!) ?? []) {
          if (seen.has(next)) continue;
          seen.add(next);
          stack.push(next);
        }
      }
      return [...seen].some((f) => f.startsWith('src/lib/sinks/'));
    };
    const doors = sourceFiles.filter((f) => /^src\/[^/]+\.ts$/.test(f));
    expect(doors.filter(reaches)).toEqual(['src/sinks.ts']);
  });
});

// ── scenario: the ESLint zones agree with the table ──────────────────────────

describe('the ESLint zones', () => {
  const files = sourceFiles.map((file) => ({ file, absolute: join(REPO, file), rank: rankOf(file) }));
  const zones = (layerZones(REPO) as Array<{ target: string | string[]; from: string[] }>).map((zone) => ({
    targets: new Set([zone.target].flat()),
    sources: new Set(zone.from),
  }));
  const named = [...EXCEPTIONS, ...TYPE_ONLY_ALLOWANCES].map((n: { from: string; to: string }) => ({
    from: layering.globToRegExp(n.from),
    to: n.to,
  }));

  it('keeps record files isolated even from ordinary files at their own layer', () => {
    const root = mkdtempSync(join(tmpdir(), 'layering-record-'));
    made.push(root);
    const record = join(root, 'src/lib/capture/freeze.ts');
    const ordinary = join(root, 'src/lib/devMode.ts');
    mkdirSync(dirname(record), { recursive: true });
    writeFileSync(record, 'export const freeze = true;');
    writeFileSync(ordinary, 'export const dev = false;');
    expect(layerZones(root)).toEqual([expect.objectContaining({ target: [record], from: [ordinary] })]);
  });

  it('refuses an unassigned source when constructing the lint rules', () => {
    const root = mkdtempSync(join(tmpdir(), 'layering-missing-'));
    made.push(root);
    mkdirSync(join(root, 'src/lib/memory'), { recursive: true });
    writeFileSync(join(root, 'src/lib/memory/unassigned.ts'), 'export const x = 1;');
    expect(() => layerZones(root)).toThrow('src/lib/memory/unassigned.ts is not in any layer');
  });

  it('rejects a linked source before following it for a snapshot', () => {
    const root = mkdtempSync(join(tmpdir(), 'layering-link-'));
    made.push(root);
    mkdirSync(join(root, 'src'));
    symlinkSync('missing.ts', join(root, 'src/linked.ts'));
    expect(() => listSourceFiles(root, 'src', { rejectSymlinks: true })).toThrow(
      'Source inventory refuses symbolic link: ' + join('src', 'linked.ts'),
    );
  });

  it('forbid exactly the pairs the table forbids: an upward import that is not named', () => {
    const wrong: string[] = [];
    for (const importer of files) {
      const sourceZones = zones.filter((zone) => zone.targets.has(importer.absolute));
      for (const imported of files) {
        const upward = importer.rank < imported.rank && importer.rank <= 7;
        const allowed = named.some(
          (n: { from: RegExp; to: string }) => n.to === imported.file && n.from.test(importer.file),
        );
        const forbidden = sourceZones.some((zone) => zone.sources.has(imported.absolute));
        if (forbidden !== (upward && !allowed)) wrong.push(`${importer.file} -> ${imported.file}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('the lint is LIVE: an upward import is an error, a downward one is not (the real config, run for real)', async () => {
    const eslint = new ESLint({ cwd: REPO });
    const lint = async (code: string, file: string) =>
      (await eslint.lintText(code, { filePath: join(REPO, file) }))[0].messages.filter(
        (m) =>
          m.ruleId === 'import/no-restricted-paths' ||
          m.ruleId === 'import/no-cycle' ||
          m.ruleId === 'no-restricted-imports',
      );
    const up = await lint(
      "import { ScopeFacade } from '../scope/ScopeFacade.js';\nexport const x = ScopeFacade;\n",
      'src/lib/ids/reservedIds.ts',
    );
    expect(up.map((m) => m.ruleId)).toContain('import/no-restricted-paths');
    const down = "import { isDevMode } from '../devMode.js';\nexport const y = isDevMode;\n";
    expect(await lint(down, 'src/lib/memory/redaction.ts')).toEqual([]);
    const privateImport = await lint(
      "import type { X } from 'foottrace/lib/memory/types';\nexport type Y = X;\n",
      'src/lib/memory/redaction.ts',
    );
    expect(privateImport.map((m) => m.ruleId)).toContain('no-restricted-imports');
    const namespace = await lint(
      "import * as record from 'foottrace';\nexport const x = record;\n",
      'src/lib/memory/redaction.ts',
    );
    expect(namespace.map((m) => m.ruleId)).toContain('no-restricted-imports');
  }, 60_000);
});
