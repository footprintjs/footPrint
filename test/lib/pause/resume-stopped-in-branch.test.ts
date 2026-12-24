/**
 * A RESUME THAT IS CANCELLED OR OUT OF TIME rejects, also inside a branch of a fork or selector.
 *
 * A stop is not a failed branch. Kept as one, a cancelled resume would end as a success, or use up an answer that its
 * step never got and ask the next question.
 *
 * Test type: boundary, both resume modes, compared with `run()`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FlowChart } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = any;

const stage = (id: string, fn: (s: S) => unknown) => ({ id, name: id, fn });
const beside = stage('beside', () => 'fine');
const seed = () => flowChart('Seed', () => undefined, 'seed') as any;
const never = () => new Promise<void>(() => undefined);

/** How a run or a resume ended, and what a recorder was told about it. */
async function endOf(executor: FlowChartExecutor, start: () => Promise<unknown>) {
  const told: string[] = [];
  executor.attachFlowRecorder({
    id: 'end',
    onRunEnd: () => told.push('onRunEnd'),
    onRunFailed: () => told.push('onRunFailed'),
  } as never);
  const ended = await start().then(
    () => (executor.isPaused() ? 'paused' : 'resolved'),
    (error: Error) => `rejected: ${error.message}`,
  );
  return { ended, told };
}

async function pausedAt(chart: FlowChart) {
  const executor = new FlowChartExecutor(chart);
  await executor.run();
  return { executor, checkpoint: JSON.parse(JSON.stringify(executor.getCheckpoint())) };
}

beforeEach(() => {
  for (const level of ['info', 'log', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe.each<ResumeMode>(['same', 'cross'])('a resume that is stopped inside a branch — %s-executor', (mode) => {
  const reopen = (chart: FlowChart, executor: FlowChartExecutor) =>
    mode === 'cross' ? new FlowChartExecutor(chart) : executor;

  /** A fail-fast fork or selector, whose branch is a chart that ends in a fork with a step that hangs. */
  const nested = (kind: 'fork' | 'selector', asks: boolean, hangs: () => Promise<void>): FlowChart => {
    const slow = stage('slow', async (s) => {
      if (asks) interrupt(s, { reason: 'q' });
      await hangs();
    });
    const review = seed().addListOfFunction([slow, beside]).build();
    if (kind === 'fork') {
      return seed().addSubFlowChart('review', review, 'Review').addListOfFunction([beside], { failFast: true }).build();
    }
    return seed()
      .addSelectorFunction('Pick', () => ['review', 'beside'], 'pick', undefined, { failFast: true })
      .addSubFlowChartBranch('review', review, 'Review')
      .addFunctionBranch('beside', 'Beside', beside.fn)
      .end()
      .build();
  };

  it.each(['fork', 'selector'] as const)('while its step works, in a %s: it rejects as `run()` does', async (kind) => {
    const cancelled = new Error('cancelled');
    for (const how of ['signal', 'timeoutMs']) {
      const leg = () => {
        const controller = new AbortController();
        const hangs = () => {
          if (how === 'signal') controller.abort(cancelled);
          return never();
        };
        return { hangs, options: how === 'signal' ? { signal: controller.signal } : { timeoutMs: 20 } };
      };
      const plain = leg();
      const straight = new FlowChartExecutor(nested(kind, false, plain.hangs));
      const expected = await endOf(straight, () => straight.run(plain.options));

      const resumed = leg();
      const chart = nested(kind, true, resumed.hangs);
      const { executor: first, checkpoint } = await pausedAt(chart);
      const executor = reopen(chart, first);
      const actual = await endOf(executor, () => executor.resume(checkpoint, 'yes', resumed.options));

      expect(actual).toEqual(expected);
      expect(actual.ended).toMatch(/^rejected: /);
      expect(actual.told).toEqual(['onRunFailed']);
    }
  });

  describe('before its step starts', () => {
    const answers: unknown[] = [];
    const asks = (id: string) =>
      stage(id, (s) => {
        answers.push(`${id}: ${interrupt<string>(s, { reason: id })}`);
      });
    const gone = { signal: AbortSignal.abort(new Error('client is gone')) };

    it.each<[string, () => FlowChart, string[]]>([
      [
        'a sibling waits',
        () =>
          seed()
            .addListOfFunction([asks('left'), asks('right')])
            .build(),
        ['left', 'right'],
      ],
      [
        'nothing follows',
        () =>
          seed()
            .addListOfFunction([asks('left'), beside])
            .build(),
        ['left'],
      ],
      [
        'a step follows',
        () =>
          seed()
            .addListOfFunction([asks('left'), beside])
            .addFunction('Join', () => undefined, 'join')
            .build(),
        ['left'],
      ],
    ])('%s: it rejects as `run()` does, and the same checkpoint still takes the answer', async (_name, build, ids) => {
      answers.length = 0;
      const chart = build();
      const dead = new FlowChartExecutor(chart);
      const expected = await endOf(dead, () => dead.run(gone));
      const { executor: first, checkpoint } = await pausedAt(chart);
      let executor = reopen(chart, first);

      expect(await endOf(executor, () => executor.resume(checkpoint, 'lost', gone))).toEqual(expected);
      expect(expected.ended).toBe('rejected: client is gone');
      expect(answers).toEqual([]);

      let next = checkpoint;
      for (const id of ids) {
        expect(next.pauseData).toEqual({ reason: id });
        executor = reopen(chart, executor);
        await executor.resume(next, 'yes');
        next = executor.getCheckpoint();
      }
      expect(answers).toEqual(ids.map((id) => `${id}: yes`));
      expect(executor.isPaused()).toBe(false);
    });
  });

  it('a sibling’s question is not lost: it is still in the caller’s checkpoint', async () => {
    const controller = new AbortController();
    let cancels = true;
    const left = stage('left', async (s) => {
      interrupt(s, { reason: 'l' });
      if (!cancels) return;
      controller.abort(new Error('cancelled'));
      await never();
    });
    const chart = seed()
      .addListOfFunction([left, stage('right', (s) => interrupt(s, { reason: 'r' }))])
      .build();
    const { executor: first, checkpoint } = await pausedAt(chart);
    let executor = reopen(chart, first);
    const { ended } = await endOf(executor, () => executor.resume(checkpoint, 'yes', { signal: controller.signal }));
    expect(ended).toBe('rejected: cancelled');

    cancels = false;
    executor = reopen(chart, executor);
    await executor.resume(checkpoint, 'yes');
    expect(executor.getCheckpoint()?.pauseData).toEqual({ reason: 'r' });
  });
});
