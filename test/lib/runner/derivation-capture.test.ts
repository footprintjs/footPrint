import { memorySink, RecordFrame } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { type TypedScope, derive, flowChart, FlowChartExecutor, ref } from '../../../src/index.js';
import { registerScopeRuntime } from '../../../src/lib/scope/runtime.js';

interface State {
  wait: number;
  limit: number;
  late: boolean | null;
}

const settings = { readSources: true, writeProvenance: 'reads-prefix' as const };
const supported = typeof (RecordFrame.prototype as { writeDerived?: unknown }).writeDerived === 'function';
const checkout = () =>
  flowChart<State>(
    'Wait',
    (s) => {
      s.wait = 805;
    },
    'wait',
  )
    .addFunction(
      'Policy',
      (s) => {
        s.limit = 750;
      },
      'policy',
    )
    .addFunction(
      'Compare',
      (s) => {
        derive(s, 'late', { wait: { gt: ref('limit') } });
      },
      'compare',
    )
    .build();

// Older supported peers still run ordinary charts. The helper must refuse before the first read.
it('refuses unsupported scopes without touching the stage data', () => {
  let accesses = 0;
  const scope = registerScopeRuntime({} as TypedScope<State>, {
    target: {
      getValue: () => ++accesses,
      setValue: () => {
        ++accesses;
      },
    },
    handlesAssignments: true,
  });
  expect(() => derive(scope, 'late', { wait: { gt: ref('limit') } })).toThrow(/native/);
  expect(accesses).toBe(0);
});

it.runIf(!supported)('refuses a peer without native derivation support before access', async () => {
  const run = new FlowChartExecutor(checkout(), settings);
  let reads = 0;
  run.attachScopeRecorder({
    id: 'observed',
    onRead: () => {
      ++reads;
    },
  });
  await expect(run.run()).rejects.toThrow(/foottrace/);
  expect(reads).toBe(0);
});

describe.runIf(supported)('native derivation capture', () => {
  it('binds role ordinals to the executed reads, including a reentrant read by an observer', async () => {
    let observe: (() => number) | undefined;
    const run = new FlowChartExecutor(
      flowChart<State>(
        'Seed',
        (s) => {
          s.wait = 805;
          s.limit = 750;
        },
        'seed',
      )
        .addFunction(
          'Compare',
          (s) => {
            observe = () => s.wait;
            derive(s, 'late', { wait: { gt: ref('limit') } });
          },
          'compare',
        )
        .build(),
      settings,
    );
    run.attachScopeRecorder({
      id: 'nested',
      onRead: () => {
        const read = observe;
        observe = undefined;
        read?.();
      },
    });
    await run.run();
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(saved.readSources.record.occurrences.map((read: { key: string }) => read.key)).toEqual([
      'wait',
      'wait',
      'limit',
    ]);
    expect(saved.commitLog[1].trace[0].derivation).toEqual({
      version: 1,
      op: 'gt',
      outcome: 'evaluated',
      left: { key: 'wait', value: 805, segment: 1, ordinal: 1 },
      right: { key: 'limit', value: 750, segment: 1, ordinal: 3 },
    });
  });

  it.each(['wait', 'limit', 'late'])('protects the result when %s is hidden', async (key) => {
    const sink = memorySink();
    const run = new FlowChartExecutor(checkout(), { ...settings, sink });
    run.setRedactionPolicy({ keys: [key] });
    const retained: unknown[] = [];
    run.attachScopeRecorder({
      id: 'writes',
      onWrite: (event) => {
        if (event.key === 'late') retained.push(event.value);
      },
    });
    await run.run();
    expect(run.getSnapshot().sharedState.late).toBe(true);
    expect(retained).toEqual(['[REDACTED]']);
    const shared = run.getSnapshot({ redact: true });
    expect(shared.sharedState.late).toBe('REDACTED');
    expect(JSON.stringify(shared)).not.toContain('"derivation"');
    expect(JSON.stringify(sink.entries)).not.toContain('"derivation"');
    expect(run.getSnapshot().commitLog[2].trace[0]).not.toHaveProperty('derivation');
  });

  it('strips derivation handles on redacted exports even with an unrelated policy', async () => {
    const run = new FlowChartExecutor(checkout(), settings);
    run.setRedactionPolicy({ keys: ['other'] });
    await run.run();
    const privateLog = run.getSnapshot().commitLog;
    expect(privateLog[2].trace[0]).toHaveProperty('derivation');
    expect(run.getSnapshot({ redact: true }).commitLog[2].trace[0]).not.toHaveProperty('derivation');
    expect(run.getSnapshot().commitLog[2].trace[0]).toHaveProperty('derivation');
  });

  it.each(['summary', 'off'] as const)('never upgrades %s reads into full value retention', async (readTracking) => {
    const run = new FlowChartExecutor(checkout(), { ...settings, readTracking });
    await run.run();
    const row = run.getSnapshot().commitLog[2].trace[0];
    expect(row).toHaveProperty('derivation.left.key', 'wait');
    expect(row).not.toHaveProperty('derivation.left.value');
    expect(row).not.toHaveProperty('derivation.right.value');
  });

  it('keeps attribution and read capture independent', async () => {
    const ordinary = new FlowChartExecutor(checkout(), { readSources: true });
    await ordinary.run();
    expect(ordinary.getSnapshot().sharedState.late).toBe(true);
    expect(ordinary.getSnapshot().commitLog[2].trace[0]).not.toHaveProperty('derivation');
    const local = new FlowChartExecutor(checkout(), { writeProvenance: 'reads-prefix' });
    await local.run();
    const row = local.getSnapshot().commitLog[2].trace[0];
    expect(row).toHaveProperty('derivation.left.key', 'wait');
    expect(row).not.toHaveProperty('derivation.left.ordinal');
    expect(row).not.toHaveProperty('derivation.right.ordinal');
  });
});

describe.runIf(supported)('derived records at scope boundaries', () => {
  it('keeps the child book local and projects both aliases without its source references', async () => {
    const chart = flowChart('Root', () => {}, 'root')
      .addSubFlowChartNext('checkout', checkout(), 'Checkout')
      .build();
    const run = new FlowChartExecutor(chart, settings);
    run.setRedactionPolicy({ keys: ['unrelated'] });
    await run.run();
    const raw = JSON.parse(JSON.stringify(run.getSnapshot()));
    const safe = JSON.parse(JSON.stringify(run.getSnapshot({ redact: true })));
    expect(raw.subflowResults.checkout.treeContext.history.at(-1).trace[0]).toHaveProperty('derivation');
    expect(raw.subflowResults.checkout.treeContext.readSources.record.address.drillPath).toHaveLength(1);
    expect(JSON.stringify(safe)).not.toContain('"derivation"');
  });

  it('refuses the misleading raw fallback when asked for a shared computation without a mirror', async () => {
    const run = new FlowChartExecutor(checkout(), settings);
    await run.run();
    expect(() => run.getSnapshot({ redact: true })).toThrow(/mirror/);
    expect(run.getSnapshot().sharedState.late).toBe(true);
  });

  it('binds a resumed comparison to both the preserved prefix and a fresh source segment', async () => {
    const chart = flowChart<State>(
      'Seed',
      (s) => {
        s.wait = 805;
        s.limit = 750;
      },
      'seed',
    )
      .addFunction(
        'Compare',
        (s) => {
          derive(s, 'late', { wait: { gt: ref('limit') } });
        },
        'compare',
      )
      .addPausableFunction(
        'Wait for owner',
        {
          execute: () => ({}),
          resume: (s) => {
            s.limit = 850;
          },
        },
        'approval',
      )
      .addFunction(
        'Check again',
        (s) => {
          derive(s, 'late', { wait: { gt: ref('limit') } });
        },
        'again',
      )
      .build();
    const run = new FlowChartExecutor(chart, settings);
    run.setRedactionPolicy({ keys: ['unrelated'] });
    await run.run();
    const prefix = run.getSnapshot();
    const checkpoint = run.getCheckpoint();
    if (!checkpoint) throw new Error('Expected a pause');
    await run.resume(checkpoint, true);
    const saved = JSON.parse(JSON.stringify(run.getSnapshot()));
    expect(saved.sharedState.late).toBe(false);
    expect(saved.derivationSources).toHaveLength(2);
    expect(saved.derivationSources[0]).toEqual(JSON.parse(JSON.stringify(prefix.readSources)));
    expect(saved.derivationSources[1].record.occurrences).toMatchObject([
      { key: 'wait', disposition: 'released', source: { kind: 'committed', commitIdx: 0 } },
      { key: 'limit', disposition: 'released', source: { kind: 'committed', commitIdx: prefix.commitLog.length } },
    ]);
    expect(saved.commitLog.at(-1).trace[0].derivation).toMatchObject({
      left: { segment: 2, ordinal: 1 },
      right: { segment: 2, ordinal: 2 },
    });
    expect(run.getSnapshot({ redact: true })).not.toHaveProperty('derivationSources');

    const fresh = new FlowChartExecutor(chart, settings);
    await fresh.resume(JSON.parse(JSON.stringify(checkpoint)), true);
    expect(fresh.getSnapshot()).not.toHaveProperty('derivationSources');
    expect(fresh.getSnapshot().readSources?.limitations).toContain('source-history-not-included');
  });
});
