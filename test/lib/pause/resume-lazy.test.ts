/**
 * A question asked inside a lazy sub-flow can be answered.
 *
 * The chart of a lazy mount is loaded when a run reaches it, so it is not in the chart a resume reads. The resume
 * loads it again first, with the same loader. Until it is there nothing is touched: a load that fails, hangs or gives
 * another chart refuses the resume, and the question stays open.
 */
import { getEventListeners } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from '../../../src/index.js';
import type { ResumeMode, S } from './resume-real-chart-fixture.js';

type Load = () => FlowChart | Promise<FlowChart>;
type Asks = 'returns' | 'interrupts' | 'never';

const NEVER = new Promise<never>(() => undefined);
const noop = () => undefined;
const later =
  (chart: FlowChart): Load =>
  async () => {
    await Promise.resolve();
    return chart;
  };
const gives = (key: string) => ({ outputMapper: (out: S) => ({ [key]: out.answer }) });

/** Before, a question, after. `never`: the same steps, with the answer already there. */
function child(asks: Asks, question = 'Who?'): FlowChart {
  const before = (s: S) => {
    s.before = ((s.before as number) ?? 0) + 1;
  };
  const start = flowChart('In', before, 'in');
  const asked =
    asks === 'returns'
      ? start.addPausableFunction(
          'Ask',
          {
            execute: () => ({ question }),
            resume: (s: S, by: unknown) => {
              s.answer = `${question} ${by}`;
            },
          },
          'ask',
        )
      : start.addFunction(
          'Ask',
          (s: S) => {
            s.answer = `${question} ${asks === 'never' ? 'maya' : interrupt(s, { question })}`;
          },
          'ask',
        );
  return asked
    .addFunction(
      'Out',
      (s: S) => {
        s.answer = `${s.answer}!`;
      },
      'out',
    )
    .build();
}

/** Ends as `run()` does, answering 'maya' to every question. A `cross` run hands each stop on as JSON. */
async function finish(chart: FlowChart, mode: ResumeMode) {
  let executor = new FlowChartExecutor(chart);
  let result: unknown = await executor.run();
  let questions = 0;
  while ((result as { paused?: boolean } | undefined)?.paused) {
    if (++questions > 20) throw new Error('the run never ends');
    let checkpoint = executor.getCheckpoint()!;
    if (mode === 'cross') {
      checkpoint = JSON.parse(JSON.stringify(checkpoint));
      executor = new FlowChartExecutor(chart);
    }
    result = await executor.resume(checkpoint, 'maya');
  }
  return { questions, result, state: executor.getSnapshot().sharedState };
}

const places: Record<string, (asks: Asks, load: (chart: FlowChart) => Load) => FlowChart> = {
  'in a row': (asks, load) =>
    flowChart('A', noop, 'a')
      .addLazySubFlowChartNext('lz', load(child(asks)), 'Lazy', gives('who'))
      .addFunction(
        'End',
        (s: S) => {
          s.end = `${s.who} end`;
        },
        'end',
      )
      .build(),
  'as the last step': (asks, load) =>
    flowChart('A', noop, 'a')
      .addLazySubFlowChartNext('lz', load(child(asks)), 'Lazy', gives('who'))
      .build(),
  'as a branch of a decider': (asks, load) =>
    flowChart('A', noop, 'a')
      .addDeciderFunction('Pick', () => 'lz', 'pick')
      .addLazySubFlowChartBranch('lz', load(child(asks)), 'Lazy', gives('who'))
      .addFunctionBranch('no', 'No', noop)
      .end()
      .addFunction(
        'End',
        (s: S) => {
          s.end = `${s.who} end`;
        },
        'end',
      )
      .build(),
  'side by side, both asking': (asks, load) =>
    flowChart('A', noop, 'a')
      .addLazySubFlowChart('one', load(child(asks, 'One?')), 'One', gives('one'))
      .addLazySubFlowChart('two', load(child(asks, 'Two?')), 'Two', gives('two'))
      .addFunction(
        'End',
        (s: S) => {
          s.end = `${s.one} ${s.two}`;
        },
        'end',
      )
      .build(),
  'lazy in lazy': (asks, load) => {
    const middle = flowChart(
      'Mid',
      (s: S) => {
        s.mid = 1;
      },
      'mid',
    )
      .addLazySubFlowChartNext('inner', load(child(asks)), 'Inner', gives('answer'))
      .addFunction(
        'More',
        (s: S) => {
          s.answer = `${s.answer}?`;
        },
        'more',
      )
      .build();
    return flowChart('A', noop, 'a').addLazySubFlowChartNext('outer', load(middle), 'Outer', gives('who')).build();
  },
  'a built sub-flow in a lazy one': (asks, load) => {
    const middle = flowChart('Mid', noop, 'mid')
      .addSubFlowChartNext('inner', child(asks), 'Inner', gives('answer'))
      .build();
    return flowChart('A', noop, 'a').addLazySubFlowChartNext('outer', load(middle), 'Outer', gives('who')).build();
  },
  'a lazy sub-flow in a built one': (asks, load) => {
    const middle = flowChart('Mid', noop, 'mid')
      .addLazySubFlowChartNext('inner', load(child(asks)), 'Inner', gives('answer'))
      .build();
    return flowChart('A', noop, 'a').addSubFlowChartNext('outer', middle, 'Outer', gives('who')).build();
  },
  'in a loop, asked on every pass': (asks, load) =>
    flowChart(
      'A',
      (s: S) => {
        s.pass = ((s.pass as number) ?? 0) + 1;
      },
      'a',
    )
      .addLazySubFlowChartNext('lz', load(child(asks)), 'Lazy', gives('who'))
      .addDeciderFunction('Again', (s: S) => ((s.pass as number) < 3 ? 'more' : 'stop'), 'again')
      .addFunctionBranch('more', 'More', noop, undefined, { loopTo: 'a' })
      .addFunctionBranch('stop', 'Stop', noop)
      .end()
      .build(),
};

const questionsIn = (place: string) => (place.startsWith('side') ? 2 : place.startsWith('in a loop') ? 3 : 1);

describe.each<ResumeMode>(['same', 'cross'])('a question inside a lazy sub-flow — %s executor', (mode) => {
  describe.each(Object.keys(places))('%s', (place) => {
    it.each<[Asks, string, (chart: FlowChart) => Load]>([
      ['returns', 'a loader that gives the chart', (chart) => () => chart],
      ['returns', 'a loader that gives a promise', later],
      ['interrupts', 'a loader that gives the chart', (chart) => () => chart],
      ['interrupts', 'a loader that gives a promise', later],
    ])('%s its question, with %s: ends as the run that never asked', async (asks, _how, load) => {
      const straight = await finish(places[place]('never', load), mode);
      const resumed = await finish(places[place](asks, load), mode);

      expect(straight.questions).toBe(0);
      expect(resumed.questions).toBe(questionsIn(place));
      expect(resumed.state).toEqual(straight.state);
      expect(resumed.result).toEqual(straight.result);
    });
  });

  /** A paused chart whose loader can be changed before the resume. */
  async function paused(around: (load: Load) => FlowChart = (load) => places['in a row']('returns', () => load)) {
    const load = vi.fn<Load>(() => child('returns'));
    const chart = around(load);
    const first = new FlowChartExecutor(chart);
    await first.run();
    const checkpoint = first.getCheckpoint()!;
    load.mockClear();
    const executor = mode === 'same' ? first : new FlowChartExecutor(chart);
    return { load, checkpoint, executor };
  }
  const answered = async (executor: FlowChartExecutor, checkpoint: FlowchartCheckpoint) => {
    await executor.resume(checkpoint, 'maya');
    return executor.getSnapshot().sharedState;
  };

  it('asks the loader once for the resume', async () => {
    const { load, checkpoint, executor } = await paused();
    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!', end: 'Who? maya! end' });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('runs the chart it planned with, even if the loader would give another one the next time', async () => {
    const { load, checkpoint, executor } = await paused();
    load.mockReturnValueOnce(child('returns')).mockReturnValue(flowChart('Other', noop, 'other').build());
    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!' });
  });

  it.each<[string, () => FlowChart | Promise<FlowChart>, RegExp]>([
    ['rejects', () => Promise.reject(new Error('no network')), /^no network$/],
    [
      'throws',
      () => {
        throw new Error('no such file');
      },
      /^no such file$/,
    ],
    ['gives no chart', () => ({} as FlowChart), /Lazy subflow 'lz': the resolver gave an object, not a chart/],
    [
      'gives another chart, without the step',
      () => flowChart('Other', noop, 'other').build(),
      /Cannot resume: stage 'lz\/ask' not found in flowchart/,
    ],
  ])('a loader that %s refuses the resume, and the question stays open', async (_what, answer, message) => {
    const { load, checkpoint, executor } = await paused();
    const before = JSON.stringify(checkpoint);
    load.mockImplementationOnce(answer);
    await expect(executor.resume(checkpoint, 'maya')).rejects.toThrow(message);
    if (mode === 'same') expect(executor.getCheckpoint()).toBe(checkpoint);
    expect(JSON.stringify(checkpoint)).toBe(before);

    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!' });
  });

  it('a step inside it refuses the answer: the resume rejects, and the question stays open', async () => {
    const asks = flowChart<S>(
      'Ask',
      {
        execute: () => 'Who?',
        resume: (s, by) => {
          if (by !== 'maya') refuseAnswer(s, new Error(`not ${by}`));
          s.answer = by;
        },
      },
      'ask',
    ).build();
    const chart = flowChart('A', noop, 'a')
      .addLazySubFlowChart('lz', later(asks), 'Lazy', { ...gives('who'), catchError: { into: 'kept' } })
      .addListOfFunction([{ id: 'beside', name: 'Beside', fn: noop }])
      .addFunction(
        'End',
        (s: S) => {
          s.end = true;
        },
        'end',
      )
      .build();
    const first = new FlowChartExecutor(chart);
    await first.run();
    const checkpoint = first.getCheckpoint()!;
    const executor = mode === 'same' ? first : new FlowChartExecutor(chart);
    await expect(executor.resume(checkpoint, 'eve')).rejects.toThrow('not eve');
    expect(executor.getSnapshot().sharedState.end).toBeUndefined();

    await executor.resume(checkpoint, 'maya');
    expect(executor.getSnapshot().sharedState).toMatchObject({ who: 'maya', end: true });
  });

  it('a load that fails is not a failed branch: a fan-out and a catchError do not keep it', async () => {
    const { load, checkpoint, executor } = await paused((lazy) =>
      flowChart('A', noop, 'a')
        .addLazySubFlowChart('lz', lazy, 'Lazy', gives('who'))
        .addFunction('Beside', noop, 'beside')
        .catchError({ into: 'kept' })
        .addFunction(
          'End',
          (s: S) => {
            s.end = true;
          },
          'end',
        )
        .build(),
    );
    load.mockImplementationOnce(() => Promise.reject(new Error('no network')));
    await expect(executor.resume(checkpoint, 'maya')).rejects.toThrow('no network');
    expect(executor.getSnapshot().sharedState.end).toBeUndefined();
    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!', end: true });
  });

  it.each<[string, () => Parameters<FlowChartExecutor['resume']>[2], RegExp]>([
    ['its time limit', () => ({ timeoutMs: 20 }), /^Execution timed out after 20ms$/],
    ['its deadline', () => ({ env: { deadline: Date.now() + 20 } }), /^Execution passed its deadline/],
    ['a cancel', () => ({ signal: AbortSignal.abort(new Error('not now')) }), /^not now$/],
  ])('a load that hangs ends with %s, and the question stays open', async (_what, options, message) => {
    const { load, checkpoint, executor } = await paused();
    load.mockReturnValueOnce(NEVER);
    await expect(executor.resume(checkpoint, 'maya', options())).rejects.toThrow(message);
    load.mockReset().mockReturnValue(child('returns'));
    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!' });
  });

  it('a cancel during one load stops the resume before the next loader is asked', async () => {
    const cancel = new AbortController();
    const inner = vi.fn(() => child('returns'));
    const nest = () => flowChart('Mid', noop, 'mid').addLazySubFlowChartNext('inner', inner, 'Inner').build();
    const chart = flowChart('A', noop, 'a')
      .addLazySubFlowChartNext('lz', () => outer(), 'Lazy')
      .build();
    const outer = vi.fn(nest);
    const { checkpoint, executor } = await paused(() => chart);
    inner.mockClear();
    outer.mockImplementationOnce(() => {
      cancel.abort(new Error('not now'));
      return nest();
    });
    await expect(executor.resume(checkpoint, 'maya', { signal: cancel.signal })).rejects.toThrow(/^not now$/);
    expect(inner).not.toHaveBeenCalled();
  });

  it.each<[string, (cancel: () => void) => void, number, RegExp]>([
    [
      'blocks the program past the time limit',
      () => {
        const until = Date.now() + 40;
        while (Date.now() < until) noop();
      },
      15,
      /^Execution timed out after 15ms$/,
    ],
    ['cancels the resume itself', (cancel) => cancel(), 60_000, /^not now$/],
  ])('a load that %s: the run does not start, and the question stays open', async (_what, work, timeoutMs, message) => {
    const { load, checkpoint, executor } = await paused();
    const cancel = new AbortController();
    const heard = vi.fn();
    executor.attachFlowRecorder({ id: 'heard', onResume: heard, onRunStart: heard, onRunFailed: heard });
    load.mockImplementationOnce(() => {
      work(() => cancel.abort(new Error('not now')));
      return child('returns');
    });
    const resumed = executor.resume(checkpoint, 'maya', { signal: cancel.signal, timeoutMs });
    await expect(resumed).rejects.toThrow(message);
    expect(heard).not.toHaveBeenCalled();
    if (mode === 'same') expect(executor.getCheckpoint()).toBe(checkpoint);
    expect(executor.isPaused()).toBe(mode === 'same');
    expect(await answered(executor, checkpoint)).toMatchObject({ who: 'Who? maya!' });
  });

  it('the time limit counts from the call: the load is part of it', async () => {
    const chart = (work: () => Promise<void>) =>
      flowChart('In', noop, 'in')
        .addPausableFunction('Ask', { execute: () => 'q', resume: work }, 'ask')
        .build();
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const { load, checkpoint, executor } = await paused((lazy) =>
      flowChart('A', noop, 'a').addLazySubFlowChartNext('lz', lazy, 'Lazy').build(),
    );
    load.mockImplementationOnce(async () => {
      await wait(60);
      return chart(() => wait(60));
    });
    await expect(executor.resume(checkpoint, 'maya', { timeoutMs: 100 })).rejects.toThrow(
      'Execution timed out after 100ms',
    );
  });

  it('a checkpoint edited while the chart loads does not reach the resume', async () => {
    const { load, checkpoint, executor } = await paused();
    const edited = structuredClone(checkpoint);
    let open: (chart: FlowChart) => void = noop;
    load.mockReturnValueOnce(new Promise<FlowChart>((resolve) => (open = resolve)));
    const resumed = executor.resume(edited, 'maya');
    edited.sharedState.who = 'edited';
    (edited.subflowStates.lz as S).before = 'edited';
    edited.subflowPath.length = 0;
    open(child('returns'));
    await resumed;
    expect(executor.getSnapshot().sharedState).toMatchObject({ who: 'Who? maya!', end: 'Who? maya! end' });
  });

  it('nor does an edit of the way to the question, when a second chart is still to load', async () => {
    const { load, checkpoint, executor } = await paused((lazy) =>
      flowChart('A', noop, 'a')
        .addLazySubFlowChartNext(
          'out',
          async () => flowChart('Mid', noop, 'mid').addLazySubFlowChartNext('lz', lazy, 'Inner', gives('who')).build(),
          'Outer',
          { outputMapper: (out: S) => ({ who: out.who }) },
        )
        .build(),
    );
    const edited = structuredClone(checkpoint);
    load.mockClear();
    const resumed = executor.resume(edited, 'maya');
    edited.subflowPath.length = 0;
    await resumed;
    expect(load).toHaveBeenCalledTimes(1);
    expect(executor.getSnapshot().sharedState.who).toBe('Who? maya!');
  });

  it('leaves nothing on the signal of the caller, whom the load and the run both listened to', async () => {
    const { checkpoint, executor } = await paused();
    const { signal } = new AbortController();
    const listened = vi.spyOn(signal, 'addEventListener');
    await executor.resume(checkpoint, 'maya', { signal, timeoutMs: 60_000 });
    expect(listened).toHaveBeenCalled();
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it('no other run starts on the executor while the chart loads', async () => {
    const { load, checkpoint, executor } = await paused();
    let open: (chart: FlowChart) => void = noop;
    load.mockReturnValueOnce(new Promise<FlowChart>((resolve) => (open = resolve)));
    const resumed = executor.resume(checkpoint, 'maya');
    await expect(executor.run()).rejects.toThrow();
    open(child('returns'));
    await resumed;
    expect(executor.getSnapshot().sharedState).toMatchObject({ who: 'Who? maya!' });
  });
});

it('two resumes of one chart at once each use the chart that their own load gave', async () => {
  let made = 0;
  const load = async () => {
    const mine = ++made;
    return flowChart('In', noop, 'in')
      .addPausableFunction(
        'Ask',
        {
          execute: () => 'q',
          resume: (s: S) => {
            s.answer = mine;
          },
        },
        'ask',
      )
      .build();
  };
  const chart = flowChart('A', noop, 'a').addLazySubFlowChartNext('lz', load, 'Lazy', gives('who')).build();
  const first = new FlowChartExecutor(chart);
  await first.run();
  const checkpoint = first.getCheckpoint()!;
  const executors = [new FlowChartExecutor(chart), new FlowChartExecutor(chart)];
  await Promise.all(executors.map((executor) => executor.resume(structuredClone(checkpoint), 'maya')));
  expect(executors.map((executor) => executor.getSnapshot().sharedState.who)).toEqual([2, 3]);
  expect(chart.subflows ?? {}).toEqual({});
});

it('a lazy chart inside a sub-flow that runs again is loaded again, as in a run', async () => {
  const load = vi.fn<Load>(() => child(load.mock.calls.length > 2 ? 'never' : 'returns'));
  const inside = flowChart('Mid', noop, 'mid')
    .addLazySubFlowChartNext('lz', load, 'Lazy', {
      outputMapper: (out: S) => ({ answer: out.answer }),
    })
    .build();
  let passes = 0;
  const chart = flowChart('A', noop, 'a')
    .addSubFlowChartNext('m', inside, 'Mount', gives('who'))
    .addDeciderFunction('Again?', () => (++passes < 2 ? 'more' : 'stop'), 'again')
    .addFunctionBranch('more', 'More', noop, undefined, { loopTo: 'a' })
    .addFunctionBranch('stop', 'Stop', noop)
    .end()
    .build();
  const executor = new FlowChartExecutor(chart);
  await executor.run();
  await executor.resume(executor.getCheckpoint()!, 'maya');
  expect(executor.isPaused()).toBe(false);
  expect(passes).toBe(2);
  // The run, the resume's plan, and the second pass.
  expect(load).toHaveBeenCalledTimes(3);
});

it('a resume with no lazy chart on its way starts within the call: the order of its events does not move', async () => {
  const executor = new FlowChartExecutor(child('returns'));
  await executor.run();
  const onResume = vi.fn();
  executor.attachFlowRecorder({ id: 'r', onResume });
  const resumed = executor.resume(executor.getCheckpoint()!, 'maya');
  expect(onResume).toHaveBeenCalledTimes(1);
  await resumed;
});
