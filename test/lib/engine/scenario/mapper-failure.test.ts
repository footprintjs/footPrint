/**
 * A mount whose `inputMapper` or `outputMapper` fails is a failed step, like any other.
 *
 * Through 15.x an `outputMapper` that threw was logged, and the run ended as if nothing had failed. A promise from
 * either mapper counted as an empty result, and a question asked in one was lost.
 */
import { formatSlice, keysReadFromExecutionTree, sliceForKey } from 'foottrace';
import { describe, expect, it, vi } from 'vitest';

import type {
  FlowChart,
  FlowChartExecutorOptions,
  FlowErrorEvent,
  SubflowMountOptions,
} from '../../../../src/index.js';
import { createRunLifecycle, flowChart, FlowChartExecutor, interrupt } from '../../../../src/index.js';

const quiet = () => {};
const down = () => Object.assign(new TypeError('the bank is down'), { code: 'EDOWN' });
type Place = 'linear' | 'on a branch' | 'returned by a step';
type Role = 'inputMapper' | 'outputMapper';
const PLACES: Place[] = ['linear', 'on a branch', 'returned by a step'];
const ROLES: Role[] = ['inputMapper', 'outputMapper'];
const EVERYWHERE = ROLES.flatMap((role) => PLACES.map((place) => ({ role, place })));

const RECEIPT = 'RECEIPT-7';
const charge = () =>
  flowChart<any>(
    'Charge',
    (scope) => {
      scope.receipt = RECEIPT;
    },
    'charge',
  ).build();

/** Start → Pay (the mount, with `options`) → After. */
function mounted(options: SubflowMountOptions & { catchError?: { into: string } }, place: Place = 'linear') {
  const start = flowChart<any>(
    'Start',
    (scope) => {
      scope.amount = 42;
    },
    'start',
  );
  const after = (scope: any) => {
    scope.after = true;
  };
  if (place === 'linear') {
    return start.addSubFlowChartNext('pay', charge(), 'Pay', options).addFunction('After', after, 'after').build();
  }
  if (place === 'on a branch') {
    return start
      .addDeciderFunction('How?', () => 'pay', 'how')
      .addSubFlowChartBranch('pay', charge(), 'Pay', options)
      .setDefault('pay')
      .end()
      .addFunction('After', after, 'after')
      .build();
  }
  const { catchError, ...mappers } = options;
  const mount = { id: 'pay', name: 'Pay', isSubflowRoot: true, subflowId: 'pay', subflowName: 'Pay' };
  const returning = start.addFunction(
    'Pay',
    () => ({ ...mount, subflowDef: charge(), subflowMountOptions: mappers } as any),
    'pay',
  );
  // The rule belongs to the step that returns the mount.
  return (catchError ? returning.catchError(catchError) : returning).addFunction('After', after, 'after').build();
}

async function runOf(chart: FlowChart<any, any>, prepare: (executor: FlowChartExecutor) => void = quiet) {
  const logged: unknown[][] = [];
  const logger = {
    info: quiet,
    log: quiet,
    debug: quiet,
    warn: quiet,
    error: (...said: unknown[]) => logged.push(said),
  };
  const executor = new FlowChartExecutor({ ...chart, logger } as any);
  const errors: FlowErrorEvent[] = [];
  const events: string[] = [];
  executor.enableNarrative();
  executor.attachFlowRecorder({
    id: 'told',
    onError: (event) => {
      errors.push(event);
      events.push(`error ${event.stageName}`);
    },
    onSubflowEntry: (event) => events.push(`entry ${event.name}`),
    onSubflowExit: (event) => events.push(`exit ${event.name}`),
  });
  prepare(executor);
  let rejected: { reason: unknown } | undefined;
  const answer: any = await executor.run().catch((reason: unknown) => {
    rejected = { reason };
  });
  const snapshot = executor.getSnapshot();
  return { executor, snapshot, state: snapshot.sharedState as any, rejected, answer, errors, events, logged };
}

const message = (rejected: { reason: unknown } | undefined) => (rejected?.reason as Error | undefined)?.message;

describe('a mapper that throws', () => {
  it.each(EVERYWHERE)('fails the mount, and the run rejects with what was thrown: $role, $place', async (where) => {
    const failure = down();
    const options = {
      [where.role]: () => {
        throw failure;
      },
    };
    const { executor, snapshot, state, rejected, errors, logged } = await runOf(mounted(options, where.place));
    expect(rejected?.reason).toBe(failure);
    expect(state.after).toBeUndefined();

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ stageName: 'Pay', message: 'TypeError: the bank is down' });
    const mount = errors[0].traversalContext?.runtimeStageId;
    expect(mount).toMatch(/^pay#\d+$/);
    expect(executor.getFailureContext()).toEqual({
      category: 'unknown',
      stage: { runId: snapshot.runId, runtimeStageId: mount },
    });
    expect(snapshot.commitLog.at(-1)?.runtimeStageId).toBe(mount);

    expect(logged.map(([said]) => said)).toEqual([`Error in ${where.role} for subflow (pay):`]);
    const story = executor.getNarrativeEntries().map((entry) => entry.text);
    expect(story.filter((line) => line.includes('the bank is down'))).toHaveLength(1);
  });

  it.each([undefined, null, 0, 'plain text'])('fails the mount for %s too', async (thrown) => {
    for (const role of ROLES) {
      const { rejected, errors } = await runOf(
        mounted({
          [role]: () => {
            throw thrown;
          },
        }),
      );
      expect(rejected).toEqual({ reason: thrown });
      expect(errors).toHaveLength(1);
    }
  });

  it('never enters the sub-flow when it is the inputMapper, and has left it when it is the outputMapper', async () => {
    const thrower = () => {
      throw down();
    };
    expect((await runOf(mounted({ inputMapper: thrower }))).events).toEqual(['error Pay']);
    const { events, snapshot } = await runOf(mounted({ outputMapper: thrower }));
    expect(events).toEqual(['entry Pay', 'exit Pay', 'error Pay']);
    // What the sub-flow did is still there to look at.
    expect((snapshot.subflowResults?.pay as any).treeContext.globalContext).toEqual({ receipt: RECEIPT });
  });

  it.each(ROLES)('is the failure of its branch in a fan-out: %s', async (role) => {
    const failure = down();
    const options = {
      [role]: () => {
        throw failure;
      },
    };
    const fork = (failFast: boolean) =>
      flowChart<any>('Start', quiet, 'start')
        .addListOfFunction([{ id: 'log', name: 'Log', fn: quiet }], { failFast })
        .addSubFlowChart('pay', charge(), 'Pay', options)
        .addSubFlowChart('mail', flowChart('Send', () => 'sent', 'send').build(), 'Mail')
        .build();
    const { answer, rejected, errors } = await runOf(fork(false));
    expect(rejected).toBeUndefined();
    expect(answer.pay).toMatchObject({ isError: true, result: failure });
    expect(answer.mail).toMatchObject({ isError: false, result: 'sent' });
    expect(errors.map((event) => event.stageName)).toEqual(['Pay']);
    expect((await runOf(fork(true))).rejected?.reason).toBe(failure);
  });

  it('rejects the resume when the outputMapper throws after a pause inside', async () => {
    const failure = down();
    const ask = flowChart<any>('Ask', (scope): boolean => interrupt(scope, { reason: 'go?' }), 'ask').build();
    const chart = flowChart<any>('Start', quiet, 'start')
      .addSubFlowChartNext('pay', ask, 'Pay', {
        outputMapper: () => {
          throw failure;
        },
      })
      .build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    await expect(executor.resume(executor.getCheckpoint()!, true)).rejects.toBe(failure);
    expect(executor.getFailureContext()?.stage?.runtimeStageId).toMatch(/^pay#/);
  });

  it('rejects also when the sub-flow stopped the chart above it', async () => {
    const failure = down();
    const stop = flowChart<any>('Stop', (scope) => scope.$break('done'), 'stop').build();
    const chart = flowChart<any>('Start', quiet, 'start')
      .addSubFlowChartNext('pay', stop, 'Pay', {
        propagateBreak: true,
        outputMapper: () => {
          throw failure;
        },
      })
      .build();
    expect((await runOf(chart)).rejected?.reason).toBe(failure);
  });
});

describe('a mapper that gives a promise', () => {
  it.each(EVERYWHERE)('fails the mount and says what to do: $role, $place', async ({ role, place }) => {
    const { rejected, state } = await runOf(mounted({ [role]: async () => ({ amount: 1 }) }, place));
    expect(rejected?.reason).toBeInstanceOf(TypeError);
    expect(message(rejected)).toContain(`The ${role} of a sub-flow gave a promise, and a mapper is not awaited.`);
    expect(state.after).toBeUndefined();
  });

  it('reports the failure once: the promise that rejects later is not an unhandled one', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      for (const role of ROLES) await runOf(mounted({ [role]: () => Promise.reject(down()) }));
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('never starts a query that runs only when it is awaited', async () => {
    const then = vi.fn();
    const { rejected } = await runOf(mounted({ inputMapper: () => ({ then }) }));
    expect(message(rejected)).toContain('gave a promise');
    expect(then).not.toHaveBeenCalled();
  });
});

describe('a question asked in a mapper', () => {
  const asks = (scope: any) => ({ ok: interrupt(scope, { reason: 'Approve?' }) });
  const options = {
    inputMapper: { inputMapper: asks },
    outputMapper: { outputMapper: (_: any, parent: any) => asks(parent) },
  };

  it.each(EVERYWHERE)('fails the run and says where to ask it: $role, $place', async ({ role, place }) => {
    const { executor, rejected } = await runOf(mounted(options[role], place));
    expect(message(rejected)).toContain(`Subflow mount "Pay": interrupt() cannot be called inside its ${role}`);
    expect(executor.isPaused()).toBe(false);
  });

  it.each(ROLES)('is not kept, and not left in a branch that fails alone: %s', async (role) => {
    const said = `interrupt() cannot be called inside its ${role}`;
    const mail = flowChart('Send', quiet, 'send').build();
    const beside = flowChart<any>('Start', quiet, 'start')
      .addSubFlowChart('pay', charge(), 'Pay', { ...options[role], catchError: { into: 'err' } })
      .addSubFlowChart('mail', mail, 'Mail')
      .build();
    const one = await runOf(beside);
    expect(message(one.rejected)).toContain(said);
    expect(one.state).not.toHaveProperty('err');

    const deeper = flowChart<any>('Start', quiet, 'start')
      .addSubFlowChart('order', beside, 'Order', { catchError: { into: 'err' } })
      .addSubFlowChart('mail', mail, 'Mail')
      .build();
    expect(message((await runOf(deeper)).rejected)).toContain(said);

    const perItem = flowChart<any>('Start', quiet, 'start')
      .addParallelForEach('Each', 'each', { items: () => [1, 2], branch: () => beside, maxBranches: 2, into: 'rows' })
      .build();
    expect(message((await runOf(perItem)).rejected)).toContain(said);
  });
});

describe('a mapper that gives what cannot be stored', () => {
  class Client {
    send = () => 'sent';
  }
  const unstorable: Record<string, () => unknown> = {
    'a function': () => () => 1,
    'a function inside an object': () => ({ deep: { fn: () => 1 } }),
    'an instance that holds one': () => new Client(),
    'a symbol': () => Symbol('s'),
    'a promise under a key': () => Promise.resolve(1),
  };

  it.each(Object.entries(unstorable))('fails the mount before the sub-flow is entered: %s', async (_name, make) => {
    for (const place of PLACES) {
      const { rejected, events } = await runOf(mounted({ inputMapper: () => ({ ok: 1, bad: make() }) }, place));
      expect(rejected?.reason).toHaveProperty('name', 'DataCloneError');
      expect(events).toEqual(['error Pay']);
    }
  });

  it.each(Object.entries(unstorable))('fails the mount, and nothing of the result lands: %s', async (_name, make) => {
    for (const place of PLACES) {
      const chart = mounted({ outputMapper: () => ({ ok: 1, bad: make() }) }, place);
      const { rejected, events, state } = await runOf(chart);
      expect(rejected?.reason).toHaveProperty('name', 'DataCloneError');
      expect(events).toEqual(['entry Pay', 'exit Pay', 'error Pay']);
      expect(state).toEqual({ amount: 42 });
    }
  });
});

describe('with catchError', () => {
  const rule = { catchError: { into: 'err' } };

  it.each(EVERYWHERE)('keeps the failure and goes on: $role, $place', async ({ role, place }) => {
    const options = {
      ...rule,
      [role]: () => {
        throw down();
      },
    };
    const { rejected, state, errors, executor } = await runOf(mounted(options, place));
    expect(rejected).toBeUndefined();
    expect(state).toMatchObject({ after: true, err: { message: 'the bank is down', stageId: 'pay', caughtBy: 'pay' } });
    expect(errors.map((event) => event.caughtInto)).toEqual(['err']);
    expect(executor.getFailureContext()).toBeUndefined();
  });

  it.each(PLACES)('keeps the failure of a result that cannot be stored, and nothing else of it: %s', async (place) => {
    const { rejected, state } = await runOf(mounted({ ...rule, outputMapper: () => ({ ok: 1, fn: quiet }) }, place));
    expect(rejected).toBeUndefined();
    expect(state).not.toHaveProperty('ok');
    expect(state.err).toMatchObject({ name: 'DataCloneError', caughtBy: 'pay' });
  });

  /** Three ways for a mapper that has read `amount` to fail. The last one fails when its result is stored. */
  const readsAndFails: Record<string, SubflowMountOptions> = {
    'inputMapper throws': { inputMapper: (parent: any) => throwing(parent.amount) },
    'outputMapper throws': { outputMapper: (_: any, parent: any) => throwing(parent.amount) },
    'the result cannot be stored': { outputMapper: (_: any, parent: any) => ({ total: parent.amount, fn: quiet }) },
  };
  const throwing = (amount: number): never => {
    throw new Error(`no rate for ${amount}`);
  };

  it.each(Object.entries(readsAndFails))(
    'walks back from the error to what the mapper read: %s',
    async (_name, fail) => {
      for (const place of PLACES) {
        const { snapshot } = await runOf(mounted({ ...rule, ...fail }, place));
        const walk = sliceForKey(snapshot.commitLog, 'err', keysReadFromExecutionTree(snapshot.executionTree).lookup);
        const told = formatSlice(walk);
        expect(told).toContain('pay#');
        expect(told).toContain('start#0');
      }
    },
  );

  it('ends the component of the mount as failed, although the run goes on', async () => {
    const child = charge();
    const ends: string[] = [];
    const owner = createRunLifecycle(child, {
      runnerId: 'charge',
      componentSetup: (component) => {
        component.onFinalize((end) => {
          ends.push(end.kind);
        });
        return {};
      },
    });
    owner.slot('component');
    const run = (outputMapper: SubflowMountOptions['outputMapper']) =>
      runOf(
        flowChart<any>('Start', quiet, 'start')
          .addSubFlowChartNext('pay', child, 'Pay', { ...rule, outputMapper })
          .build(),
      );
    expect((await run(() => throwing(1))).state.err.caughtBy).toBe('pay');
    expect((await run(() => ({ ok: 1 }))).state).toEqual({ ok: 1 });
    expect(ends).toEqual(['failed', 'completed']);
  });
});

/** Nothing of such a result may land, and the record keeps what it keeps for a mapper that throws. */
describe('the record of a result that cannot be stored', () => {
  const held = { amount: 2, rate: 3, box: { x: 1 }, list: [1], when: new Date(0) };
  const results: Record<string, () => Record<string, unknown>> = {
    'under a new key': () => ({ total: 3, fn: quiet }),
    'merged into an object': () => ({ box: { x: 5, y: 2, fn: quiet } }),
    'deep in an object': () => ({ box: { inner: { fn: quiet } } }),
    'added to a list': () => ({ list: [2, quiet] }),
    'over a date': () => ({ when: { fn: quiet } }),
    'over a key the mapper read': () => ({ amount: 9, rate: { fn: quiet } }),
    'under the key of the error': () => ({ err: { fn: quiet }, ok: 1 }),
  };
  const dials: Array<[string, FlowChartExecutorOptions]> = [
    ['full values', { writeProvenance: 'reads-prefix' }],
    ['changes only', { writeProvenance: 'reads-prefix', commitValues: 'delta', readTracking: 'off' }],
  ];
  const seed = (scope: any) => {
    Object.assign(scope, structuredClone(held));
  };
  const start = () => flowChart<any>('Start', seed, 'start');
  type Mount = SubflowMountOptions & { catchError?: { into: string } };
  const places: Record<string, (mount: Mount) => FlowChart<any, any>> = {
    linear: (mount) => start().addSubFlowChartNext('pay', charge(), 'Pay', mount).build(),
    'on a branch': (mount) =>
      start()
        .addDeciderFunction('How?', () => 'pay', 'how')
        .addSubFlowChartBranch('pay', charge(), 'Pay', mount)
        .setDefault('pay')
        .end()
        .build(),
    'beside another branch': (mount) =>
      start()
        .addSubFlowChart('pay', charge(), 'Pay', mount)
        .addSubFlowChart('b', charge(), 'B', { outputMapper: () => ({ beside: 1 }) })
        .build(),
  };
  const reads = (make: () => Record<string, unknown>): SubflowMountOptions => ({
    inputMapper: (parent: any) => ({ amt: parent.amount }),
    outputMapper: (_: any, parent: any) => (parent.rate > 0 ? make() : {}),
  });
  const EACH = Object.keys(places).flatMap((place) => dials.map(([name, options]) => ({ place, name, options })));

  it.each(EACH)('keeps every read, and no write but the error: $place, $name', async ({ place, options }) => {
    for (const [name, make] of Object.entries(results)) {
      const executor = new FlowChartExecutor(places[place]({ ...reads(make), catchError: { into: 'err' } }), options);
      await executor.run();
      const { sharedState, commitLog } = executor.getSnapshot();
      const { err, beside, ...state } = sharedState as any;
      expect(state, name).toEqual(held);
      expect(err, name).toMatchObject({ name: 'DataCloneError', caughtBy: 'pay' });
      const rows = commitLog.filter((bundle) => bundle.stageId === 'pay').flatMap((bundle) => bundle.trace);
      expect(new Set(rows.map((row) => row.path)), name).toEqual(new Set(['err']));
      for (const row of rows) expect(row.readKeys, name).toEqual(expect.arrayContaining(['amount', 'rate']));
    }
  });

  it('keeps every read when the run rejects', async () => {
    for (const [name, make] of Object.entries(results)) {
      const executor = new FlowChartExecutor(places.linear(reads(make)));
      await expect(executor.run(), name).rejects.toHaveProperty('name', 'DataCloneError');
      const { sharedState, commitLog, executionTree } = executor.getSnapshot();
      expect(sharedState, name).toEqual(held);
      expect(commitLog.filter((bundle) => bundle.stageId === 'pay').flatMap((bundle) => bundle.trace)).toEqual([]);
      expect((executionTree as any).next.stageReads, name).toMatchObject({ amount: 2, rate: 3 });
    }
  });

  it('leaves the error of an earlier pass in place when the run is cancelled', async () => {
    const stop = new AbortController();
    let pass = 0;
    const chart = start()
      .addSubFlowChartNext('pay', charge(), 'Pay', {
        catchError: { into: 'err' },
        outputMapper: () => {
          if (++pass === 1) throw down();
          stop.abort(new Error('stopped'));
          return { fn: quiet };
        },
      })
      .addDeciderFunction('Again?', () => 'again', 'again?')
      .addFunctionBranch('again', 'Again', quiet, undefined, { loopTo: 'pay' })
      .setDefault('again')
      .end()
      .build();
    const executor = new FlowChartExecutor(chart);
    await expect(executor.run({ signal: stop.signal })).rejects.toBeDefined();
    expect(pass).toBe(2);
    expect((executor.getSnapshot().sharedState as any).err).toMatchObject({ message: 'the bank is down' });
  });
});

describe('with a redaction policy', () => {
  it.each(PLACES)('hides the text of the error, which may hold what the sub-flow ended with: %s', async (place) => {
    const leak = (child: any) => {
      throw new Error(`cannot use ${JSON.stringify(child)}`);
    };
    const chart = mounted({ outputMapper: leak }, place);
    const { executor, rejected, errors, logged } = await runOf(chart, (run) =>
      run.setRedactionPolicy({ keys: ['receipt'] }),
    );
    expect(message(rejected)).toContain(RECEIPT); // the caller's own error is the caller's
    expect(errors.map((event) => event.message)).toEqual(['[REDACTED]']);
    const { commitLog, executionTree, sharedState } = executor.getSnapshot({ redact: true });
    const kept = [errors, logged, executor.getNarrativeEntries(), commitLog, executionTree, sharedState];
    expect(JSON.stringify(kept)).not.toContain(RECEIPT);
  });
});
