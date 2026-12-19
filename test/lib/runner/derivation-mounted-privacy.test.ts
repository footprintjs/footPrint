import { RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { type TypedScope, derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';

interface State {
  wait: number;
  limit: number;
  late: boolean | null;
}

const settings = { readSources: true, writeProvenance: 'reads-prefix' as const };
const supported = typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived === 'function';
const compare = (s: TypedScope<State>) => derive(s, 'late', { wait: { gt: ref('limit') } });
const checkout = (preseed = false) =>
  flowChart<State>(
    'Seed',
    (s) => {
      s.wait = 805;
      s.limit = 750;
      if (preseed) s.late = true;
    },
    'seed',
  )
    .addFunction('Compare', compare, 'compare')
    .build();
const mapping = { outputMapper: (s: State) => ({ late: s.late }) };
const mounted = (nested: boolean) => {
  const child = nested
    ? flowChart<State>('Wrapper', () => {}, 'wrapper')
        .addSubFlowChartNext('inner', checkout(), 'Inner', mapping)
        .build()
    : checkout();
  return flowChart<State>('Root', () => {}, 'root')
    .addSubFlowChartNext('checkout', child, 'Checkout', mapping)
    .addPausableFunction('Wait', { execute: () => ({}), resume: () => {} }, 'pause')
    .addFunction('Done', () => {}, 'done')
    .build();
};

describe.runIf(supported)('computation privacy on mounted and net-zero outputs', () => {
  it.each([
    [false, false],
    [false, true],
    [true, false],
    [true, true],
  ] as const)(
    'protects mapped outputs after child withdrawal (nested %s, previous mirror %s)',
    async (nested, priorMirror) => {
      const run = new FlowChartExecutor(mounted(nested), settings);
      if (priorMirror) run.setRedactionPolicy({ keys: ['other'] });
      await run.run();
      const checkpoint = run.getCheckpoint();
      if (!checkpoint) throw new Error('Expected a pause');
      run.setRedactionPolicy({ keys: ['late'] });
      await run.resume(checkpoint, true);
      const raw = run.getSnapshot();
      expect(raw.subflowEvidenceGap).toBe('retained-child-evidence-withheld');
      expect(raw.subflowResults).toBeUndefined();
      expect(raw.sharedState.late).toBe(true);
      expect(raw.commitLog[1]).toHaveProperty('overwrite.late', true);
      expect(() => run.getSnapshot({ redact: true })).toThrow(/mirror/);
    },
  );

  it('keeps an unchanged policy usable without inventing a derivation on the parent', async () => {
    const run = new FlowChartExecutor(mounted(true), settings);
    run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    const checkpoint = run.getCheckpoint();
    if (!checkpoint) throw new Error('Expected a pause');
    await run.resume(checkpoint, true);
    const shared = run.getSnapshot({ redact: true });
    expect(shared.sharedState.late).toBe(true);
    expect(run.getSnapshot()).not.toHaveProperty('derivationSources');
    expect(JSON.stringify(shared)).not.toContain('"derivation"');
  });

  it.each(['full', 'delta'] as const)(
    'protects a net-zero write in the root mirror without synthesising a %s row',
    async (commitValues) => {
      const run = new FlowChartExecutor(checkout(), { ...settings, commitValues, initialContext: { late: true } });
      run.setRedactionPolicy({ keys: ['limit'] });
      await run.run();
      const raw = run.getSnapshot();
      const shared = run.getSnapshot({ redact: true });
      expect(raw.sharedState.late).toBe(true);
      expect(shared.initialState?.late).toBe('REDACTED');
      expect(shared.executionTree.next?.stageWrites?.late).toBe('[REDACTED]');
      expect(shared.commitLog[1].trace).toEqual([]);
      expect(shared.sharedState.late).toBe('REDACTED');
    },
  );

  it.each(['full', 'delta'] as const)(
    'protects both aliases of a child with a net-zero %s write',
    async (commitValues) => {
      const chart = flowChart<State>('Root', () => {}, 'root')
        .addSubFlowChartNext('checkout', checkout(true), 'Checkout', mapping)
        .build();
      const run = new FlowChartExecutor(chart, { ...settings, commitValues });
      run.setRedactionPolicy({ keys: ['limit'] });
      await run.run();
      const raw = run.getSnapshot();
      const shared = run.getSnapshot({ redact: true });
      expect(raw.subflowResults?.checkout).toHaveProperty('treeContext.globalContext.late', true);
      expect(shared.sharedState.late).toBe('REDACTED');
      const aliases = Object.values(shared.subflowResults ?? {});
      expect(aliases).toHaveLength(2);
      for (const child of aliases) {
        expect(child).toHaveProperty('treeContext.history.1.trace', []);
        expect(child).toHaveProperty('treeContext.globalContext.late', 'REDACTED');
      }
    },
  );
});
