/**
 * Scenario — `addParallelForEach` with `concurrency`: at most that many branches run at once. They start in items
 * order, every one of them runs, and `into` keeps items order.
 *
 * The property compares each run with a plain model: `limit` clerks who take the next item when they are free.
 */
import fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';

import { type RunOptions, flowChart, FlowChartExecutor, interrupt } from '../../../../src';
import { inTurn } from '../../../../src/lib/engine/handlers/inTurn';

type Loose = Record<string, any>;
type Work = (scope: Loose, item: any, index: number) => unknown;
type Options = { concurrency?: number; failFast?: boolean; maxBranches?: number };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Let every promise that can settle do so. */
const settled = () => sleep(0);

const branchChart = (work: Work, item: unknown, index: number) =>
  flowChart('Work', ((scope: Loose) => work(scope, item, index)) as never, 'work').build();

function chartOf(items: readonly unknown[], work: Work, options: Options = {}) {
  return flowChart<Loose>(
    'Seed',
    (scope) => {
      scope.items = items;
    },
    'seed',
  )
    .addParallelForEach('Each', 'each', {
      items: (scope) => scope.items,
      branch: (item, index) => branchChart(work, item, index),
      maxBranches: 50,
      into: 'out',
      ...options,
    })
    .addFunction(
      'After',
      (scope) => {
        scope.after = true;
      },
      'after',
    )
    .build();
}

async function run(chart: ReturnType<typeof chartOf>, options: RunOptions = {}) {
  const executor = new FlowChartExecutor(chart);
  const events: string[] = [];
  executor.attachCombinedRecorder({
    id: 'events',
    onStageStart: (event) => events.push(`start ${event.runtimeStageId}`),
    onCommit: (event) => events.push(`commit ${event.runtimeStageId}`),
    onSubflowEntry: (event) => events.push(`enter ${event.subflowId}`),
    onError: (event) => events.push(`error ${(event as { stageName: string }).stageName}`),
  });
  let rejected: unknown;
  await executor.run(options).catch((error: unknown) => (rejected = error));
  const { sharedState, commitLog } = executor.getSnapshot();
  return { executor, events, rejected, state: sharedState as Loose, commitLog };
}

/** Work that ends when the test says so, and tells which items have started. */
function gates() {
  const started: number[] = [];
  const open = new Map<number, (failed?: Error) => void>();
  const work: Work = (scope, item, index) => {
    started.push(index);
    return new Promise<void>((resolve, reject) => {
      open.set(index, (failed) => {
        scope.done = item;
        if (failed) reject(failed);
        else resolve();
      });
    });
  };
  return { started, work, end: (index: number, failed?: Error) => open.get(index)!(failed) };
}

describe('concurrency', () => {
  it('starts the next branch when one has ended, and keeps items order in the results', async () => {
    const { started, work, end } = gates();
    const ended = run(chartOf(['a', 'b', 'c', 'd'], work, { concurrency: 2 }));
    await settled();
    expect(started).toEqual([0, 1]);
    end(1);
    await settled();
    expect(started).toEqual([0, 1, 2]);
    end(2);
    await settled();
    end(3);
    end(0);
    const { state } = await ended;
    expect(state.out.map((branch: Loose) => branch.done)).toEqual(['a', 'b', 'c', 'd']);
    expect(state.after).toBe(true);
  });

  it('runs like clerks who each take the next item, whatever the durations', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 4 }), { maxLength: 12 }),
        fc.option(fc.integer({ min: 1, max: 14 }), { nil: undefined }),
        async (turns, concurrency) => {
          let running = 0;
          let most = 0;
          const order: number[] = [];
          const work: Work = async (scope, count, index) => {
            order.push(index);
            most = Math.max(most, (running += 1));
            for (let i = 0; i < count; i++) await null;
            running -= 1;
            scope.at = index;
          };
          const { state } = await run(chartOf(turns, work, { concurrency }));
          expect(order).toEqual(turns.map((_, i) => i));
          expect(state.out.map((branch: Loose) => branch.at)).toEqual(order);
          expect(most).toBeLessThanOrEqual(concurrency ?? turns.length);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('a limit the items do not reach changes nothing: same events, same record', async () => {
    const work: Work = async (scope, item) => {
      scope.a = item;
      await null;
      scope.b = item;
    };
    const plain = await run(chartOf([1, 2, 3], work));
    for (const concurrency of [3, 9]) {
      const limited = await run(chartOf([1, 2, 3], work, { concurrency }));
      expect(limited.events).toEqual(plain.events);
      expect(limited.commitLog).toEqual(plain.commitLog);
    }
  });

  it('a branch that waits for its turn has not begun: no events, no commit', async () => {
    const { work, end } = gates();
    const executor = new FlowChartExecutor(chartOf(['a', 'b'], work, { concurrency: 1 }));
    const entered: string[] = [];
    executor.attachFlowRecorder({ id: 'r', onSubflowEntry: (event) => entered.push(event.subflowId!) });
    const ended = executor.run();
    await settled();
    expect(entered).toEqual(['each~0']);
    end(0);
    await settled();
    expect(entered).toEqual(['each~0', 'each~1']);
    end(1);
    await ended;
  });

  it('a branch that fails hands its place on, and keeps its slot', async () => {
    const work: Work = (scope, item) => {
      if (item === 'bad') throw new Error('bad');
      scope.done = item;
    };
    const { state, rejected } = await run(chartOf(['bad', 'b', 'bad', 'd'], work, { concurrency: 1 }));
    expect(rejected).toBeUndefined();
    expect(state.out.map((branch?: Loose) => branch?.done)).toEqual([undefined, 'b', undefined, 'd']);
  });

  it('failFast: the first failure is what the run rejects with, and no later branch starts', async () => {
    const boom = new Error('boom');
    const { started, work, end } = gates();
    const ended = run(chartOf(['a', 'b', 'c', 'd'], work, { concurrency: 2, failFast: true }));
    await settled();
    end(0, boom);
    const { rejected, events, commitLog } = await ended;
    expect(rejected).toBe(boom);
    expect(started).toEqual([0, 1]);
    expect(events.filter((event) => /each~[23]/.test(event))).toEqual([]);
    expect(commitLog.filter((bundle) => /each~[23]/.test(bundle.runtimeStageId))).toEqual([]);
  });

  it('a cancelled run starts no later branch, without failFast too', async () => {
    const { started, work } = gates();
    const controller = new AbortController();
    const ended = run(chartOf(['a', 'b', 'c'], work, { concurrency: 1 }), { signal: controller.signal });
    await settled();
    controller.abort(new Error('user left'));
    const { rejected, events } = await ended;
    expect((rejected as Error).message).toBe('user left');
    expect(started).toEqual([0]);
    expect(events.filter((event) => /each~[12]/.test(event))).toEqual([]);
  });

  const leaves = () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('user left')), 20);
    return { signal: controller.signal };
  };
  it.each([
    ['cancelled', leaves, 'user left'],
    ['out of time', () => ({ timeoutMs: 20 }), 'Execution timed out after 20ms'],
  ])(
    'a run that is %s rejects when a branch never got its turn, as the last step too',
    async (_how, options, message) => {
      const chart = flowChart<Loose>('Seed', () => {}, 'seed')
        .addParallelForEach('Each', 'each', {
          items: () => [1, 2, 3, 4],
          branch: (item, index) => branchChart(() => sleep(15), item, index),
          maxBranches: 4,
          concurrency: 1,
          into: 'out',
        })
        .build();
      const { rejected, state } = await run(chart, options());
      expect((rejected as Error | undefined)?.message).toBe(message);
      expect(state).not.toHaveProperty('out');
    },
  );

  it('refuses a limit of 0 on a node that a step returns at run time, where nothing would ever start', async () => {
    const each = chartOf([1, 2], () => {}, { concurrency: 1 }).root.next!;
    const late = { ...each, id: 'late', parallelForEach: { ...each.parallelForEach!, concurrency: 0 } };
    const chart = flowChart('Seed', () => ({ id: 'r', name: 'R', next: late } as never), 'seed').build();
    expect(((await run(chart as never)).rejected as Error).message).toMatch(/'late': concurrency is how many.*got 0/);
  });

  it('a branch that asks a question does not hold the others back', async () => {
    const done: number[] = [];
    const work: Work = (scope, item, index) => {
      if (item === 'ask') interrupt(scope as never, { ask: 'ok?' });
      done.push(index);
    };
    const { executor } = await run(chartOf(['ask', 'b', 'c'], work, { concurrency: 1 }));
    expect(executor.isPaused()).toBe(true);
    expect(done).toEqual([1, 2]);
  });

  it('limits each fan-out on its own, also one inside a branch and one that a loop enters again', async () => {
    let running = 0;
    let most = 0;
    const inner: Work = async () => {
      most = Math.max(most, (running += 1));
      await sleep(1);
      running -= 1;
    };
    const chart = flowChart<Loose>(
      'Seed',
      (scope) => {
        scope.turn = 0;
      },
      'seed',
    )
      .addParallelForEach('Outer', 'outer', {
        items: () => [1, 2, 3, 4],
        branch: () => chartOf([1, 2, 3], inner, { concurrency: 2 }),
        maxBranches: 4,
        into: 'out',
        concurrency: 2,
      })
      .addDeciderFunction('Again', (scope) => ((scope.turn += 1) < 2 ? 'more' : 'stop'), 'again')
      .addFunctionBranch('more', 'More', () => undefined, undefined, { loopTo: 'outer' })
      .addFunctionBranch('stop', 'Stop', () => undefined)
      .end()
      .build();
    const { state, rejected } = await run(chart as never);
    expect(rejected).toBeUndefined();
    expect(state.turn).toBe(2);
    expect(state.out).toHaveLength(4);
    expect(most).toBe(4);
  });

  it('says so in the log of the stage', async () => {
    const { executor } = await run(chartOf([1], () => undefined, { concurrency: 2 }));
    expect(JSON.stringify(executor.getSnapshot().executionTree)).toContain('"concurrency":2');
  });
});

describe('inTurn', () => {
  it('hands a place on when work throws at once, and gives free places back', async () => {
    const start = inTurn(1);
    const ran: number[] = [];
    const results = await Promise.allSettled(
      [0, 1, 2].map((i) =>
        start(() => {
          ran.push(i);
          if (i === 0) throw new Error('at once');
          return Promise.resolve(i);
        }),
      ),
    );
    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    expect(ran).toEqual([0, 1, 2]);
    const late = vi.fn(async () => 'late');
    const pending = start(late);
    expect(late).toHaveBeenCalledTimes(1); // the place is free, so there is no wait
    await expect(pending).resolves.toBe('late');
  });
});
