import { describe, expect, it, vi } from 'vitest';

import { registerScopeRuntime } from '../../../src/advanced.js';
import { flushAllDetached, immediateDriver } from '../../../src/detach.js';
import { explain } from '../../../src/explain.js';
import { type RuntimeSnapshot, flowChart, FlowChartExecutor, getSubtreeSnapshot } from '../../../src/index.js';
import { SubflowExecutor } from '../../../src/lib/engine/handlers/SubflowExecutor.js';
import { ExecutionRuntime } from '../../../src/lib/runner/ExecutionRuntime.js';

function capture(snapshot: RuntimeSnapshot) {
  if (snapshot.capture?.version !== 3) throw new Error('Expected an explain capture note');
  return snapshot.capture;
}

const gap = (status: string, ...reasons: string[]) => ({ status, reasons: expect.arrayContaining(reasons) });
const wait = () => ({ execute: () => 'Continue?', resume: () => undefined });
const quiet = { log() {}, error() {}, warn() {}, info() {}, debug() {} };

describe('explain capture evidence gaps on the locked peer', () => {
  it('attests the native read but withholds matching evidence from a non-native custom scope', async () => {
    const values: number[] = [];
    const chart = flowChart<void, { invoice: number }>(
      'Seed',
      (scope) => {
        scope.invoice = 7;
      },
      'seed',
    )
      .addFunction(
        'Read',
        (scope) => {
          values.push(scope.invoice);
        },
        'read',
      )
      .build();
    const native = new FlowChartExecutor(chart, explain(true));
    const custom = new FlowChartExecutor(
      chart,
      explain(true, {
        scopeFactory: () => registerScopeRuntime({ invoice: 7 }, { target: {}, handlesAssignments: true }),
      }),
    );

    await native.run();
    await custom.run();
    expect(values).toEqual([7, 7]);
    expect(capture(native.getSnapshot()).channels.reads).toMatchObject({ status: 'collected' });
    expect(capture(custom.getSnapshot()).channels).toMatchObject({
      reads: gap('unknown', 'unsupported-scope'),
      nestedReads: gap('unknown', 'unsupported-scope'),
      attention: gap('unknown', 'unsupported-scope'),
      inputHandoff: gap('unknown', 'unsupported-scope'),
      outputHandoff: gap('unknown', 'unsupported-scope'),
      fanoutHandoff: gap('unknown', 'unsupported-scope'),
    });
  });

  it('withholds child evidence while the mounted child is waiting and serves the new leg on cold resume', async () => {
    const child = flowChart('Start child', () => undefined, 'child')
      .addPausableFunction('Wait', wait(), 'wait')
      .addFunction(
        'Finish',
        (scope) => {
          scope.completed = true;
        },
        'finish',
      )
      .build();
    const chart = flowChart('Start', () => undefined, 'start')
      .addSubFlowChartNext('mount', child, 'Child', { inputMapper: () => ({ item: 1 }) })
      .build();
    const original = new FlowChartExecutor(chart, explain(true));
    await original.run();
    const paused = original.getSnapshot();
    expect(capture(paused).channels.inputHandoff).toMatchObject(gap('partial', 'missing-child', 'interval-incomplete'));
    expect(paused.subflowResults?.mount).toBeUndefined();

    const checkpoint = JSON.parse(JSON.stringify(original.getCheckpoint()));
    expect(checkpoint.capture).toMatchObject({
      persistence: 'memory-only',
      limitations: expect.arrayContaining(['checkpoint-history-not-included']),
    });
    const fresh = new FlowChartExecutor(chart, explain(true));
    await fresh.resume(checkpoint);
    const resumed = fresh.getSnapshot();
    const completedChild = getSubtreeSnapshot(resumed, 'mount');
    expect(resumed.runId).not.toBe(paused.runId);
    expect(resumed.logAddress).toEqual({ logRunId: resumed.runId, drillPath: [] });
    expect(capture(resumed).boundary.status).toBe('completed');
    expect(completedChild?.sharedState).toMatchObject({ item: 1, completed: true });
    expect(capture(resumed).channels.inputHandoff).toMatchObject(gap('partial', 'interval-incomplete'));
    expect(resumed.subflowResults?.mount?.treeContext?.capture).toMatchObject({
      boundary: { status: 'completed' },
      commits: { from: 0 },
    });
  });

  it('reports truncated and failed fanout while retaining observed slots', async () => {
    const chart = flowChart('Start', () => undefined, 'start')
      .addParallelForEach('Fan', 'fan', {
        items: () => [1, 2, 3],
        branch: (item) =>
          flowChart(
            'Work',
            () => {
              if (item === 2) throw new Error('fixture branch failure');
              return item;
            },
            'work',
          ).build(),
        into: 'results',
        maxBranches: 2,
      })
      .setLogger(quiet)
      .build();
    const executor = new FlowChartExecutor(chart, explain(true));
    await executor.run();

    const snapshot = executor.getSnapshot();
    expect(
      snapshot.fanoutCollections?.collections[0]?.slots.map(({ index, observation }) => [index, observation]),
    ).toEqual([
      [0, 'explicit-output'],
      [1, 'failed-slot'],
    ]);
    expect(capture(snapshot).channels.fanoutHandoff).toMatchObject(
      gap('partial', 'budget-exhausted', 'capture-failed', 'missing-evidence'),
    );
  });

  it('says that the fanout of a resumed per-item step was not seen whole', async () => {
    const chart = (asks: boolean) =>
      flowChart('Start', () => undefined, 'start')
        .addParallelForEach('Each', 'each', {
          items: () => ['a', 'b'],
          branch: (item) =>
            (asks && item === 'b'
              ? flowChart('In', () => undefined, 'in').addPausableFunction('Wait', wait(), 'wait')
              : flowChart('In', () => undefined, 'in')
            ).build(),
          into: 'results',
          maxBranches: 2,
        })
        .build();
    const whole = new FlowChartExecutor(chart(false), explain(true));
    await whole.run();
    expect(capture(whole.getSnapshot()).channels.fanoutHandoff).toMatchObject({ status: 'collected' });

    const same = new FlowChartExecutor(chart(true), explain(true));
    await same.run();
    const checkpoint = same.getCheckpoint()!;
    const cold = new FlowChartExecutor(chart(true), explain(true));
    for (const executor of [same, cold]) {
      await executor.resume(checkpoint, 'Approved');
      const snapshot = executor.getSnapshot();
      expect(snapshot.fanoutCollections?.collections ?? []).toEqual([]);
      expect(capture(snapshot).channels.fanoutHandoff).toMatchObject(gap('partial', 'interval-incomplete'));
    }
  });

  it('does not certify commit evidence when cloning a pending value fails', async () => {
    const chart = flowChart(
      'Write',
      (scope) => {
        scope.callback = () => undefined;
      },
      'write',
    )
      .setLogger(quiet)
      .build();
    const executor = new FlowChartExecutor(chart, explain(true));
    await expect(executor.run()).rejects.toMatchObject({ name: 'DataCloneError' });
    const snapshot = executor.getSnapshot();
    expect(snapshot.sharedState).not.toHaveProperty('callback');
    expect(capture(snapshot).channels).toMatchObject({
      writes: gap('failed', 'capture-failed'),
      commitWrites: gap('failed', 'capture-failed'),
      writePrefixes: gap('failed', 'capture-failed'),
      inputHandoff: gap('unknown', 'missing-evidence'),
      attention: gap('partial', 'missing-evidence'),
    });
  });

  it('reports the nested evidence gap when neither reads nor write prefixes are collected', async () => {
    const chart = flowChart(
      'Read',
      (scope) => {
        scope.invoice = { total: 12 };
        scope.total = scope.invoice.total;
      },
      'read',
    ).build();
    const executor = new FlowChartExecutor(chart, explain(true, { readTracking: 'off', writeProvenance: 'off' }));
    await executor.run();
    expect(executor.getSnapshot().sharedState).toMatchObject({ total: 12 });
    expect(capture(executor.getSnapshot()).channels).toMatchObject({
      nestedReads: gap('partial', 'missing-evidence'),
      reads: { status: 'disabled', reasons: [] },
      writePrefixes: { status: 'disabled', reasons: [] },
    });
  });
});

it('records an executor detach only against the run that owns it', async () => {
  let childRuns = 0;
  const child = flowChart(
    'Audit',
    () => {
      childRuns++;
    },
    'audit',
  )
    .setLogger(quiet)
    .build();
  let runSideEffect = true;
  const chart = flowChart(
    'Parent',
    () => {
      if (runSideEffect) executor.detachAndForget(immediateDriver, child);
    },
    'parent',
  )
    .setLogger(quiet)
    .build();
  const executor = new FlowChartExecutor(chart, explain(true));

  await executor.run();
  await flushAllDetached();
  const active = capture(executor.getSnapshot());
  expect(active.channels.outputHandoff.reasons).toContain('missing-child');

  runSideEffect = false;
  executor.detachAndForget(immediateDriver, child);
  await flushAllDetached();
  await executor.run();
  const next = capture(executor.getSnapshot());
  expect(next.runId).not.toBe(active.runId);
  expect(next.channels.outputHandoff.reasons).not.toContain('missing-child');
  expect(childRuns).toBe(2);
});

it('reports a missing output handoff observation without discarding the committed parent value', async () => {
  const child = flowChart('Child', () => ({ value: 2 }), 'child').build();
  const parent = flowChart('Parent', () => {}, 'parent')
    .addSubFlowChartNext('mount', child, 'Mount', { outputMapper: (out) => ({ result: out.value }) })
    .build();
  const observed = new FlowChartExecutor(parent, explain(true));
  await observed.run();
  const positive = observed.getSnapshot();
  expect(positive.sharedState.result).toBe(2);
  expect(positive.subflowResults?.mount?.outputHandoff).toBeDefined();

  const missing = vi.spyOn(ExecutionRuntime.prototype, 'lastHandoffCommit').mockReturnValue(undefined);
  try {
    const executor = new FlowChartExecutor(parent, explain(true));
    await executor.run();
    const snapshot = executor.getSnapshot();
    expect(missing).toHaveBeenCalled();
    expect(snapshot.sharedState.result).toBe(2);
    expect(snapshot.subflowResults?.mount?.outputHandoff).toBeUndefined();
    expect(capture(snapshot).channels.outputHandoff).toMatchObject(gap('partial', 'missing-evidence'));
  } finally {
    missing.mockRestore();
  }
});

it('preserves merge-back while withholding attribution when the mount lacks its own log identity', async () => {
  const child = flowChart('Child', () => ({ value: 2 }), 'child').build();
  const parent = flowChart('Parent', () => {}, 'parent')
    .addSubFlowChartNext('mount', child, 'Mount', { outputMapper: (out) => ({ result: out.value }) })
    .build();
  const executeSubflow = SubflowExecutor.prototype.executeSubflow;
  const withoutMountIdentity = vi
    .spyOn(SubflowExecutor.prototype, 'executeSubflow')
    .mockImplementation(function (this: SubflowExecutor, ...args) {
      args[5] = undefined;
      return executeSubflow.apply(this, args);
    });
  try {
    const executor = new FlowChartExecutor(parent, explain(true));
    await executor.run();
    const snapshot = executor.getSnapshot();
    expect(snapshot.sharedState.result).toBe(2);
    expect(snapshot.subflowResults?.mount?.outputHandoff).toBeUndefined();
    expect(capture(snapshot).channels.outputHandoff.reasons).toContain('missing-evidence');
  } finally {
    withoutMountIdentity.mockRestore();
  }
});
