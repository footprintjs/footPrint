/**
 * `catchError`: a step that fails keeps its error in state and the run goes on.
 *
 * Every kind of step that may have the rule is here, and every failure that is never kept.
 */
import { commitValueAt, formatSlice, keysReadFromExecutionTree, sliceForKey } from 'foottrace';
import { describe, expect, it } from 'vitest';

import type { CaughtError, FlowChart, FlowErrorEvent, RunOptions } from '../../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt, NarrativeFlowRecorder } from '../../../../src/index.js';
import { PauseSignal } from '../../../../src/lib/pause/index.js';

interface State {
  err?: CaughtError;
  before?: string;
  after?: string;
  visits?: number;
  rows?: unknown[];
  out?: unknown;
}

const down = () => Object.assign(new TypeError('the bank is down'), { code: 'EDOWN' });
const boom = (): never => {
  throw down();
};
const quiet = () => {};
const silent = { info: quiet, log: quiet, debug: quiet, warn: quiet, error: quiet };

/** Runs the chart and gives the state it ended with, what `run()` rejected with, and what the observers were told. */
async function runOf(chart: FlowChart<any, any>, options?: RunOptions, executor = executorOf(chart)) {
  const errors: FlowErrorEvent[] = [];
  const stages: string[] = [];
  const ended: string[] = [];
  executor.enableNarrative();
  executor.attachFlowRecorder({
    id: 'told',
    onError: (event) => errors.push(event),
    onStageExecuted: (event) => stages.push(event.stageName),
    onRunEnd: () => ended.push('end'),
    onRunFailed: () => ended.push('failed'),
  });
  const rejected: unknown = await executor.run(options).then(
    () => undefined,
    (error: unknown) => error,
  );
  const snapshot = executor.getSnapshot();
  return { executor, state: snapshot.sharedState as State, log: snapshot.commitLog, rejected, errors, stages, ended };
}
const executorOf = (chart: FlowChart<any, any>) => new FlowChartExecutor({ ...chart, logger: silent } as FlowChart);

const start = () =>
  flowChart<State>(
    'Start',
    (scope) => {
      scope.before = 'start';
    },
    'start',
  );
const sayAfter = (scope: State) => {
  scope.after = scope.err ? `went on after ${scope.err.stageId}` : 'nothing failed';
};
const kept = (stageId: string, caughtBy = stageId) => ({
  message: 'the bank is down',
  name: 'TypeError',
  code: 'EDOWN',
  category: 'unknown',
  stageId,
  caughtBy,
});

describe('a step that fails with catchError', () => {
  const chart = () =>
    start()
      .addFunction(
        'Charge',
        (scope) => {
          scope.before = 'half done';
          boom();
        },
        'charge',
      )
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();

  it('leaves the error in state and runs the next step', async () => {
    const { state, rejected, ended } = await runOf(chart());
    expect(rejected).toBeUndefined();
    expect(state.err).toEqual(kept('charge'));
    expect(state.after).toBe('went on after charge');
    expect(ended).toEqual(['end']);
  });

  it('lands what the step wrote, with the error, in one commit of that step', async () => {
    const { log } = await runOf(chart());
    const own = log.filter((bundle) => bundle.runtimeStageId.startsWith('charge#'));
    expect(own).toHaveLength(1);
    expect(own[0]!.trace.map((row) => row.path)).toEqual(['before', 'err']);
  });

  it('tells onError once, with the key, and no onStageExecuted for the step', async () => {
    const { errors, stages } = await runOf(chart());
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ stageName: 'Charge', caughtInto: 'err' });
    expect(errors[0]!.structuredError.raw).toBeInstanceOf(TypeError);
    expect(stages).toEqual(['Start', 'After']);
  });

  it('says so in both stories', async () => {
    const flow = new NarrativeFlowRecorder();
    const executor = executorOf(chart());
    executor.attachFlowRecorder(flow);
    await runOf(chart(), undefined, executor);
    const story = executor.getNarrativeEntries().map((entry) => entry.text);
    for (const lines of [story, flow.getSentences()]) {
      const told = lines.filter((text) => text.includes('the bank is down'));
      expect(told).toHaveLength(1);
      expect(told[0]).toContain('The error is kept in err, and the run goes on.');
    }
  });

  it('is not the failure of the run', async () => {
    const { executor } = await runOf(chart());
    expect(executor.getFailureContext()).toBeUndefined();
  });

  it('is a value a decider can take a branch on', async () => {
    const taken: string[] = [];
    const branchy = (fn: () => void) =>
      start()
        .addFunction('Charge', fn, 'charge')
        .catchError({ into: 'err' })
        .addDeciderFunction('Charged?', (scope) => (scope.err ? 'refuse' : 'ship'), 'charged')
        .addFunctionBranch('refuse', 'Refuse', () => {
          taken.push('refuse');
        })
        .addFunctionBranch('ship', 'Ship', () => {
          taken.push('ship');
        })
        .end()
        .build();
    await runOf(branchy(boom));
    await runOf(branchy(quiet));
    expect(taken).toEqual(['refuse', 'ship']);
  });

  it('is where a walk back from the chosen branch ends', async () => {
    const { executor } = await runOf(
      start()
        .addFunction('Charge', boom, 'charge')
        .catchError({ into: 'err' })
        .addDeciderFunction('Charged?', (scope) => (scope.err ? 'refuse' : 'ship'), 'charged')
        .addFunctionBranch('refuse', 'Refuse', (scope) => {
          scope.after = scope.err!.message;
        })
        .addFunctionBranch('ship', 'Ship', quiet)
        .end()
        .build(),
    );
    const { commitLog, executionTree } = executor.getSnapshot();
    const walk = formatSlice(sliceForKey(commitLog, 'after', keysReadFromExecutionTree(executionTree)));
    expect(walk).toContain('Charge (charge#1) ← via err');
  });

  it('may be a streaming step', async () => {
    const { state } = await runOf(
      start()
        .addStreamingFunction(
          'Say',
          (_scope, _break, say) => {
            say?.('half a sen');
            boom();
          },
          'say',
        )
        .catchError({ into: 'err' })
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(state.after).toBe('went on after say');
  });

  it('may be the last step', async () => {
    const { state, rejected } = await runOf(
      start().addFunction('Charge', boom, 'charge').catchError({ into: 'err' }).build(),
    );
    expect(rejected).toBeUndefined();
    expect(state.err).toEqual(kept('charge'));
  });

  it('may be the first step', async () => {
    const { state } = await runOf(
      flowChart<State>('Charge', boom, 'charge', { catchError: { into: 'err' } })
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(state.after).toBe('went on after charge');
  });

  it.each([
    ['a string', 'plain words', { message: 'plain words', category: 'unknown' }],
    ['null', null, { message: 'null', category: 'unknown' }],
    ['undefined', undefined, { message: 'undefined', category: 'unknown' }],
    ['an object that is no error', { reason: 1 }, { category: 'unknown' }],
  ])('keeps %s that was thrown', async (_name, thrown, expected) => {
    const { state, rejected } = await runOf(
      start()
        .addFunction(
          'Throw',
          () => {
            throw thrown;
          },
          'throw',
        )
        .catchError({ into: 'err' })
        .build(),
    );
    expect(rejected).toBeUndefined();
    expect(state.err).toMatchObject({ ...expected, stageId: 'throw' });
    expect(typeof state.err!.message).toBe('string');
  });
});

describe('with retry', () => {
  const chart = (failures: number, calls: number[]) =>
    start()
      .addFunction(
        'Charge',
        () => {
          calls.push(calls.length + 1);
          if (calls.length <= failures) boom();
        },
        'charge',
      )
      .retry({ attempts: 3 })
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();

  it('keeps the error only when no attempt is left', async () => {
    const calls: number[] = [];
    const { state, errors } = await runOf(chart(3, calls));
    expect(calls).toHaveLength(3);
    expect(state.err).toEqual(kept('charge'));
    expect(errors).toHaveLength(1);
  });

  it('keeps nothing when a later attempt answers', async () => {
    const { state, errors } = await runOf(chart(2, []));
    expect(state).not.toHaveProperty('err');
    expect(state.after).toBe('nothing failed');
    expect(errors).toHaveLength(0);
  });

  it('names a step that ran out of its own time as a timeout', async () => {
    const { state } = await runOf(
      start()
        .addFunction('Slow', () => new Promise(() => {}), 'slow')
        .retry({ attempts: 1, timeoutMs: 5 })
        .catchError({ into: 'err' })
        .build(),
    );
    expect(state.err).toMatchObject({ category: 'timeout', stageId: 'slow' });
  });
});

describe('in a loop', () => {
  it('takes the error of an earlier pass away when a pass does not fail', async () => {
    const seen: Array<string | undefined> = [];
    const chart = start()
      .addFunction(
        'Charge',
        (scope) => {
          scope.visits = (scope.visits ?? 0) + 1;
          if (scope.visits === 1) boom();
        },
        'charge',
      )
      .catchError({ into: 'err' })
      .addDeciderFunction(
        'Again?',
        (scope) => {
          seen.push(scope.err?.stageId);
          return scope.err ? 'retry' : 'done';
        },
        'again',
      )
      .addFunctionBranch('retry', 'Again', quiet, undefined, { loopTo: 'charge' })
      .addFunctionBranch('done', 'Done', quiet)
      .end()
      .build();
    const { state, log } = await runOf(chart);
    expect(seen).toEqual(['charge', undefined]);
    expect(state.err).toBeUndefined();
    const second = log.filter((bundle) => bundle.runtimeStageId.startsWith('charge#'))[1]!;
    expect(second.trace.map((row) => [row.path, row.verb])).toEqual([
      ['visits', 'set'],
      ['err', 'set'],
    ]);
    // The row an app's own `delete scope.err` leaves.
    expect(second.overwrite).toEqual({ visits: 2, err: undefined });
  });

  it('leaves no row in the record of a pass that had nothing to take away', async () => {
    const plain = start().addFunction('Charge', quiet, 'charge').build();
    const ruled = start().addFunction('Charge', quiet, 'charge').catchError({ into: 'err' }).build();
    const [withRule, without] = [await runOf(ruled), await runOf(plain)];
    expect(withRule.log).toEqual(without.log);
    // Nor in the tree: the step wrote nothing.
    expect(withRule.executor.getSnapshot().executionTree.next).not.toHaveProperty('stageWrites');
  });

  it('goes on to a loop edge', async () => {
    const chart = start()
      .addFunction(
        'Count',
        (scope) => {
          scope.visits = (scope.visits ?? 0) + 1;
        },
        'count',
      )
      .addFunction(
        'Charge',
        (scope) => {
          if (scope.visits! >= 3) scope.$break('enough');
          boom();
        },
        'charge',
      )
      .catchError({ into: 'err' })
      .loopTo('count')
      .build();
    const { state, rejected, errors } = await runOf(chart);
    expect(rejected).toBeUndefined();
    expect(state.visits).toBe(3);
    expect(errors).toHaveLength(3);
  });

  it('stops where a step asked to stop before it failed, and says so', async () => {
    const chart = start()
      .addFunction(
        'Charge',
        (scope) => {
          scope.$break('no more');
          boom();
        },
        'charge',
      )
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();
    const executor = executorOf(chart);
    const breaks: unknown[] = [];
    executor.attachFlowRecorder({ id: 'breaks', onBreak: (event) => breaks.push([event.stageName, event.reason]) });
    const { state, rejected } = await runOf(chart, undefined, executor);
    expect(rejected).toBeUndefined();
    expect(breaks).toEqual([['Charge', 'no more']]);
    expect(state.err).toEqual(kept('charge'));
    expect(state.after).toBeUndefined();
  });
});

describe('steps that share a key', () => {
  const rule = { catchError: { into: 'err' } } as const;
  const decided = (chart: any) =>
    chart
      .addDeciderFunction('All well?', (scope: State) => (scope.err ? 'stop' : 'ship'), 'decide')
      .addFunctionBranch('stop', 'Stop', (scope: State) => {
        scope.after = 'stopped';
      })
      .addFunctionBranch('ship', 'Ship', (scope: State) => {
        scope.after = 'shipped';
      })
      .end()
      .build() as FlowChart<any, any>;
  const taking = (ms: number, fn: () => void) =>
    flowChart(
      'Work',
      async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        fn();
      },
      'work',
    ).build();

  it('a later step that does not fail leaves the error of an earlier one', async () => {
    const { state } = await runOf(
      decided(
        start()
          .addFunction('Charge', boom, 'charge')
          .catchError({ into: 'err' })
          .addFunction('Mail', quiet, 'mail')
          .catchError({ into: 'err' }),
      ),
    );
    expect(state.err).toEqual(kept('charge'));
    expect(state.after).toBe('stopped');
  });

  it.each([
    ['last', 20, 1],
    ['first', 1, 20],
  ])('side by side, when the one that fails ends %s', async (_name, payMs, mailMs) => {
    const { state } = await runOf(
      decided(
        start()
          .addSubFlowChart('pay', taking(payMs, boom), 'Pay', rule)
          .addSubFlowChart('mail', taking(mailMs, quiet), 'Mail', rule),
      ),
    );
    expect(state.err).toEqual(kept('pay/work', 'pay'));
    expect(state.after).toBe('stopped');
  });

  it('the last error that was kept is the one it holds', async () => {
    const { state } = await runOf(
      start()
        .addFunction('Charge', boom, 'charge')
        .catchError({ into: 'err' })
        .addFunction('Mail', boom, 'mail')
        .catchError({ into: 'err' })
        .build(),
    );
    expect(state.err).toEqual(kept('mail'));
  });

  it('each takes only its own error away when it is run again', async () => {
    const seen: Array<string | undefined> = [];
    const failsOn = (visit: number) => (scope: State) => {
      if (scope.visits === visit) boom();
    };
    const chart = flowChart<State>(
      'Count',
      (scope) => {
        scope.visits = (scope.visits ?? 0) + 1;
      },
      'count',
    )
      .addFunction('Charge', failsOn(1), 'charge')
      .catchError({ into: 'err' })
      .addFunction('Mail', failsOn(2), 'mail')
      .catchError({ into: 'err' })
      .addFunction(
        'Look',
        (scope) => {
          seen.push(scope.err?.caughtBy);
          if (scope.visits === 3) scope.$break();
        },
        'look',
      )
      .loopTo('count')
      .build();
    await runOf(chart);
    expect(seen).toEqual(['charge', 'mail', undefined]);
  });

  it('a value that is no kept error is left as it is', async () => {
    const child = flowChart('Work', () => ({ answer: 42 }), 'work').build();
    const outputMapper = () => ({ err: 'written by the mapper' });
    const mounted = await runOf(
      start()
        .addSubFlowChartNext('pay', child, 'Pay', { ...rule, outputMapper })
        .build(),
    );
    expect(mounted.state.err).toBe('written by the mapper');
    const earlier = await runOf(
      flowChart<any>(
        'Start',
        (scope) => {
          scope.err = 'from an earlier step';
        },
        'start',
      )
        .addFunction('Charge', quiet, 'charge')
        .catchError({ into: 'err' })
        .build(),
    );
    expect(earlier.state.err).toBe('from an earlier step');
  });
});

describe('on a mount', () => {
  const failing = () =>
    flowChart<State>('Open', quiet, 'open').addFunction('Charge', boom, 'charge').build() as FlowChart<any, any>;
  const rule = { catchError: { into: 'err' } } as const;

  const mounts: Record<string, () => FlowChart<any, any>> = {
    'a linear mount': () =>
      start().addSubFlowChartNext('pay', failing(), 'Pay', rule).addFunction('After', sayAfter, 'after').build(),
    'a linear mount, by the modifier': () =>
      start()
        .addSubFlowChartNext('pay', failing(), 'Pay')
        .catchError({ into: 'err' })
        .addFunction('After', sayAfter, 'after')
        .build(),
    'a lazy mount': () =>
      start()
        .addLazySubFlowChartNext('pay', async () => failing(), 'Pay', rule)
        .addFunction('After', sayAfter, 'after')
        .build(),
    'a fork child mount': () =>
      start().addSubFlowChart('pay', failing(), 'Pay', rule).addFunction('After', sayAfter, 'after').build(),
    'a lazy fork child mount': () =>
      start()
        .addLazySubFlowChart('pay', () => failing(), 'Pay', rule)
        .addFunction('After', sayAfter, 'after')
        .build(),
    'a decider branch mount': () =>
      start()
        .addDeciderFunction('Pick', () => 'pay', 'pick')
        .addSubFlowChartBranch('pay', failing(), 'Pay', rule)
        .end()
        .addFunction('After', sayAfter, 'after')
        .build(),
    'a selector branch mount': () =>
      start()
        .addSelectorFunction('Pick', () => ['pay'], 'pick')
        .addSubFlowChartBranch('pay', failing(), 'Pay', rule)
        .end()
        .addFunction('After', sayAfter, 'after')
        .build(),
  };

  it.each(Object.entries(mounts))('%s keeps the failure of the step inside, by its path', async (_name, build) => {
    const { state, rejected, errors, executor } = await runOf(build());
    expect(rejected).toBeUndefined();
    expect(state.err).toEqual(kept('pay/charge', 'pay'));
    expect(state.after).toBe('went on after pay/charge');
    // The step inside tells its failure; the mount tells that it is kept.
    expect(errors.map((event) => [event.stageName, event.caughtInto])).toEqual([
      ['pay/Charge', undefined],
      ['Pay', 'err'],
    ]);
    expect(executor.getFailureContext()).toBeUndefined();
  });

  it('keeps the error of a load that fails, and names the mount', async () => {
    const { state, errors } = await runOf(
      start()
        .addLazySubFlowChartNext('pay', async () => boom(), 'Pay', rule)
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(state.err).toEqual(kept('pay'));
    expect(state.after).toBe('went on after pay');
    expect(errors.map((event) => event.caughtInto)).toEqual(['err']);
  });

  it('keeps the error of a load that fails side by side, where the steps after it read', async () => {
    const { state } = await runOf(
      start()
        .addLazySubFlowChart('pay', async () => boom(), 'Pay', rule)
        .addSubFlowChart('mail', flowChart('Mail', quiet, 'mail-it').build(), 'Mail')
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(state.after).toBe('went on after pay');
  });

  it('keeps the error of an inputMapper', async () => {
    const { state, rejected, errors } = await runOf(
      start()
        .addSubFlowChartNext('pay', failing(), 'Pay', { ...rule, inputMapper: boom })
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(rejected).toBeUndefined();
    expect(state.err).toEqual(kept('pay'));
    expect(errors.map((event) => event.caughtInto)).toEqual(['err']);
  });

  it('keeps the error of an inputMapper side by side, where the steps after it read', async () => {
    const { state } = await runOf(
      start()
        .addSubFlowChart('pay', failing(), 'Pay', { inputMapper: boom, catchError: { into: 'err' } })
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(state.err).toEqual(kept('pay'));
    expect(state.after).toBe('went on after pay');
  });

  it('keeps the kind of failure it was when it happened, whatever an observer does to the error', async () => {
    const reset = () => {
      throw Object.assign(new Error('gone'), { code: 'ECONNRESET' });
    };
    const chart = start()
      .addSubFlowChartNext('pay', flowChart('Charge', reset, 'charge').build(), 'Pay', { catchError: { into: 'err' } })
      .build();
    const executor = executorOf(chart);
    executor.attachFlowRecorder({
      id: 'changes it',
      onError: (event) => {
        (event.structuredError.raw as { code?: string }).code = undefined;
      },
    });
    expect((await runOf(chart, undefined, executor)).state.err).toMatchObject({ category: 'network' });
  });

  it('does not run the outputMapper of a sub-flow that failed', async () => {
    let mapped = 0;
    await runOf(
      start()
        .addSubFlowChartNext('pay', failing(), 'Pay', { ...rule, outputMapper: () => ({ out: ++mapped }) })
        .build(),
    );
    expect(mapped).toBe(0);
  });

  it('keeps the failure of the outputMapper', async () => {
    const fine = flowChart('Fine', quiet, 'fine').build();
    const { state, rejected, errors } = await runOf(
      start()
        .addSubFlowChartNext('pay', fine, 'Pay', { ...rule, outputMapper: boom })
        .addFunction('After', sayAfter, 'after')
        .build(),
    );
    expect(rejected).toBeUndefined();
    expect(state.err).toMatchObject({ message: 'the bank is down', stageId: 'pay', caughtBy: 'pay' });
    expect(state.after).toBe('went on after pay');
    expect(errors.map((event) => event.caughtInto)).toEqual(['err']);
  });

  describe('that gives its result the key of its error', () => {
    /** `pay` fails on its first pass and works on its second, where its mapper gives what `result` says. */
    const twice = (place: 'linear' | 'on a branch' | 'beside others', outputMapper: () => object) => {
      let calls = 0;
      const once = flowChart<State>('Charge', () => (++calls === 1 ? boom() : undefined), 'charge').build();
      const options = { catchError: { into: 'err' }, outputMapper };
      const count = flowChart<State>(
        'Count',
        (scope) => {
          scope.visits = (scope.visits ?? 0) + 1;
        },
        'count',
      );
      const mounted =
        place === 'linear'
          ? count.addSubFlowChartNext('pay', once, 'Pay', options)
          : place === 'beside others'
          ? count
              .addSubFlowChart('pay', once, 'Pay', options)
              .addSubFlowChart('mail', flowChart('Mail', quiet, 'send').build(), 'Mail')
          : count
              .addDeciderFunction('How?', () => 'pay', 'how')
              .addSubFlowChartBranch('pay', once, 'Pay', options)
              .setDefault('pay')
              .end();
      return mounted
        .addFunction('Look', (scope) => (scope.visits === 2 ? scope.$break() : undefined), 'look')
        .loopTo('count')
        .build();
    };
    const places = ['linear', 'on a branch', 'beside others'] as const;

    it.each(places)('keeps the whole result when an earlier pass failed: %s', async (place) => {
      const { state, log } = await runOf(twice(place, () => ({ err: { receipt: 7 } })));
      expect(state.err).toEqual({ receipt: 7 });
      expect(commitValueAt(log, log.length - 1, 'err')).toEqual({ receipt: 7 });
    });

    it.each(places)('holds the new error when the mapper throws on the second pass: %s', async (place) => {
      const { state, rejected } = await runOf(twice(place, boom));
      expect(rejected).toBeUndefined();
      expect(state.err).toMatchObject({ message: 'the bank is down', stageId: 'pay', caughtBy: 'pay' });
    });
  });

  it('takes the error away when a later pass of the sub-flow does not fail', async () => {
    let calls = 0;
    const once = flowChart<State>(
      'Charge',
      () => {
        calls += 1;
        if (calls === 1) boom();
      },
      'charge',
    ).build();
    const chart = start()
      .addSubFlowChartNext('pay', once, 'Pay', rule)
      .addDeciderFunction('Again?', (scope) => (scope.err ? 'retry' : 'done'), 'again')
      .addFunctionBranch('retry', 'Again', quiet, undefined, { loopTo: 'pay' })
      .addFunctionBranch('done', 'Done', quiet)
      .end()
      .build();
    const { state } = await runOf(chart);
    expect(calls).toBe(2);
    expect(state.err).toBeUndefined();
  });

  it('keeps an error that came up through two sub-flows', async () => {
    const outer = flowChart<State>('Outer', quiet, 'outer').addSubFlowChartNext('pay', failing(), 'Pay').build();
    const { state } = await runOf(start().addSubFlowChartNext('order', outer, 'Order', rule).build());
    expect(state.err).toEqual(kept('order/pay/charge', 'order'));
  });

  it('is kept by the nearest rule', async () => {
    const outer = flowChart<State>('Outer', quiet, 'outer')
      .addSubFlowChartNext('pay', failing(), 'Pay', { catchError: { into: 'near' } })
      .build();
    const { state } = await runOf(start().addSubFlowChartNext('order', outer, 'Order', rule).build());
    expect(state).not.toHaveProperty('err');
  });
});

describe('on a per-item step', () => {
  const each = (options: { items?: () => unknown[]; bad?: number; failFast?: boolean }) =>
    start()
      .addParallelForEach('Each', 'each', {
        items: options.items ?? (() => [0, 1, 2]),
        branch: (item: unknown) =>
          flowChart(
            'One',
            () => {
              if (item === options.bad) boom();
              return item;
            },
            'one',
          ).build(),
        maxBranches: 5,
        into: 'rows',
        ...(options.failFast && { failFast: true }),
      })
      .catchError({ into: 'err' });

  it('keeps the error of the items function', async () => {
    const { state, rejected } = await runOf(each({ items: boom }).addFunction('After', sayAfter, 'after').build());
    expect(rejected).toBeUndefined();
    expect(state.err).toEqual(kept('each'));
    expect(state.after).toBe('went on after each');
  });

  it('keeps the error of a branch under failFast', async () => {
    const { state, errors } = await runOf(
      each({ bad: 1, failFast: true }).addFunction('After', sayAfter, 'after').build(),
    );
    expect(state.err).toMatchObject({ message: 'the bank is down', category: 'unknown', caughtBy: 'each' });
    expect(state.err!.stageId.startsWith('each')).toBe(true);
    expect(state.err!.stageId.endsWith('one')).toBe(true);
    expect(errors.at(-1)).toMatchObject({ stageName: 'Each', caughtInto: 'err' });
  });

  it('keeps nothing when a branch fails and the fan-out goes on without it', async () => {
    const { state } = await runOf(each({ bad: 1 }).addFunction('After', sayAfter, 'after').build());
    expect(state).not.toHaveProperty('err');
    expect(state.rows).toHaveLength(3);
  });

  it('takes the error of an earlier pass away when a pass does not fail', async () => {
    const seen: Array<string | undefined> = [];
    const chart = flowChart<State>(
      'Count',
      (scope) => {
        scope.visits = (scope.visits ?? 0) + 1;
      },
      'count',
    )
      .addParallelForEach('Each', 'each', {
        items: (scope: State) => (scope.visits === 1 ? boom() : [1]),
        branch: () => flowChart('One', quiet, 'one').build(),
        maxBranches: 1,
        into: 'rows',
      })
      .catchError({ into: 'err' })
      .addFunction(
        'Look',
        (scope) => {
          seen.push(scope.err?.stageId);
          if (scope.visits === 2) scope.$break();
        },
        'look',
      )
      .loopTo('count')
      .build();
    const { state } = await runOf(chart);
    expect(seen).toEqual(['each', undefined]);
    expect(state.err).toBeUndefined();
  });

  it('hides no more than the rule says once it has failed', async () => {
    // Items that came from a hidden read hide the list they end in. This list never lands, so a later step's own
    // value under the same key is shown.
    const chart = flowChart<any>(
      'Start',
      (scope) => {
        scope.card = '4111';
      },
      'start',
    )
      .addParallelForEach('Each', 'each', {
        items: (scope: any) => [scope.card],
        branch: () => flowChart('One', boom, 'one').build(),
        maxBranches: 1,
        into: 'rows',
        failFast: true,
      })
      .catchError({ into: 'err' })
      .addFunction(
        'After',
        (scope) => {
          scope.rows = 'none were charged';
        },
        'after',
      )
      .build();
    const executor = executorOf(chart);
    executor.setRedactionPolicy({ keys: ['card'] });
    const { log } = await runOf(chart, undefined, executor);
    expect(log.at(-1)!.overwrite).toEqual({ rows: 'none were charged' });
    expect(JSON.stringify(log)).not.toContain('4111');
  });

  it('goes on to a loop edge, which a per-item step with loopTo used to run once and then stop', async () => {
    const chart = flowChart<State>(
      'Count',
      (scope) => {
        scope.visits = (scope.visits ?? 0) + 1;
        if (scope.visits === 3) scope.$break();
      },
      'count',
    )
      .addParallelForEach('Each', 'each', {
        items: () => [1],
        branch: () => flowChart('One', quiet, 'one').build(),
        maxBranches: 1,
        into: 'rows',
      })
      .loopTo('count')
      .build();
    expect((await runOf(chart)).state.visits).toBe(3);
  });
});

describe('what is never kept', () => {
  const ruled = (fn: (scope: any) => unknown) =>
    start().addFunction('Step', fn, 'step').catchError({ into: 'err' }).addFunction('After', sayAfter, 'after').build();

  it('a value that cannot be stored', async () => {
    const { rejected, state } = await runOf(
      ruled((scope) => {
        scope.out = { fn: quiet };
      }),
    );
    expect((rejected as Error).name).toBe('DataCloneError');
    expect(state).not.toHaveProperty('err');
    expect(state.after).toBeUndefined();
  });

  it('a step that fails and leaves a value that cannot be stored', async () => {
    const { rejected, state } = await runOf(
      ruled((scope) => {
        scope.out = { fn: quiet };
        boom();
      }),
    );
    expect((rejected as Error).name).toBe('DataCloneError');
    expect(state).not.toHaveProperty('err');
  });

  it('a run that was cancelled', async () => {
    const stop = new AbortController();
    const reason = new Error('the user left');
    const { rejected, state } = await runOf(
      ruled(() => {
        stop.abort(reason);
        boom();
      }),
      { signal: stop.signal },
    );
    expect(rejected).toBeInstanceOf(Error);
    expect(state).not.toHaveProperty('err');
    expect(state.after).toBeUndefined();
  });

  it('a run that is out of time', async () => {
    const { rejected, state } = await runOf(
      ruled(() => new Promise(() => {})),
      { timeoutMs: 10 },
    );
    expect(rejected).toBeInstanceOf(Error);
    expect(state).not.toHaveProperty('err');
  });

  it('a mount whose run is out of time', async () => {
    const child = flowChart('Wait', () => new Promise(() => {}), 'wait').build();
    const { rejected, state } = await runOf(
      start()
        .addSubFlowChartNext('pay', child, 'Pay', { catchError: { into: 'err' } })
        .build(),
      { timeoutMs: 10 },
    );
    expect(rejected).toBeInstanceOf(Error);
    expect(state).not.toHaveProperty('err');
  });

  it('a mount that was stopped because a branch beside it failed', async () => {
    let stopped: unknown;
    const waits = flowChart(
      'Wait',
      (scope) =>
        new Promise((_resolve, reject) => {
          scope.$attempt().signal!.addEventListener('abort', () => reject((stopped = down())));
        }),
      'wait',
    ).build();
    const { rejected, state } = await runOf(
      start()
        .addSelectorFunction('Both', () => ['pay', 'mail'], 'both', undefined, { failFast: true })
        .addSubFlowChartBranch('pay', waits, 'Pay', { catchError: { into: 'err' } })
        .addSubFlowChartBranch('mail', flowChart('Mail', boom, 'mail-it').build(), 'Mail')
        .end()
        .build(),
    );
    expect(rejected).toBeInstanceOf(TypeError);
    expect(stopped).toBeInstanceOf(TypeError);
    expect(rejected).not.toBe(stopped);
    expect(state).not.toHaveProperty('err');
  });

  it('a mount below the depth limit', async () => {
    const child = flowChart('Deep', quiet, 'deep').build();
    const chart = start()
      .addSubFlowChart('pay', child, 'Pay', { catchError: { into: 'err' } })
      .build();
    const { rejected, state } = await runOf(chart, { maxDepth: 1 });
    expect((rejected as Error).message).toContain('maximum traversal depth exceeded');
    expect(state).not.toHaveProperty('err');
  });

  it('a sub-flow that goes below the depth limit inside', async () => {
    const child = start()
      .addListOfFunction([
        { id: 'a', name: 'A', fn: quiet },
        { id: 'b', name: 'B', fn: quiet },
      ])
      .build();
    const chart = start()
      .addSubFlowChartNext('pay', child, 'Pay', { catchError: { into: 'err' } })
      .build();
    const { rejected, state } = await runOf(chart, { maxDepth: 1 });
    expect((rejected as Error).message).toContain('maximum traversal depth exceeded');
    expect(state).not.toHaveProperty('err');
  });

  it('the failure of a decider in a chart put together by hand', async () => {
    const chart = start().addDeciderFunction('Pick', boom, 'pick').addFunctionBranch('a', 'A', quiet).end().build();
    (chart.root.next as { catchError?: object }).catchError = { into: 'err' };
    const { executor, rejected, state, errors } = await runOf(chart);
    expect(rejected).toBeInstanceOf(TypeError);
    expect(state).not.toHaveProperty('err');
    expect(errors.map((event) => event.caughtInto)).toEqual([undefined]);
    expect(executor.getFailureContext()?.stage?.runtimeStageId).toMatch(/^pick#/);
  });

  it('a pause that comes out of a mapper', async () => {
    const asks = () => {
      throw new PauseSignal({ question: 'go?' }, 'pay');
    };
    const chart = start()
      .addSubFlowChartNext('pay', flowChart('Charge', quiet, 'charge').build(), 'Pay', {
        inputMapper: asks,
        catchError: { into: 'err' },
      })
      .build();
    const { executor, state } = await runOf(chart);
    expect(executor.isPaused()).toBe(true);
    expect(state).not.toHaveProperty('err');
  });

  const asks = (scope: any): any => interrupt(scope, { reason: 'Approve?' });
  const nobodyIsAsked: Record<string, () => FlowChart<any, any>> = {
    'an inputMapper': () =>
      start()
        .addSubFlowChartNext('pay', flowChart('Charge', quiet, 'charge').build(), 'Pay', {
          inputMapper: (parent) => ({ ok: asks(parent) }),
          catchError: { into: 'err' },
        })
        .build(),
    'the loader of a lazy chart': () =>
      start()
        .addLazySubFlowChartNext('pay', () => asks({}), 'Pay', { catchError: { into: 'err' } })
        .build(),
    'the branch function of a per-item step': () =>
      start()
        .addParallelForEach('Each', 'each', { items: () => [1], branch: asks, maxBranches: 1, into: 'rows' })
        .catchError({ into: 'err' })
        .build(),
    'the items function of a per-item step': () =>
      start()
        .addParallelForEach('Each', 'each', { items: asks, branch: asks, maxBranches: 1, into: 'rows' })
        .catchError({ into: 'err' })
        .build(),
  };

  it.each(Object.entries(nobodyIsAsked))('a question asked in %s, where nobody can be asked', async (_name, build) => {
    const alone = await runOf(build());
    expect((alone.rejected as Error).message).toMatch(/interrupted|interrupt\(\) cannot be called/);
    expect(alone.state).not.toHaveProperty('err');
    // Nor by a mount above it.
    const mounted = await runOf(
      start()
        .addSubFlowChartNext('order', build(), 'Order', { catchError: { into: 'err' } })
        .build(),
    );
    expect(mounted.rejected).toBeInstanceOf(Error);
    expect(mounted.state).not.toHaveProperty('err');
  });

  it('a pause', async () => {
    const chart = start()
      .addPausableFunction('Ask', { execute: () => ({ question: 'go?' }), resume: quiet }, 'ask')
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();
    const { executor, state } = await runOf(chart);
    expect(executor.isPaused()).toBe(true);
    expect(state).not.toHaveProperty('err');
  });
});

describe('after a pause', () => {
  const ask = () =>
    start()
      .addPausableFunction(
        'Ask',
        {
          execute: () => ({ question: 'go?' }),
          resume: (_scope: State, go: unknown) => {
            if (!go) boom();
          },
        },
        'ask',
      )
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();

  it.each([
    [false, 'went on after ask'],
    [true, 'nothing failed'],
  ])('an answer of %s ends as: %s', async (answer, after) => {
    const { executor } = await runOf(ask());
    const checkpoint = JSON.parse(JSON.stringify(executor.getCheckpoint()));
    const later = executorOf(ask());
    await later.resume(checkpoint, answer);
    expect((later.getSnapshot().sharedState as State).after).toBe(after);
  });

  it('a kept error is still there in the run that goes on elsewhere', async () => {
    const chart = () =>
      start()
        .addFunction('Charge', boom, 'charge')
        .catchError({ into: 'err' })
        .addPausableFunction('Ask', { execute: () => ({ question: 'go?' }), resume: quiet }, 'ask')
        .addFunction('After', sayAfter, 'after')
        .build();
    const { executor } = await runOf(chart());
    const later = executorOf(chart());
    await later.resume(JSON.parse(JSON.stringify(executor.getCheckpoint())), true);
    expect((later.getSnapshot().sharedState as State).after).toBe('went on after charge');
  });

  it('a mount keeps the failure of a step that was asked inside it', async () => {
    const child = () =>
      flowChart<State>('Open', quiet, 'open')
        .addPausableFunction('Ask', { execute: () => ({ question: 'go?' }), resume: boom }, 'ask')
        .build();
    const chart = () =>
      start()
        .addSubFlowChartNext('pay', child(), 'Pay', { catchError: { into: 'err' } })
        .addFunction('After', sayAfter, 'after')
        .build();
    const { executor } = await runOf(chart());
    const later = executorOf(chart());
    await later.resume(JSON.parse(JSON.stringify(executor.getCheckpoint())), true);
    expect((later.getSnapshot().sharedState as State).after).toBe('went on after pay/ask');
  });
});

describe('a later failure', () => {
  it('is a failure of its own step, even when it is the same error object', async () => {
    const same = down();
    const again = () => {
      throw same;
    };
    const { executor, rejected, errors } = await runOf(
      start()
        .addFunction('First', again, 'first')
        .catchError({ into: 'err' })
        .addFunction('Second', again, 'second')
        .build(),
    );
    expect(rejected).toBe(same);
    expect(executor.getFailureContext()?.stage?.runtimeStageId).toMatch(/^second#/);
    expect(errors.map((event) => event.caughtInto)).toEqual(['err', undefined]);
  });

  it('after a mount kept one, names the later step', async () => {
    const same = down();
    const again = () => {
      throw same;
    };
    const { executor } = await runOf(
      start()
        .addSubFlowChartNext('pay', flowChart('Charge', again, 'charge').build(), 'Pay', {
          catchError: { into: 'err' },
        })
        .addFunction('Second', again, 'second')
        .build(),
    );
    expect(executor.getFailureContext()?.stage?.runtimeStageId).toMatch(/^second#/);
  });
});

describe('under a redaction rule', () => {
  const secret = () => {
    throw Object.assign(new Error('card refused'), { card: '4111' });
  };
  const run = async (policy: object, fn: () => never) => {
    const chart = start()
      .addFunction('Charge', fn, 'charge')
      .catchError({ into: 'err' })
      .addFunction('After', sayAfter, 'after')
      .build();
    const executor = executorOf(chart);
    executor.setRedactionPolicy(policy as never);
    return runOf(chart, undefined, executor);
  };

  it('hides a key the rule names, in the record and in the served state, and still branches on the real one', async () => {
    const { executor, state, log } = await run({ keys: ['err'] }, secret);
    expect(state.after).toBe('went on after charge');
    expect(state.err!.message).toBe('card refused');
    expect(JSON.stringify(executor.getSnapshot({ redact: true }).sharedState)).not.toContain('card refused');
    expect(JSON.stringify(log)).not.toContain('card refused');
  });

  it.each([
    ['its text', { diagnostics: { keys: ['errors.stageExecutionError'] } }],
    ['a field it carries', { keys: ['card'] }],
  ])('hides the kept error when the rule hides %s', async (_name, policy) => {
    const { log, state } = await run(policy, secret);
    expect(JSON.stringify(log)).not.toContain('card refused');
    expect(state.err!.message).toBe('card refused');
  });

  it('keeps it readable in the record when the rule hides nothing of it', async () => {
    const { log } = await run({ keys: ['somethingElse'] }, secret);
    expect(JSON.stringify(log)).toContain('card refused');
  });
});
