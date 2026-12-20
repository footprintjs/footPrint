import { memorySink, RecordFrame, SharedMemory } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { DEFAULT_RUN_POLICY, ExecutionRuntime, runPolicy, StageContext } from '../../../src/advanced.js';
import { explain } from '../../../src/explain.js';
import { derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';
import {
  createChildTreeContext,
  serveCompletedChild,
  servedSubflowResults,
} from '../../../src/lib/engine/handlers/servedSubflowResults.js';

interface State {
  start: number;
  end: number;
  low: number;
  high: number;
  outside: boolean | null;
  route: string;
}

const provenance = { readSources: true, writeProvenance: 'reads-prefix' } as const;
const enabled = { ...provenance, captureEvaluations: true };
const supported = Object.getOwnPropertyDescriptor(RecordFrame, 'supportsEvaluations')?.value === true;

describe('direct advanced policies', () => {
  it('preserves legacy advanced readSources lookup when capture is off but keeps executor options strict', () => {
    const sources = { limits: { maxOccurrences: 2 } };
    expect(runPolicy(Object.create({ readSources: sources })).readSources).toBe(sources);
    let calls = 0;
    const advanced = {
      get readSources() {
        calls++;
        return sources;
      },
      captureEvaluations: false,
    };
    expect(runPolicy(advanced).readSources).toBe(sources);
    expect(() => new FlowChartExecutor(ordinary, advanced)).toThrow(/readSources must be plain data/);
    expect(calls).toBe(1);
  });

  it.each(['constructor', 'runtime', 'root', 'bare'])(
    'refuses an invalid %s install without changing state',
    (door) => {
      const initial = runPolicy({ ...provenance, commitValues: 'delta' });
      const runtime = new ExecutionRuntime('Root', 'root', undefined, { flag: true }, initial, undefined, {
        runId: 'run',
      });
      const frame =
        door === 'bare' ? new StageContext('run', 'Bare', 'bare', new SharedMemory()) : runtime.rootStageContext;
      const previous = frame.getPolicy();
      const install = (policy: typeof DEFAULT_RUN_POLICY) => {
        if (door === 'constructor') return new ExecutionRuntime('Root', 'root', undefined, undefined, policy);
        if (door === 'runtime') return runtime.usePolicy(policy);
        frame.usePolicy(policy);
      };
      const candidate = { ...DEFAULT_RUN_POLICY, ...enabled };
      expect(() => install({ ...candidate, readSources: false })).toThrow(/captureEvaluations/);
      expect(() => install({ ...candidate, writeProvenance: 'off' })).toThrow(/captureEvaluations/);
      if (!supported) expect(() => install(candidate)).toThrow(/foottrace/);
      let calls = 0;
      const accessor = Object.defineProperty(candidate, 'captureEvaluations', {
        get() {
          calls++;
          return true;
        },
      });
      expect(() => install(accessor)).toThrow(/plain data/);
      expect(calls).toBe(0);
      expect(frame.getPolicy()).toBe(previous);
      runtime.rootStageContext.setObject([], 'flag', true);
      runtime.rootStageContext.commit();
      expect(runtime.getSnapshot().commitValues).toBe('delta');
      expect(runtime.getSnapshot().commitLog[0]).not.toHaveProperty('unchangedSets');
    },
  );

  it.runIf(supported)(
    'takes a bounded stable copy of direct opt-in settings before passing them to later frames',
    () => {
      const policy = { ...DEFAULT_RUN_POLICY, ...enabled };
      const input = new Proxy(policy, {
        ownKeys() {
          throw new Error('must not enumerate policy');
        },
      });
      const runtime = new ExecutionRuntime('Root', 'root', undefined, { flag: true }, input, undefined, {
        runId: 'run',
      });
      policy.captureEvaluations = false;
      const stage = runtime.newRoot('Next', 'next');
      stage.setObject([], 'flag', true);
      stage.commit();
      expect(runtime.getSnapshot().commitLog[0]).toHaveProperty('unchangedSets', [{ path: 'flag', readKeys: [] }]);
    },
  );
});

function checks(lateMark = false) {
  return flowChart<State>(
    'Measure',
    (s) => {
      s.start = 3;
      s.low = 5;
      s.end = 18;
      s.high = 12;
    },
    'measure',
  )
    .addFunction('Before opening', (s) => derive(s, 'outside', { start: { lt: ref('low') } }), 'early')
    .addFunction(
      'After closing',
      (s) => {
        derive(s, 'outside', { end: { gt: ref('high') } });
        if (lateMark) s.$setValue('high', 12, true);
      },
      'late',
    )
    .addFunction(
      'Route',
      (s) => {
        s.route = s.outside ? 'review' : 'allow';
      },
      'route',
    )
    .build();
}

const ordinary = flowChart<State>(
  'Set',
  (s) => {
    s.outside = true;
  },
  'set',
)
  .addFunction(
    'Repeat',
    (s) => {
      s.outside = true;
    },
    'repeat',
  )
  .build();

describe('evaluation capture admission', () => {
  it('does not enable the extra record for ordinary provenance or explain()', async () => {
    for (const options of [provenance, { captureEvaluations: false }, explain(true)]) {
      const run = new FlowChartExecutor(ordinary, options);
      await run.run();
      expect(run.getSnapshot().commitLog[1]).not.toHaveProperty('unchangedSets');
    }
  });

  it('requires an explicit boolean and both source and prefix capture before any stage runs', () => {
    for (const settings of [
      { ...enabled, readSources: false },
      { ...enabled, writeProvenance: 'off' as const },
    ]) {
      expect(() => new FlowChartExecutor(ordinary, settings)).toThrow(/captureEvaluations requires/);
    }
    let called = false;
    const accessor = Object.defineProperty({ ...provenance }, 'captureEvaluations', {
      get() {
        called = true;
        return true;
      },
    });
    expect(() => new FlowChartExecutor(ordinary, accessor)).toThrow(/captureEvaluations must be plain data/);
    expect(() => new FlowChartExecutor(ordinary, Object.create(accessor))).not.toThrow();
    expect(called).toBe(false);
    expect(() => new FlowChartExecutor(ordinary, { ...enabled, captureEvaluations: 1 as never })).toThrow(/boolean/);
  });

  it.runIf(!supported)('refuses only the new option on a peer without the writer', () => {
    expect(() => new FlowChartExecutor(ordinary, provenance)).not.toThrow();
    expect(() => new FlowChartExecutor(ordinary, enabled)).toThrow(/foottrace/);
    expect(runPolicy(provenance).captureEvaluations).toBe(false);
    expect(() => runPolicy(enabled)).toThrow(/foottrace/);
  });

  it('admits only explicit evaluation settings through the advanced policy factory', () => {
    const inherited = Object.assign(Object.create({ captureEvaluations: true }), provenance);
    expect(runPolicy(inherited).captureEvaluations).toBe(false);
    expect(runPolicy({ ...enabled, captureEvaluations: false }).captureEvaluations).toBe(false);
    expect(() => runPolicy({ ...enabled, captureEvaluations: 1 as never })).toThrow(/boolean/);
    expect(() => runPolicy({ captureEvaluations: true, readSources: true })).toThrow(/requires readSources/);
    expect(() => runPolicy({ captureEvaluations: true, writeProvenance: 'reads-prefix' })).toThrow(
      /requires readSources/,
    );
    expect(() => runPolicy(Object.assign(Object.create(provenance), { captureEvaluations: true }))).toThrow(
      /requires readSources/,
    );
    let calls = 0;
    for (const name of ['captureEvaluations', 'readSources', 'writeProvenance'] as const) {
      const accessor = Object.defineProperty({ ...enabled }, name, {
        get() {
          calls++;
          return enabled[name];
        },
      });
      expect(() => runPolicy(accessor)).toThrow(/plain data/);
    }
    expect(calls).toBe(0);
  });
});

describe.runIf(supported)('evaluation evidence beside net changes', () => {
  it.each(['runtime', 'stage'])('keeps prior equal sets private after a %s policy switch', (target) => {
    const on = runPolicy(enabled);
    const off = runPolicy(provenance);
    const runtime = new ExecutionRuntime(
      'Root',
      'root',
      undefined,
      { flag: true },
      target === 'runtime' ? on : off,
      undefined,
      { runId: 'run' },
    );
    const stage = runtime.rootStageContext;
    if (target === 'stage') stage.usePolicy(on);
    stage.setObject([], 'flag', true);
    stage.commit();
    if (target === 'runtime') runtime.usePolicy(off);
    else stage.usePolicy(off);

    const privateRow = [{ path: 'flag', readKeys: [] }];
    const raw = runtime.getSnapshot();
    expect(raw.commitLog[0]).toHaveProperty('unchangedSets', privateRow);
    expect(runtime.getSnapshot({ redact: true }).commitLog[0]).not.toHaveProperty('unchangedSets');
    const child = {
      subflowId: 'child',
      subflowName: 'Child',
      parentStageId: 'parent',
      treeContext: createChildTreeContext(raw, undefined),
    };
    serveCompletedChild(child, runtime, undefined, undefined, undefined);
    const aliases = new Map([
      ['child', child],
      ['child#1', child],
    ]);
    const shared = servedSubflowResults(aliases, true);
    const plain = servedSubflowResults(aliases, false);
    expect(shared.child).toBe(shared['child#1']);
    for (const key of aliases.keys()) {
      expect(shared[key].treeContext.history[0]).not.toHaveProperty('unchangedSets');
      expect(plain[key].treeContext.history[0]).toHaveProperty('unchangedSets', privateRow);
    }
    expect(runtime.getSnapshot().commitLog[0]).toHaveProperty('unchangedSets', privateRow);
  });

  it.each(['full', 'delta'] as const)('records the new inputs once without a second %s patch', async (commitValues) => {
    const run = new FlowChartExecutor(checks(), { ...enabled, commitValues });
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(saved.sharedState.route).toBe('review');
    expect(saved.commitLog[1].trace[0].derivation.op).toBe('lt');
    expect(saved.commitLog[2]).toMatchObject({ stageId: 'late', trace: [] });
    expect(saved.commitLog[2].overwrite).toEqual({});
    expect(saved.commitLog[2].updates).toEqual({});
    expect(saved.commitLog[2].unchangedSets).toEqual([
      {
        path: 'outside',
        readKeys: ['end', 'high'],
        result: true,
        derivation: {
          version: 1,
          op: 'gt',
          outcome: 'evaluated',
          left: { key: 'end', value: 18, segment: 1, ordinal: 3 },
          right: { key: 'high', value: 12, segment: 1, ordinal: 4 },
        },
      },
    ]);
    expect(saved.readSources.record.occurrences).toMatchObject([
      { key: 'start' },
      { key: 'low' },
      { key: 'end' },
      { key: 'high' },
      { key: 'outside', source: { kind: 'committed', commitIdx: 1 } },
    ]);
  });

  it.each(['off', 'summary'] as const)('respects %s operand retention', async (readTracking) => {
    const run = new FlowChartExecutor(checks(), { ...enabled, readTracking });
    await run.run();
    const row = JSON.parse(JSON.stringify(run.getSnapshot())).commitLog[2].unchangedSets[0];
    expect(row.derivation.left).toEqual({ key: 'end', segment: 1, ordinal: 3 });
    expect(row.derivation.right).toEqual({ key: 'high', segment: 1, ordinal: 4 });
  });

  it.each([false, true])(
    'withholds an operand-marked repeat from private and sink evidence (late %s)',
    async (late) => {
      const sink = memorySink();
      const run = new FlowChartExecutor(checks(late), { ...enabled, sink });
      run.setRedactionPolicy({ keys: [late ? 'unrelated' : 'high'] });
      await run.run();
      expect(run.getSnapshot().commitLog[2]).toHaveProperty('unchangedSets', null);
      const commits = sink.entries.filter((entry) => entry.kind === 'commit');
      expect(commits[2]).toHaveProperty('bundle.unchangedSets', null);
      expect(run.getSnapshot({ redact: true }).sharedState.outside).toBe('REDACTED');
    },
  );

  it.each([false, true])('removes private evidence on the root and both mount aliases (rule %s)', async (rule) => {
    const child = rule ? checks() : ordinary;
    const mounted = flowChart<State>('Root', () => {}, 'root')
      .addSubFlowChartNext('window', child, 'Window')
      .build();
    for (const chart of [child, mounted]) {
      const run = new FlowChartExecutor(chart, enabled);
      if (rule) run.setRedactionPolicy({ keys: ['unrelated'] });
      await run.run();
      const raw = JSON.parse(JSON.stringify(run.getSnapshot()));
      const histories =
        chart === child
          ? [raw.commitLog]
          : Object.values(raw.subflowResults).map((entry: any) => entry.treeContext.history);
      expect(histories).toHaveLength(chart === child ? 1 : 2);
      for (const history of histories) {
        const value = history[rule ? 2 : 1].unchangedSets;
        if (rule) expect(value[0]).toHaveProperty('derivation.op', 'gt');
        else expect(value).toEqual([{ path: 'outside', readKeys: [] }]);
      }
      const shared = JSON.stringify(run.getSnapshot({ redact: true }));
      expect(shared).not.toContain('"unchangedSets"');
      expect(shared).not.toContain('"derivation"');
      let redactions = 0;
      let resumes = 0;
      const guarded = run.getSnapshot({
        get redact() {
          return ++redactions === 1;
        },
        get resumePrefix() {
          return ++resumes === 1;
        },
      });
      expect(guarded.capture).toBeDefined();
      expect(JSON.stringify(guarded)).toBe(shared);
      expect([redactions, resumes]).toEqual([1, 1]);
      expect(JSON.stringify(run.getSnapshot())).toBe(JSON.stringify(raw));
    }
  });

  it('keeps a resumed repeat bound to the new source segment and the original net writer', async () => {
    const chart = flowChart<State>(
      'Seed',
      (s) => {
        s.end = 18;
        s.high = 12;
        s.outside = true;
      },
      'seed',
    )
      .addPausableFunction('Wait', { execute: () => ({}), resume: () => {} }, 'pause')
      .addFunction('Check', (s) => derive(s, 'outside', { end: { gt: ref('high') } }), 'check')
      .build();
    const run = new FlowChartExecutor(chart, enabled);
    run.setRedactionPolicy({ keys: ['unrelated'] });
    await run.run();
    const checkpoint = run.getCheckpoint();
    if (!checkpoint) throw new Error('Expected a pause');
    await run.resume(checkpoint, true);
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(saved.commitLog.at(-1)).toMatchObject({
      trace: [],
      unchangedSets: [{ path: 'outside', derivation: { left: { segment: 2 }, right: { segment: 2 } } }],
    });
    expect(saved.derivationSources[1].record.occurrences).toMatchObject([
      { key: 'end', source: { kind: 'committed', commitIdx: 0 } },
      { key: 'high', source: { kind: 'committed', commitIdx: 0 } },
    ]);
    expect(JSON.stringify(run.getSnapshot({ redact: true }))).not.toContain('"unchangedSets"');
  });
});
