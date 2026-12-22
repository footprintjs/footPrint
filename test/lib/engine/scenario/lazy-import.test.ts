/**
 * A lazy mount's resolver may give a promise of the chart, so a child chart can be loaded with `import()`.
 *
 * The laws: a loaded chart runs exactly as one that was there; a chart that was there is not awaited; a load that
 * fails is a failed step, on the record; a run that has to end does not wait for a load.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FlowRecorder, SubflowResolver } from '../../../../src/index.js';
import { flowChart, FlowChartExecutor } from '../../../../src/index.js';

type Out = { got?: number };
const mapped = { outputMapper: (out: { x: number }) => ({ got: out.x }) };
const child = flowChart<{ x: number }>(
  'Child',
  (scope) => {
    scope.x = 1;
  },
  'c',
)
  .addFunction(
    'Double',
    (scope) => {
      scope.x *= 2;
    },
    'd',
  )
  .build();

/** One chart per door a lazy mount has; each ends with a stage after the mount. */
const doors: Record<string, (resolver: SubflowResolver) => ReturnType<typeof chartOf>> = {
  next: (resolver) => chartOf((b) => b.addLazySubFlowChartNext('kid', resolver, 'Kid', mapped)),
  child: (resolver) =>
    chartOf((b) =>
      b
        .addListOfFunction([{ id: 'sib', name: 'Sib', fn: () => {} }])
        .addLazySubFlowChart('kid', resolver, 'Kid', mapped),
    ),
  decider: (resolver) =>
    chartOf((b) =>
      b
        .addDeciderFunction('Pick', () => 'kid', 'pick')
        .addLazySubFlowChartBranch('kid', resolver, 'Kid', mapped)
        .addFunctionBranch('other', 'Other', () => {})
        .end(),
    ),
  selector: (resolver) =>
    chartOf((b) =>
      b
        .addSelectorFunction('Pick', () => ['kid', 'other'], 'pick')
        .addLazySubFlowChartBranch('kid', resolver, 'Kid', mapped)
        .addFunctionBranch('other', 'Other', () => {})
        .end(),
    ),
};

function chartOf(mount: (b: any) => any) {
  const start = flowChart<Out>('A', () => {}, 'a');
  return mount(start)
    .addFunction('Z', () => {}, 'z')
    .build() as ReturnType<typeof start.build>;
}

/** Runs a chart and gives what it left: state, commits, events, and what `run()` rejected with. */
async function runOf(chart: ReturnType<typeof chartOf>, options?: Parameters<FlowChartExecutor['run']>[0]) {
  const events: string[] = [];
  const at = (event: { traversalContext?: { runtimeStageId?: string } }) => event.traversalContext?.runtimeStageId;
  const seen: FlowRecorder = {
    id: 'seen',
    onSubflowEntry: (e) => events.push(`entry ${at(e)}`),
    onSubflowExit: (e) => events.push(`exit ${at(e)}`),
    onStageExecuted: (e) => events.push(`ran ${at(e)}`),
    onError: (e) => events.push(`error ${at(e)}: ${e.message}`),
  };
  const executor = new FlowChartExecutor(chart);
  executor.attachFlowRecorder(seen);
  let rejected: unknown;
  try {
    await executor.run(options);
  } catch (error: unknown) {
    rejected = error;
  }
  const snapshot = executor.getSnapshot();
  return {
    executor,
    events,
    rejected,
    state: snapshot.sharedState as Out,
    commits: snapshot.commitLog.map((bundle) => bundle.runtimeStageId),
  };
}

const later = <T>(value: T, ms = 1) => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe('a lazy mount whose chart is loaded', () => {
  it('runs a chart that import() brings from its own file, and hands it the mapped input', async () => {
    const chart = flowChart<{ text?: string }>('A', () => {}, 'a')
      .addLazySubFlowChartNext('hi', () => import('./lazy-children/greeting.js').then((m) => m.greetingChart), 'Hi', {
        inputMapper: () => ({ name: 'Ada' }),
        outputMapper: (out: { text: string }) => ({ text: out.text }),
      })
      .build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(executor.getSnapshot().sharedState).toEqual({ text: 'Hello Ada' });
  });

  it.each(Object.keys(doors))(
    'leaves the same state, commits and events as a chart that was there (%s)',
    async (door) => {
      const there = await runOf(doors[door](() => child));
      const loaded = await runOf(doors[door](() => later(child)));
      const thenable = await runOf(
        doors[door](() => ({ then: (done: any) => done(child) } as PromiseLike<typeof child>)),
      );
      expect(there.state).toEqual({ got: 2 });
      expect(there.rejected).toBeUndefined();
      for (const other of [loaded, thenable]) {
        expect(other.state).toEqual(there.state);
        // A sibling may settle earlier or later than the loaded branch: the same steps, whatever their order.
        expect(other.commits.map(stageOf).sort()).toEqual(there.commits.map(stageOf).sort());
        expect(other.events.map(stageOf).sort()).toEqual(there.events.map(stageOf).sort());
      }
    },
  );

  it('is asked for once in a run, however often a loop comes back, and again by the next run', async () => {
    const resolver = vi.fn(() => later(child));
    const chart = flowChart<{ n: number }>(
      'Start',
      (scope) => {
        scope.n = 0;
      },
      'start',
    )
      .addLazySubFlowChartNext('kid', resolver, 'Kid')
      .addDeciderFunction(
        'Again?',
        (scope) => {
          scope.n += 1;
          return scope.n < 3 ? 'more' : 'done';
        },
        'again',
      )
      .addFunctionBranch('more', 'More', () => {}, undefined, { loopTo: 'kid' })
      .addFunctionBranch('done', 'Done', () => {})
      .end()
      .build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(executor.getSnapshot().sharedState).toEqual({ n: 3 });
    expect(resolver).toHaveBeenCalledTimes(1);
    await new FlowChartExecutor(chart).run();
    expect(resolver).toHaveBeenCalledTimes(2);
  });

  it('runs one chart for two paths that reach the mount while it loads: the one that came first', async () => {
    let asked = 0;
    const versions = () => {
      asked += 1;
      const version = asked;
      const chart = flowChart<{ v: number }>(
        'Child',
        (scope) => {
          scope.v = version;
        },
        'c',
      ).build();
      return later(chart, version * 5);
    };
    const toKid = () => ({ id: 'go', name: 'go', next: { id: 'kid', name: 'Kid' } } as any);
    const chart = flowChart<{ got: number[] }>('A', () => {}, 'a')
      .addListOfFunction([
        { id: 'l', name: 'L', fn: toKid },
        { id: 'r', name: 'R', fn: toKid },
      ])
      .addDeciderFunction('D', () => 'end', 'd')
      .addLazySubFlowChartBranch('kid', versions, 'Kid', { outputMapper: (out: { v: number }) => ({ got: [out.v] }) })
      .addFunctionBranch('end', 'End', () => {})
      .end()
      .build();
    const { state, rejected } = await runOf(chart as any);
    expect(rejected).toBeUndefined();
    expect(asked).toBe(2);
    expect(state.got).toEqual([1, 1]);
  });

  it('loads the branches of a fork at the same time', async () => {
    const order: string[] = [];
    const load = (id: string) => () => {
      order.push(`ask ${id}`);
      return later(child, 5).then((chart) => {
        order.push(`have ${id}`);
        return chart;
      });
    };
    const chart = flowChart('A', () => {}, 'a')
      .addLazySubFlowChart('one', load('one'))
      .addLazySubFlowChart('two', load('two'))
      .build();
    await new FlowChartExecutor(chart).run();
    expect(order).toEqual(['ask one', 'ask two', 'have one', 'have two']);
  });
});

/** `ran z#5` → `ran z`: which stage, without the order in which parallel branches took their numbers. */
function stageOf(row: string): string {
  return row.replace(/#\d+/, '');
}

describe('a chart that is there', () => {
  it('is not awaited: parallel siblings commit in the order they do beside an eager mount', async () => {
    const chart = (lazy: boolean) => {
      const fork = flowChart('A', () => {}, 'a').addListOfFunction([{ id: 'before', name: 'Before', fn: () => {} }]);
      const mounted = lazy ? fork.addLazySubFlowChart('kid', () => child) : fork.addSubFlowChart('kid', child);
      return mounted.addListOfFunction([{ id: 'after', name: 'After', fn: () => {} }]).build();
    };
    const lazy = await runOf(chart(true) as any);
    const eager = await runOf(chart(false) as any);
    expect(lazy.commits).toEqual(eager.commits);
    expect(lazy.events).toEqual(eager.events);
  });
});

describe('a load that fails', () => {
  afterEach(() => vi.restoreAllMocks());

  const missing = new Error('Cannot find module ./gone.js');
  const failures: Record<string, SubflowResolver> = {
    'a rejected promise': () => Promise.reject(missing),
    'a resolver that throws': () => {
      throw missing;
    },
  };

  for (const [how, resolver] of Object.entries(failures)) {
    it(`fails the mount as a failed step: ${how}`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { executor, rejected, events, commits } = await runOf(doors.next(resolver));
      expect(rejected).toBe(missing);
      expect(events).toEqual(['ran a#0', `error kid#1: ${missing}`]);
      expect(commits).toEqual(['a#0', 'kid#1']);
      expect(executor.getFailureContext()).toMatchObject({ stage: { runtimeStageId: 'kid#1' } });
      expect(executor.getSnapshot().executionTree.next).toMatchObject({
        errors: { stageExecutionError: String(missing) },
      });
    });

    it(`is on the record when a best-effort fork goes on without it: ${how}`, async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { rejected, events } = await runOf(doors.child(resolver));
      expect(rejected).toBeUndefined();
      expect(events.filter((row) => row.startsWith('error'))).toEqual([`error kid#2: ${missing}`]);
      expect(events.some((row) => row.startsWith('ran z'))).toBe(true);
    });
  }

  it('is not remembered as loaded: a loop that comes back asks again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let asked = 0;
    const kids = () => {
      asked += 1;
      return asked === 1 ? Promise.reject(missing) : Promise.resolve(child);
    };
    const chart = flowChart<{ n: number }>(
      'Start',
      (scope) => {
        scope.n = (scope.n ?? 0) + 1;
      },
      'start',
    )
      .addLazySubFlowChart('kid', kids, 'Kid')
      .addDeciderFunction('Again?', (scope) => (scope.n < 3 ? 'more' : 'done'), 'again')
      .addFunctionBranch('more', 'More', () => {}, undefined, { loopTo: 'start' })
      .addFunctionBranch('done', 'Done', () => {})
      .end()
      .build();
    const { rejected, events } = await runOf(chart as any);
    expect(rejected).toBeUndefined();
    expect(asked).toBe(2);
    expect(events.filter((row) => row.startsWith('error'))).toHaveLength(1);
    expect(events.filter((row) => row.startsWith('entry'))).toHaveLength(2);
  });

  it.each([
    ['nothing', () => undefined, 'nothing'],
    ['null', () => null, 'null'],
    ['the whole module', () => import('./lazy-children/greeting.js'), 'a whole module'],
    ['a default export', () => ({ default: child }), 'a whole module'],
    ['a builder', () => flowChart('X', () => {}, 'x'), 'a builder without .build()'],
    ['another object', () => ({ secret: 's3cret' }), 'an object'],
    ['a chart without a first step', () => ({ root: null, stageMap: new Map() }), 'an object'],
    ['a string', () => 's3cret', 'a string'],
  ])('says what the resolver gave when it is not a chart: %s', async (_name, resolver, named) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rejected } = await runOf(doors.next(resolver as unknown as SubflowResolver));
    expect(rejected).toBeInstanceOf(TypeError);
    expect((rejected as Error).message).toBe(
      `Lazy subflow 'kid': the resolver gave ${named}, not a chart. Give the built chart, or a promise of it: ` +
        "() => import('./child.js').then((m) => m.chart)",
    );
  });
});

describe('a run that has to end while a chart loads', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not wait for the load when it is cancelled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = new AbortController();
    const why = new Error('the user left');
    const { rejected, events } = await runOf(
      doors.next(() => {
        setTimeout(() => stop.abort(why), 1);
        return new Promise(() => {});
      }),
      { signal: stop.signal },
    );
    expect(rejected).toBe(why);
    expect(events).toEqual(['ran a#0', 'error kid#1: Error: the user left']);
  });

  it('does not ask for the chart when it was cancelled before it reached the mount', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stop = new AbortController();
    const why = new Error('the user left');
    const resolver = vi.fn(() => child);
    const chart = flowChart('A', () => stop.abort(why), 'a')
      .addLazySubFlowChartNext('kid', resolver)
      .build();
    const { rejected, events } = await runOf(chart as any, { signal: stop.signal });
    expect(rejected).toBe(why);
    expect(resolver).not.toHaveBeenCalled();
    expect(events).toEqual(['ran a#0', 'error kid#1: Error: the user left']);
  });

  it('counts a load cut by the deadline as a timeout', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rejected, executor } = await runOf(
      doors.next(() => new Promise(() => {})),
      { timeoutMs: 5 },
    );
    expect(rejected).toBeInstanceOf(Error);
    expect(executor.getFailureContext()).toMatchObject({ category: 'timeout', stage: { runtimeStageId: 'kid#1' } });
  });

  it('does not wait for the load when a sibling fails under failFast, and drops a load that fails later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const boom = new Error('boom');
      const chart = flowChart('A', () => {}, 'a', { failFast: true } as any)
        .addListOfFunction(
          [
            {
              id: 'bad',
              name: 'Bad',
              fn: async () => {
                await later(0);
                throw boom;
              },
            },
          ],
          { failFast: true },
        )
        .addLazySubFlowChart('kid', () => later(0, 15).then(() => Promise.reject(new Error('too late'))))
        .build();
      const { rejected, events } = await runOf(chart as any);
      expect(rejected).toBe(boom);
      expect(events.some((row) => row.startsWith('entry'))).toBe(false);
      await later(0, 25);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});
