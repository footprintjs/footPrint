/**
 * An `interrupt()` inside an item of `addParallelForEach`: the pause bubbles out like any sub-flow's, the checkpoint
 * names the generated segment, and the answer reaches the item, on the same executor and on a new one.
 *
 * It was refused until this release, because an item's chart is made while the run goes on and is not in the chart a
 * resume reads. The pause now saves what is needed to make it again (resume-batch.test.ts has the whole contract).
 *
 * Design: docs/design/execution-control.md (D1 + D3).
 */
import { describe, expect, it } from 'vitest';

import type { FlowchartCheckpoint } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';

interface State {
  items?: string[];
  results?: unknown[];
  [key: string]: unknown;
}

function buildChart() {
  return flowChart<State>(
    'Seed',
    (scope) => {
      scope.items = ['a'];
    },
    'seed',
  )
    .addParallelForEach('Review', 'review', {
      items: (scope) => scope.items ?? [],
      branch: () =>
        flowChart<{ ok?: boolean; [key: string]: unknown }>(
          'Ask',
          (scope) => {
            const answer = interrupt<{ ok: boolean }>(scope, { reason: 'inside a branch?' });
            scope.ok = answer.ok;
          },
          'ask',
        ).build(),
      maxBranches: 4,
      into: 'results',
    })
    .build();
}

describe('interrupt inside a parallelForEach branch', () => {
  it('pauses the whole run — the signal bubbles out of the branch like any subflow pause', async () => {
    const result = await new FlowChartExecutor(buildChart()).run();

    expect((result as { paused?: boolean }).paused).toBe(true);
    const checkpoint = (result as { checkpoint: FlowchartCheckpoint }).checkpoint;
    expect(checkpoint.pauseData).toEqual({ reason: 'inside a branch?' });
    expect(checkpoint.pausedBy).toBe('interrupt');
  });

  it('the checkpoint NAMES the generated segment in its subflowPath — nothing is hidden', async () => {
    const result = await new FlowChartExecutor(buildChart()).run();
    const checkpoint = (result as { checkpoint: FlowchartCheckpoint }).checkpoint;

    expect(checkpoint.subflowPath).toEqual(['review~0']);
    expect(checkpoint.pausedStageId).toBe('review~0/ask');
  });

  it('the answer reaches the item, on the same executor and on a fresh one', async () => {
    const executor = new FlowChartExecutor(buildChart());
    const result = await executor.run();
    const { checkpoint } = result as { checkpoint: FlowchartCheckpoint };
    const fresh = new FlowChartExecutor(buildChart());

    await executor.resume(checkpoint, { ok: true });
    await fresh.resume(JSON.parse(JSON.stringify(checkpoint)), { ok: true });

    for (const { sharedState } of [executor.getSnapshot(), fresh.getSnapshot()]) {
      expect((sharedState as State).results).toMatchObject([{ item: 'a', index: 0, ok: true }]);
    }
  });

  it('a chart that interrupts OUTSIDE the fan-out resumes normally, fan-out and all', async () => {
    const chart = flowChart<State>(
      'Seed',
      (scope) => {
        scope.items = ['a', 'b'];
        const go = interrupt<{ go: boolean }>(scope, { reason: 'start the fan-out?' });
        scope.approved = go.go;
      },
      'seed',
    )
      .addParallelForEach('Review', 'review', {
        items: (scope) => scope.items ?? [],
        branch: (item: string) =>
          flowChart<{ echoed?: string; [key: string]: unknown }>(
            'Echo',
            (scope) => {
              scope.echoed = item;
            },
            'echo',
          ).build(),
        maxBranches: 4,
        into: 'results',
      })
      .build();

    const executor = new FlowChartExecutor(chart);
    const paused = await executor.run();
    await executor.resume((paused as { checkpoint: FlowchartCheckpoint }).checkpoint, { go: true });

    const state = executor.getSnapshot().sharedState as State;
    expect(state.approved).toBe(true);
    expect((state.results as Array<{ echoed?: string }>).map((r) => r.echoed)).toEqual(['a', 'b']);
  });
});
