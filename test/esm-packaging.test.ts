/**
 * ESM packaging guards — protect consumer ergonomics:
 *   1. the ESM build is marked `type:module` (loads as true ESM, no warning),
 *   2. the main barrel + every subpath load as true ESM (no ERR_MODULE_NOT_FOUND
 *      from extensionless imports), and
 *   3. tree-shaking works: importing only `flowChart` must NOT drag in the
 *      recorder / detach / trace layers — consumer bundles grow only with what
 *      they actually import;
 *   4. `foottrace/write` (the record writer) loads nothing of the engine, and
 *      `footprintjs/trace` loads only its recorder-side tools and foottrace's
 *      readers — neither the engine nor the writer.
 *
 * Runs against the BUILT dist (dist/esm). Skips when dist isn't built so a bare
 * `vitest` (no prior build) doesn't false-fail; the release pipeline builds first.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const esmDir = resolve(repoRoot, 'dist/esm');
const built = existsSync(resolve(esmDir, 'index.js'));

describe.skipIf(!built)('ESM packaging', () => {
  it('dist/esm is marked type:module', () => {
    const pkg = JSON.parse(readFileSync(resolve(esmDir, 'package.json'), 'utf8'));
    expect(pkg.type).toBe('module');
  });

  it('main barrel + every subpath load as TRUE ESM', () => {
    for (const entry of [
      'index.js',
      'trace.js',
      'recorders.js',
      'detach.js',
      'advanced.js',
      'zod.js',
      'sinks.js',
      'subflow-capture.js',
      'explain.js',
    ]) {
      const path = resolve(esmDir, entry);
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(path)})`], {
        encoding: 'utf8',
      });
      expect(r.status, `${entry} failed to load as ESM:\n${r.stderr}`).toBe(0);
    }
  });

  it('tree-shaking: a minimal flowChart import excludes recorders/detach/trace', async () => {
    const { build } = await import('esbuild');
    const result = await build({
      stdin: {
        contents: `import { flowChart } from ${JSON.stringify(
          resolve(esmDir, 'index.js'),
        )};\nglobalThis.__keep = flowChart;`,
        resolveDir: esmDir,
        loader: 'js',
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      treeShaking: true,
      // no minify: keep identifiers so the absence assertions are reliable
    });
    const out = result.outputFiles[0]!.text;
    // These layers must be pruned from a flowChart-only import.
    for (const decl of ['class TopologyRecorder', 'class InOutRecorder', 'class MilestoneNarrativeFlowRecorder']) {
      expect(out, `${decl} should be tree-shaken out of a flowChart-only import`).not.toContain(decl);
    }
  });

  /**
   * Everything one door hands out, bundled: the text, and the modules the bundler had to read — the door's
   * module graph, which is also what an unbundled import (Node, a CDN, an import map) loads.
   */
  const bundleOf = async (entry: string) => {
    const { build } = await import('esbuild');
    const result = await build({
      stdin: {
        contents: `import * as door from ${JSON.stringify(
          entry.startsWith('foottrace') ? entry : resolve(esmDir, entry),
        )};\nglobalThis.__keep = door;`,
        resolveDir: esmDir,
        loader: 'js',
      },
      bundle: true,
      write: false,
      format: 'esm',
      platform: 'node',
      treeShaking: true,
      metafile: true,
    });
    const modules = Object.keys(result.metafile!.inputs)
      .filter((file) => file !== '<stdin>')
      .map((file) => resolve(repoRoot, file));
    return { text: result.outputFiles[0]!.text, modules };
  };
  // esbuild may emit a class as `class X` or `var X = class`, and renames a clash `X2`: match either way.
  const declares = (out: string, name: string) => new RegExp(`\\b(?:class|var|let|const) ${name}\\d*\\b`).test(out);
  const ENGINE = ['StageContext', 'ScopeFacade', 'FlowchartTraverser', 'FlowChartExecutor', 'RedactionRule'];

  it('default engine doors do not import the optional native capture backend', async () => {
    for (const door of ['index.js', 'advanced.js', 'detach.js', 'zod.js']) {
      const { modules } = await bundleOf(door);
      expect(
        modules.filter((path) =>
          /\/handlers\/handoff(?:\/|\.js)|\/capture\/(?:explainCoverage|fanoutCollections|nativeRootReads)\.js|\/subflow-capture\.js/.test(
            path,
          ),
        ),
        door,
      ).toEqual([]);
    }
  });

  it('foottrace/write bundles the record layer and nothing of the engine', async () => {
    const write = (await bundleOf('foottrace/write')).text;
    for (const name of ['RecordFrame', 'SharedMemory', 'EventLog']) expect(declares(write, name), name).toBe(true);
    for (const name of ENGINE)
      expect(declares(write, name), `${name} must not ride in with foottrace/write`).toBe(false);

    // The control: the same match finds every one of them in the main door's bundle.
    const main = (await bundleOf('index.js')).text;
    for (const name of ENGINE) expect(declares(main, name), `${name} in footprintjs`).toBe(true);
  });

  /**
   * What `/trace` holds (C6) — an allow-list, so the decision is executable: the record's READERS (record files:
   * the fold, the cursor and its stops, the slices, the causal chain, the log queries, the id grammar, the honesty
   * codes, `CommitRangeIndex`) and the recorder-side tools it has always handed out, which stay on
   * `footprintjs/trace` after the extraction (plan section 7.5, last row). Not the writer, which lives in
   * `foottrace/write`, and nothing of the engine (`/advanced`): until C6 it loaded both through the
   * `memory/index.js` barrel.
   */
  const TRACE_TOOLS = [
    // Engine capture-history metadata admission; generic record sequencing and cause walking stay in Foottrace.
    'src/lib/capture/historyData.ts',
    'src/lib/capture/absentEntries.ts', // Engine metadata only; no commit folding or causal traversal.
    'src/lib/capture/noteShape.ts',
    'src/lib/capture/historyTarget.ts',
    'src/lib/capture/historyNote.ts',
    'src/lib/capture/historyTypes.ts',
    'src/lib/capture/nativeCoverage.ts',
    'src/lib/capture/nativeExtent/format.ts', // Producer-owned metadata admission only; native collector stays out.
    'src/lib/capture/nativeClosure/format.ts', // Strict immutable-prefix descriptor codec, no native collection.
    'src/lib/capture/nativeClosure/evidence.ts', // Retained identity/count consistency, not a cause walker.
    'src/lib/capture/readSources.ts', // Native source coverage vocabulary; writer types are erased.
    'src/lib/capture/sourceReadCounts.ts', // Fixed native counters; no source selection.
    'src/lib/capture/storedReadSourceCounts.ts', // Stored owner/count consistency only.
    'src/lib/capture/sourceOwnershipFormat.ts', // Native ownership wire vocabulary and public ID codec composition.
    'src/lib/capture/sourceOwnership.ts', // Bounded native facts; no engine or scope dependency.
    'src/lib/capture/storedSourceOwnership.ts', // Stored ownership consistency; no source selection or graph walking.
    'src/lib/capture/sourceReferenceBudget.ts', // Charges distinct public-reader validation work.
    'src/lib/capture/storedReadSources.ts', // Strict source admission through Foottrace's public codec.
    'src/lib/runner/readStoredCapture.ts',
    'src/lib/runner/storedCaptureAdmission.ts',

    'src/lib/recorder/BoundaryStateStore.ts',
    'src/lib/recorder/KeyedStore.ts',
    'src/lib/recorder/SequenceStore.ts',
    'src/lib/recorder/TopologyRecorder.ts',
    'src/lib/recorder/InOutRecorder.ts',
    'src/lib/recorder/ControlDepRecorder.ts',
    'src/lib/recorder/QualityRecorder.ts',
    'src/lib/recorder/qualityTrace.ts',
    'src/lib/recorder/attemptSeries.ts', // the recorders' one attempt-row predicate (P1c); imports foottrace only
    'src/lib/recorder/decisionFallback.ts', // ControlDepRecorder's wording for a default no rule chose
    'src/lib/memory/redactionValues.ts', // the masked-value constant that wording leaves unquoted; no rule, no engine
    'src/lib/engine/walkSubflowSpec.ts',
    'src/lib/ids/branchSegment.ts',
    'src/lib/devMode.ts', // BoundaryStateStore's dev-mode warning
  ];
  /** A door's modules as the src files they were built from (`lib/memory/verbs.js` → `src/lib/memory/verbs.ts`). */
  const sourcesOf = async (entry: string) =>
    (await bundleOf(entry)).modules
      .filter((m) => m.startsWith(esmDir + '/lib/'))
      .map((m) => 'src/' + m.slice(esmDir.length + 1).replace(/\.js$/, '.ts'));
  const notTrace = (files: string[]) => files.filter((f) => !TRACE_TOOLS.includes(f));

  it('trace admits native extent metadata without loading the native collector', async () => {
    const trace = await bundleOf('trace.js');
    const collector = resolve(esmDir, 'lib/capture/nativeExtent/collector.js');
    expect(trace.modules).not.toContain(collector);
    expect(declares(trace.text, 'NativeExtent')).toBe(false);
    expect(trace.modules).toContain(resolve(esmDir, 'lib/capture/nativeExtent/format.js'));
    expect(trace.modules).not.toContain(resolve(esmDir, 'lib/runner/nativeClosure/record.js'));
    expect(trace.modules).toContain(resolve(esmDir, 'lib/capture/nativeClosure/format.js'));
    expect(trace.modules).toContain(resolve(esmDir, 'lib/capture/nativeClosure/evidence.js'));

    // Positive controls: native execution doors still load the collector and retain its class.
    for (const entry of ['index.js', 'advanced.js']) {
      const native = await bundleOf(entry);
      expect(native.modules, entry).toContain(collector);
      expect(declares(native.text, 'NativeExtent'), entry).toBe(true);
    }
  });

  it('footprintjs/trace loads its recorder tools and foottrace readers, with no local record copy or writer', async () => {
    const trace = await sourcesOf('trace.js');
    expect(notTrace(trace), 'a module that is neither a record file nor a tool /trace hands out').toEqual([]);
    expect(
      TRACE_TOOLS.filter((f) => !trace.includes(f)),
      'every named tool is really loaded',
    ).toEqual([]);
    const modules = (await bundleOf('trace.js')).modules;
    const recordRoot = dirname(require.resolve('foottrace/package.json'));
    const recordModules = modules.filter((file) => file.startsWith(recordRoot + '/'));
    expect(recordModules.length).toBeGreaterThan(0);
    for (const reader of ['time-travel/stateAt', 'slice/sliceForKey', 'run-evidence/loopBackEdges'])
      expect(
        recordModules.some((file) => file.endsWith('/lib/' + reader + '.js')),
        reader,
      ).toBe(true);
    expect(modules.filter((file) => file.startsWith(esmDir + '/lib/time-travel/'))).toEqual([]);
    const text = (await bundleOf('trace.js')).text;
    for (const name of [...ENGINE, 'SharedMemory', 'EventLog', 'RecordFrame', 'TransactionBuffer'])
      expect(declares(text, name), `${name} must not ride in with footprintjs/trace`).toBe(false);

    // The controls: the same checks find the engine in /advanced's graph and the writer in /write's.
    expect(notTrace(await sourcesOf('advanced.js'))).toEqual(
      expect.arrayContaining(['src/lib/memory/StageContext.ts', 'src/lib/memory/redaction.ts']),
    );
    const writerModules = (await bundleOf('foottrace/write')).modules;
    expect(writerModules.every((file) => file.startsWith(recordRoot + '/'))).toBe(true);
    expect(writerModules.some((file) => file.endsWith('/lib/memory/RecordFrame.js'))).toBe(true);
  });
});
