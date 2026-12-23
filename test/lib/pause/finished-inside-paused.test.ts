/**
 * JS-07 — a sub-flow that finished INSIDE a mount that then paused is in the snapshot.
 *
 * Its own log was closed and the stored record held it, but `getSnapshot().subflowResults` did not: a mount handed the
 * results of the mounts inside it up when it ended or failed, and not when it paused. After a resume on the same
 * executor they were gone for good. Found by the Rust port's comparison of the snapshot with the record.
 *
 * Each case is held against the record: what a finished mount's own log folds to is what the snapshot must give.
 */
import { stateAt } from 'foottrace';
import { memorySink } from 'foottrace/write';
import { describe, expect, it } from 'vitest';

import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';

const turns = async (n: number) => {
  for (let i = 0; i < n; i++) await new Promise((resolve) => setImmediate(resolve));
};
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const idle = () => undefined;

/** Child path to final state, as the snapshot gives it. */
const inSnapshot = (executor: FlowChartExecutor<any, any>) =>
  Object.fromEntries(
    Object.entries(executor.getSnapshot().subflowResults ?? {})
      .filter(([key]) => !key.includes('#'))
      .map(([key, result]) => [key, plain((result as any).treeContext.globalContext)]),
  );

/** Child path to state, folded from the stored record. */
function inRecord(sink: ReturnType<typeof memorySink>) {
  const logs = new Map<string, any[]>();
  for (const entry of sink.entries as any[]) {
    const mount = entry.address.drillPath.at(-1);
    if (!mount || entry.kind !== 'commit') continue;
    const path = mount.slice(0, mount.lastIndexOf('#'));
    logs.set(path, [...(logs.get(path) ?? []), entry.bundle]);
  }
  const folded = [...logs].map(([path, commitLog]) => [
    path,
    plain(stateAt({ initialState: {}, commitLog } as never, commitLog.length - 1).state),
  ]);
  return Object.fromEntries(folded);
}

const score = (value: number) =>
  flowChart<any>(
    'Score',
    (s: any) => {
      s.value = value;
    },
    'score',
  ).build();

/** A chart that mounts `inner`, which finishes, and then runs `last`. */
const withInner = (value: number, last: (s: any) => unknown) =>
  flowChart<any>('Begin', idle, 'begin')
    .addSubFlowChartNext('inner', score(value), 'Inner', { outputMapper: (out: any) => ({ result: out.value }) })
    .addFunction('Last', last as never, 'last')
    .build();

const ask = (s: any) => {
  interrupt(s, 'ask');
};
const load = (xs: number[]) =>
  flowChart<any>(
    'Load',
    (s: any) => {
      s.xs = xs;
    },
    'load',
  );
const each = { items: (s: any) => s.xs, maxBranches: 5, into: 'out' };

describe.each(['full', 'delta'] as const)('a sub-flow that finished inside a paused one (%s)', (commitValues) => {
  async function run(chart: any, options: object = {}) {
    const sink = memorySink();
    const executor = new FlowChartExecutor<any, any>(chart, { commitValues, sink, ...options });
    let failed: string | undefined;
    await executor.run({}).catch((error) => (failed = error.message));
    return { executor, sink, failed };
  }

  it('is there while the run waits, and the one that waits is not', async () => {
    const chart = flowChart<any>('Start', idle, 'start').addSubFlowChartNext('p', withInner(50, ask), 'P').build();
    const { executor, sink } = await run(chart);
    expect(executor.isPaused()).toBe(true);
    expect(inSnapshot(executor)).toEqual({ 'p/inner': { value: 50 } });
    expect(inRecord(sink)['p/inner']).toEqual({ value: 50 });
  });

  it('is there after a resume on the same executor, with the mount that waited', async () => {
    const chart = flowChart<any>('Start', idle, 'start').addSubFlowChartNext('p', withInner(50, ask), 'P').build();
    const { executor, sink } = await run(chart);
    await executor.resume(executor.getCheckpoint()!, 'yes');
    expect(executor.isPaused()).toBe(false);
    expect(inSnapshot(executor)).toEqual({ 'p/inner': { value: 50 }, p: { result: 50 } });
    expect(inSnapshot(executor)).toEqual(inRecord(sink));
  });

  it('is there from every level of a deeper pause', async () => {
    const middle = flowChart<any>('Mid', idle, 'mid')
      .addSubFlowChartNext('done', score(1), 'Done')
      .addSubFlowChartNext('deep', withInner(2, ask), 'Deep')
      .build();
    const chart = flowChart<any>('Start', idle, 'start').addSubFlowChartNext('p', middle, 'P').build();
    const { executor } = await run(chart);
    expect(inSnapshot(executor)).toEqual({ 'p/done': { value: 1 }, 'p/deep/inner': { value: 2 } });
    await executor.resume(executor.getCheckpoint()!, 'yes');
    expect(Object.keys(inSnapshot(executor)).sort()).toEqual(['p', 'p/deep', 'p/deep/inner', 'p/done']);
  });

  it('is there when the item that holds it paused and another item failed', async () => {
    const stop = async () => {
      await turns(20);
      throw Error('stop');
    };
    const chart = load([0, 1])
      .addParallelForEach('Each', 'each', {
        ...each,
        failFast: true,
        branch: (_: unknown, i: number) => withInner(50 + i, i ? stop : ask),
      })
      .build();
    const { executor, sink, failed } = await run(chart);
    expect(failed).toBe('stop');
    expect(inSnapshot(executor)).toMatchObject({ 'each~0/inner': { value: 50 }, 'each~1/inner': { value: 51 } });
    expect(inRecord(sink)['each~0/inner']).toEqual({ value: 50 });
  });

  it('gives each finished pass of a loop inside the paused one its own result', async () => {
    const looping = flowChart<any>(
      'Begin',
      (s: any) => {
        s.n = 0;
      },
      'begin',
    )
      .addSubFlowChartNext('inner', score(5), 'Inner')
      .addDeciderFunction(
        'Again',
        ((s: any) => {
          s.n += 1;
          return s.n < 3 ? 'more' : 'wait';
        }) as never,
        'again',
      )
      .addFunctionBranch('more', 'More', idle, undefined, { loopTo: 'inner' } as never)
      .addFunctionBranch('wait', 'Wait', ask as never)
      .setDefault('wait')
      .end()
      .build();
    const chart = flowChart<any>('Start', idle, 'start').addSubFlowChartNext('p', looping, 'P').build();
    const { executor } = await run(chart);
    expect(executor.isPaused()).toBe(true);
    const passes = Object.keys(executor.getSnapshot().subflowResults ?? {}).filter((key) => key.startsWith('p/inner#'));
    expect(passes).toHaveLength(3);
  });

  it('serves it under the policy, and the checkpoint does not carry it', async () => {
    const secret = flowChart<any>(
      'Score',
      (s: any) => {
        s.token = 'S3CR';
        s.value = 1;
      },
      'score',
    ).build();
    const inner = flowChart<any>('Begin', idle, 'begin')
      .addSubFlowChartNext('inner', secret, 'Inner')
      .addFunction('Last', ask as never, 'last')
      .build();
    const chart = flowChart<any>('Start', idle, 'start').addSubFlowChartNext('p', inner, 'P').build();
    const executor = new FlowChartExecutor<any, any>(chart, { commitValues });
    executor.setRedactionPolicy({ keys: ['token'] });
    await executor.run({});
    const served = JSON.stringify(executor.getSnapshot({ redact: true }));
    expect(served).toContain('p/inner');
    expect(served).not.toContain('S3CR');
    expect(JSON.stringify(executor.getSnapshot().subflowResults?.['p/inner']?.treeContext?.history)).not.toContain(
      'S3CR',
    );
    // The checkpoint counts its visit and holds nothing of what it did.
    expect(JSON.stringify(executor.getCheckpoint())).not.toMatch(/S3CR|treeContext|subflowResults/);
  });
});
