/**
 * Scenario — a `failFast` fan-out stops its other branches when one fails, and rejects only once they have ended.
 *
 * Before, the run rejected at the first failure while the other branches went on: they committed into a run that was
 * over, and wrote to its record after the `closed` entry.
 */
import { readStoredRecord } from 'foottrace';
import { memorySink } from 'foottrace/write';

import { createRunLifecycle, flowChart, FlowChartExecutor, FlowRecorder, interrupt, RunOptions } from '../../../../src';
import type { ScopeRecorder } from '../../../../src/lib/scope/types';

type Loose = Record<string, any>;
type Stage = (scope: any) => unknown;
type Chart = ReturnType<typeof flowChart>;

const boom = new Error('boom');
const never = () => new Promise<never>(() => undefined);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const STOPPED = "Stopped: parallel branch 'Bad' failed, and this fan-out is failFast";

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A branch that fails once the others have started. */
const failing: Stage = async (scope) => {
  scope.bad = 'partial';
  await sleep(5);
  throw boom;
};

const seed = () =>
  flowChart(
    'Seed',
    (scope: Loose) => {
      scope.x = 1;
    },
    'seed',
  );

/** Seed, then `Bad` beside the given branches, then Join. */
function fork(branches: Record<string, Stage>, failFast = true): Chart {
  const specs = Object.entries({ bad: failing, ...branches }).map(([id, fn]) => ({
    id,
    name: id === 'bad' ? 'Bad' : id,
    fn: fn as never,
  }));
  return seed()
    .addListOfFunction(specs, { failFast })
    .addFunction(
      'Join',
      (scope: Loose) => {
        scope.joined = true;
      },
      'join',
    )
    .build() as never;
}

/** The same fork with one branch that is a chart of its own. */
function forkWithMount(id: string, chart: Chart): Chart {
  return seed()
    .addListOfFunction([{ id: 'bad', name: 'Bad', fn: failing as never }], { failFast: true })
    .addSubFlowChart(id, chart as never, id)
    .build() as never;
}

interface Told {
  rejected: unknown;
  state: Loose;
  entries: ReturnType<typeof memorySink>['entries'];
  /** `<hook>:<stage>` in order. */
  events: string[];
  errors: Record<string, string>;
  executor: FlowChartExecutor;
}

/** Run to the end, then wait, and check the law of a settled run: nothing moves once `run()` has settled. */
async function settle(chart: Chart, options: RunOptions = {}, commitValues: 'full' | 'delta' = 'full'): Promise<Told> {
  const sink = memorySink();
  const executor = new FlowChartExecutor(chart as never, { sink, commitValues });
  const events: string[] = [];
  const errors: Record<string, string> = {};
  executor.attachFlowRecorder({
    id: 'flow',
    onError: (event) => {
      events.push(`error:${event.stageName}`);
      errors[event.stageName.split('/').at(-1)!] = event.structuredError.message;
    },
    onStageExecuted: (event) => events.push(`executed:${event.stageName}`),
  } as FlowRecorder);
  executor.attachScopeRecorder({
    id: 'scope',
    onStageStart: (event) => events.push(`start:${event.stageName}`),
    onCommit: (event) => events.push(`commit:${event.stageName}`),
  } as ScopeRecorder);

  let rejected: unknown;
  await executor.run(options).catch((error: unknown) => {
    rejected = error;
  });
  const now = () => structuredClone({ state: executor.getSnapshot().sharedState, entries: sink.entries, events });
  const atEnd = now();
  await sleep(30);
  expect(now()).toEqual(atEnd);

  const closed = sink.entries.filter((entry) => entry.kind === 'closed').at(-1) as { address: { logRunId: string } };
  const log = readStoredRecord(sink.entries).root(closed.address.logRunId);
  expect(sink.entries.at(-1)).toBe(closed);
  expect(log).toMatchObject({ complete: true });
  expect((closed as unknown as { commits: number }).commits).toBe(log!.commitLog.length);
  return {
    rejected,
    state: executor.getSnapshot().sharedState as Loose,
    entries: sink.entries,
    events,
    errors,
    executor,
  };
}

const branch = (told: Told, id: string): Loose => told.state.runs?.[id] ?? {};

describe('a failFast fan-out whose branch fails', () => {
  it.each(['full', 'delta'] as const)(
    'stops a waiting sibling, and the record closes after it (%s log)',
    async (mode) => {
      const told = await settle(
        fork({
          slow: async (scope) => {
            scope.before = 1;
            await never();
            scope.after = 1;
          },
        }),
        {},
        mode,
      );

      expect(told.rejected).toBe(boom);
      // What it wrote before the stop is kept, like the writes of any failed stage.
      expect(branch(told, 'slow')).toEqual({ before: 1 });
      expect(branch(told, 'bad')).toEqual({ bad: 'partial' });
      expect(told.errors).toEqual({ Bad: 'boom', slow: STOPPED });
      expect(told.events).not.toContain('start:Join');
    },
  );

  it('refuses what a stopped stage writes later', async () => {
    let refused: unknown;
    const told = await settle(
      fork({
        slow: async (scope) => {
          await sleep(15);
          try {
            scope.late = 1;
          } catch (error) {
            refused = error;
          }
        },
      }),
    );

    expect(branch(told, 'slow')).toEqual({});
    expect(refused).toBeInstanceOf(Error);
  });

  it('starts no next stage in a sibling, whatever kind it is', async () => {
    const after = vi.fn();
    const inner = (end: (chart: any) => any): Chart => end(flowChart('Wait', () => sleep(10), 'wait')).build() as never;
    const kinds: Record<string, Chart> = {
      stage: inner((chart) => chart.addFunction('After', after, 'after')),
      fork: inner((chart) => chart.addListOfFunction([{ id: 'p', name: 'P', fn: after }])),
      mount: inner((chart) => chart.addSubFlowChartNext('late', flowChart('After', after, 'after').build(), 'late')),
      decider: inner((chart) =>
        chart.addDeciderFunction('Route', after, 'route').addFunctionBranch('a', 'A', after).setDefault('a').end(),
      ),
      forEach: inner((chart) =>
        chart.addParallelForEach('Each', 'each', {
          items: after,
          branch: () => kinds.stage,
          maxBranches: 2,
          into: 'o',
        }),
      ),
    };
    for (const chart of Object.values(kinds)) {
      expect((await settle(forkWithMount('slow', chart))).rejected).toBe(boom);
    }
    expect(after).not.toHaveBeenCalled();
  });

  it('starts nothing after the stop in a sibling that is between two stages', async () => {
    let stopped = false;
    let startedAfter = 0;
    let turns = 0;
    const step: Stage = (scope) => {
      if (stopped) startedAfter++;
      if (turns++ === 0) scope.$attempt().signal.addEventListener('abort', () => (stopped = true));
    };
    const busy = flowChart('Tick', step, 'tick').addFunction('Tock', step, 'tock').loopTo('tick').build();
    const chart = seed()
      .addListOfFunction(
        [
          {
            id: 'bad',
            name: 'Bad',
            fn: (async () => {
              for (let i = 0; i < 200; i++) await undefined;
              throw boom;
            }) as never,
          },
        ],
        { failFast: true },
      )
      .addSubFlowChart('busy', busy as never, 'busy')
      .build();

    expect((await settle(chart as never)).rejected).toBe(boom);
    expect(turns).toBeGreaterThan(4);
    expect(stopped).toBe(true);
    expect(startedAfter).toBe(0);
  });

  it('stops the branches of a fan-out inside a sibling, which are not failFast themselves', async () => {
    const after = vi.fn();
    const nested = flowChart('Open', () => undefined, 'open')
      .addListOfFunction([
        { id: 'p', name: 'P', fn: never as never },
        { id: 'q', name: 'Q', fn: never as never },
      ])
      .addFunction('After', after, 'after')
      .build();
    const told = await settle(forkWithMount('slow', nested as never));

    expect(told.rejected).toBe(boom);
    expect(told.errors).toMatchObject({ P: STOPPED, Q: STOPPED });
    expect(after).not.toHaveBeenCalled();
  });

  it('stops the branches of a failFast fan-out inside a sibling', async () => {
    const nested = flowChart('Open', () => undefined, 'open')
      .addListOfFunction(
        [
          { id: 'p', name: 'P', fn: never as never },
          { id: 'q', name: 'Q', fn: never as never },
        ],
        { failFast: true },
      )
      .build();
    const told = await settle(forkWithMount('slow', nested as never));

    expect(told.rejected).toBe(boom);
    expect(told.errors).toMatchObject({ P: STOPPED, Q: STOPPED });
  });

  it('ends a sibling subflow as failed, also when it holds a question', async () => {
    const ends: string[] = [];
    const asking = flowChart('Open', () => undefined, 'open')
      .addListOfFunction([
        { id: 'asks', name: 'Asks', fn: ((scope: Loose) => interrupt(scope, 'ok?')) as never },
        { id: 'waits', name: 'Waits', fn: never as never },
      ])
      .build();
    // Held in a variable: the chart keeps only a weak link to it.
    const lifecycle = createRunLifecycle(asking, {
      runnerId: 'asking',
      componentSetup: (component) => {
        component.onFinalize((end) => {
          ends.push(end.kind);
        });
        return {};
      },
    });
    lifecycle.slot('component');
    const told = await settle(forkWithMount('slow', asking as never));

    expect(told.rejected).toBe(boom);
    expect(told.executor.isPaused()).toBe(false);
    expect(ends).toEqual(['failed']);
  });

  it('records nothing for a branch that is stopped before its first stage', async () => {
    const controller = new AbortController();
    const chart = flowChart('Seed', () => controller.abort(new Error('user left')), 'seed')
      .addListOfFunction(
        ['a', 'b'].map((id) => ({ id, name: id, fn: (() => id) as never })),
        { failFast: true },
      )
      .build();
    const told = await settle(chart as never, { signal: controller.signal });

    expect((told.rejected as Error).message).toBe('user left');
    expect(told.executor.getSnapshot().commitLog.map((bundle) => bundle.runtimeStageId)).toEqual(['seed#0']);
  });

  it('maps no output of a stopped subflow, also when it ends with a fan-out', async () => {
    const outputMapper = vi.fn(() => ({ mapped: true }));
    const child = flowChart('Open', () => undefined, 'open')
      .addListOfFunction([
        { id: 'p', name: 'P', fn: never as never },
        { id: 'q', name: 'Q', fn: never as never },
      ])
      .build();
    const chart = seed()
      .addListOfFunction([{ id: 'bad', name: 'Bad', fn: failing as never }], { failFast: true })
      .addSubFlowChart('slow', child as never, 'slow', { outputMapper })
      .build();
    const told = await settle(chart as never);

    expect(told.rejected).toBe(boom);
    expect(outputMapper).not.toHaveBeenCalled();
    expect(told.state).not.toHaveProperty('mapped');
  });

  it('is not held by a selector of a returned node that never answers', async () => {
    const told = await settle(
      fork({
        slow: () => ({
          id: 'more',
          name: 'More',
          children: [{ id: 'p', name: 'P', fn: () => undefined }],
          nextNodeSelector: never,
        }),
      }),
    );
    expect(told.rejected).toBe(boom);
  });

  it('an inner failFast fan-out stops its own branches only', async () => {
    const inner = seed()
      .addListOfFunction(
        [
          { id: 'bad', name: 'Bad', fn: failing as never },
          { id: 'waits', name: 'Waits', fn: never as never },
        ],
        { failFast: true },
      )
      .build();
    const chart = seed()
      .addListOfFunction([
        {
          id: 'outer',
          name: 'Outer',
          fn: (async (scope: Loose) => {
            await sleep(20);
            scope.done = true;
          }) as never,
        },
      ])
      .addSubFlowChart('inner', inner as never, 'inner')
      .build();
    const told = await settle(chart as never);

    // The outer fan-out is best effort: the failed branch is a result, and its sibling runs to its end.
    expect(told.rejected).toBeUndefined();
    expect(told.errors.Waits).toBe(STOPPED.replace('Bad', 'inner/Bad'));
    expect(branch(told, 'outer')).toEqual({ done: true });
  });

  it('aborts the signal a stage hands to its own calls, and does not retry the stage', async () => {
    let aborted: unknown;
    let tries = 0;
    const chart = seed()
      .addListOfFunction(
        [
          { id: 'bad', name: 'Bad', fn: failing as never },
          {
            id: 'calls',
            name: 'Calls',
            retry: { attempts: 5 },
            fn: ((scope: any) => {
              tries++;
              const { signal } = scope.$attempt();
              return new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => {
                  aborted = signal.reason;
                  reject(signal.reason);
                });
              });
            }) as never,
          } as never,
        ],
        { failFast: true },
      )
      .build();
    const told = await settle(chart as never);

    expect(told.rejected).toBe(boom);
    expect((aborted as Error).message).toBe(STOPPED);
    expect(tries).toBe(1);
  });

  it.each([
    [
      'a selector',
      () =>
        seed()
          .addSelectorFunction('Pick', (() => ['bad', 'slow']) as never, 'pick', undefined, { failFast: true })
          .addFunctionBranch('bad', 'Bad', failing as never)
          .addFunctionBranch('slow', 'Slow', never as never)
          .end()
          .build(),
    ],
    [
      'a parallelForEach',
      () =>
        seed()
          .addParallelForEach('Each', 'each', {
            items: () => ['bad', 'slow'],
            branch: (item: unknown) =>
              item === 'bad' ? flowChart('Bad', failing, 'b').build() : flowChart('Slow', never, 'b').build(),
            maxBranches: 2,
            into: 'out',
            failFast: true,
          } as never)
          .build(),
    ],
  ])('does the same for %s', async (_name, build) => {
    const told = await settle(build() as never);
    expect(told.rejected).toBe(boom);
    expect(told.errors.Bad).toBe('boom');
    expect(told.errors.Slow).toMatch(/^Stopped: parallel branch '.+' failed, and this fan-out is failFast$/);
  });

  it('rejects with the first failure, when a sibling fails while it is being stopped', async () => {
    const told = await settle(
      fork({
        also: async () => {
          await sleep(5);
          throw new Error('second');
        },
      }),
    );
    expect(told.rejected).toBe(boom);
    expect(told.executor.getFailureContext()?.stage?.runtimeStageId).toMatch(/^bad#/);
  });

  it('stops nobody for a branch that ended well, and none that has already ended', async () => {
    const told = await settle(
      fork({
        done: (scope) => {
          scope.done = true;
        },
      }),
    );
    expect(branch(told, 'done')).toEqual({ done: true });
    expect(told.errors).toEqual({ Bad: 'boom' });
  });

  it('puts one listener on the run signal, however many branches, and takes it off again', async () => {
    const held = new Set<unknown>();
    /** The most it held at once: counted as each one is put on, so it does not matter when a branch gets to run. */
    let most = 0;
    /** Follow the listeners on the signal the run's stages see. */
    const follow: Stage = (scope) => {
      const { signal } = scope.$attempt() as { signal: AbortSignal };
      const { addEventListener, removeEventListener } = signal;
      signal.addEventListener = function (this: AbortSignal, ...args: Parameters<typeof addEventListener>) {
        held.add(args[1]);
        most = Math.max(most, held.size);
        addEventListener.apply(this, args);
      } as never;
      signal.removeEventListener = function (this: AbortSignal, ...args: Parameters<typeof removeEventListener>) {
        held.delete(args[1]);
        removeEventListener.apply(this, args);
      } as never;
    };
    const waits: Stage = () => sleep(5);
    const warned = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    const chart = (first: Stage) =>
      flowChart('Follow', follow, 'follow')
        .addFunction('Open', () => undefined, 'open')
        .addListOfFunction(
          [first, ...Array.from({ length: 40 }, () => waits)].map((fn, i) => ({
            id: `s${i}`,
            name: `s${i}`,
            fn: fn as never,
          })),
          { failFast: true },
        )
        .build();
    // A fan-out that ends well lets go of the signal itself: a loop of them must leave nothing on it.
    for (const first of [waits, failing]) {
      most = 0;
      await settle(chart(first) as never, { signal: new AbortController().signal });
      expect(most).toBe(1);
      expect(held.size).toBe(0);
    }
    expect(warned).not.toHaveBeenCalled();
  });
});

describe('what stays as it was', () => {
  it('without failFast every branch runs to its end', async () => {
    const told = await settle(
      fork(
        {
          slow: async (scope) => {
            await sleep(15);
            scope.done = true;
          },
        },
        false,
      ),
    );
    expect(told.rejected).toBeUndefined();
    expect(branch(told, 'slow')).toEqual({ done: true });
    expect(told.state.joined).toBe(true);
  });

  it('a failFast fan-out in which nothing fails', async () => {
    const chart = seed()
      .addListOfFunction(
        ['a', 'b'].map((id) => ({
          id,
          name: id,
          fn: (async (scope: Loose) => {
            await sleep(id === 'a' ? 5 : 1);
            scope.done = id;
          }) as never,
        })),
        { failFast: true },
      )
      .build();
    const told = await settle(chart as never);
    expect(told.rejected).toBeUndefined();
    expect(told.state.runs).toEqual({ a: { done: 'a' }, b: { done: 'b' } });
  });

  it('a branch that pauses stops nobody: its sibling runs to its end first', async () => {
    const chart = seed()
      .addListOfFunction(
        [
          { id: 'asks', name: 'Asks', fn: ((scope: Loose) => interrupt(scope, 'ok?')) as never },
          {
            id: 'slow',
            name: 'slow',
            fn: (async (scope: Loose) => {
              await sleep(10);
              scope.done = true;
            }) as never,
          },
        ],
        { failFast: true },
      )
      .build();
    const executor = new FlowChartExecutor(chart as never);
    await executor.run();
    expect(executor.isPaused()).toBe(true);
    expect((executor.getSnapshot().sharedState as Loose).runs.slow).toEqual({ done: true });
  });

  it('a cancelled run keeps a question that a fan-out inside a branch has asked', async () => {
    const inner = flowChart('Open', () => undefined, 'open')
      .addListOfFunction([
        { id: 'asks', name: 'Asks', fn: ((scope: Loose) => interrupt(scope, 'ok?')) as never },
        { id: 'waits', name: 'Waits', fn: never as never },
      ])
      .build();
    const controller = new AbortController();
    const chart = seed()
      .addListOfFunction([{ id: 'other', name: 'Other', fn: () => undefined }], { failFast: true })
      .addSubFlowChart('inner', inner as never, 'inner')
      .build();
    const executor = new FlowChartExecutor(chart as never);
    setTimeout(() => controller.abort(new Error('user left')), 5);
    await executor.run({ signal: controller.signal });
    expect(executor.isPaused()).toBe(true);
  });

  it.each([
    ['an Error', new Error('user left'), 'user left'],
    ['text', 'user left', 'user left'],
  ])('a run cancelled with %s cancels every branch with that reason', async (_name, reason, message) => {
    const controller = new AbortController();
    const chart = seed()
      .addListOfFunction(
        ['a', 'b'].map((id) => ({ id, name: id, fn: never as never })),
        { failFast: true },
      )
      .build();
    setTimeout(() => controller.abort(reason), 5);
    const told = await settle(chart as never, { signal: controller.signal });
    expect((told.rejected as Error).message).toBe(message);
    expect(told.errors).toEqual({ a: message, b: message });
  });
});
