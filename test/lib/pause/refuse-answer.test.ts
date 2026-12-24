/**
 * `refuseAnswer(error)` — a step does not accept the answer it was given.
 *
 * A step that throws in a branch is a failed branch: the run goes on, and the question is closed. That is right for a
 * payment that failed. An answer that was not accepted must leave the question open. So `resume()` rejects with the
 * step's own error wherever the step is, nothing after it runs, no other question is asked, and the checkpoint the
 * caller holds can be answered again.
 *
 * Every nesting of forks, selectors and deciders is covered by resume-in-branch.property.test.ts (its `refused`).
 *
 * Test type: scenario (both resume modes), boundary, security.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from '../../../src/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;

class WrongPerson extends Error {}

const accept = (id: string, answer: string): string =>
  answer === id ? answer : refuseAnswer(new WrongPerson(`${answer} may not answer ${id}`));

/** The two ways a step gets an answer. `id` is the only answer it accepts. */
const ASKS = {
  'a resume handler': (id: string) => ({
    execute: () => ({ reason: id }),
    resume: (s: S, answer: string) => {
      s.by = accept(id, answer);
    },
  }),
  'interrupt()': (id: string) => (s: S) => {
    s.by = accept(id, interrupt<string>(s as never, { reason: id }));
  },
  // Any other failure in there would reject with an `UnknownEffectError`: the outside system may have been changed.
  'a call to an outside system': (id: string) => async (s: S) => {
    const answer = interrupt<string>(s as never, { reason: id });
    const effect = { touches: 'bank', idempotencyKey: id };
    s.by = await s.$call('bank', () => accept(id, answer), { attempts: 3 }, effect);
  },
};
type Way = keyof typeof ASKS;
const WAYS = Object.keys(ASKS) as Way[];

const keep = { catchError: { into: 'failure' } };
const start = () => flowChart<S>('In', () => undefined, 'in') as any;
/** A chart whose one step asks. */
const child = (way: Way, id: string, also = (chart: any) => chart): FlowChart =>
  also(flowChart<S>('Ask', ASKS[way](id) as never, `ask-${id}`)).build();
const mounted = (way: Way, id: string, options: object = {}, also?: (chart: any) => any) =>
  [id, child(way, id, also), id, { outputMapper: (out: S) => ({ [id]: out.by }), ...options }] as const;
const last = (b: any): FlowChart =>
  b
    .addFunction(
      'After',
      (s: S) => {
        s.after = [s.a, s.b, s.failure?.message].filter(Boolean).join(' and ');
      },
      'after',
    )
    .build();

const PLACES: Record<string, (way: Way) => FlowChart> = {
  'in a row': (way) => last(start().addSubFlowChartNext(...mounted(way, 'a'))),
  'on a mount with catchError': (way) => last(start().addSubFlowChartNext(...mounted(way, 'a', keep))),
  "in a decider's branch": (way) =>
    last(
      start()
        .addDeciderFunction('Route', () => 'a', 'route')
        .addSubFlowChartBranch(...mounted(way, 'a'))
        .addFunctionBranch('none', 'None', () => undefined)
        .end(),
    ),
  'beside another question': (way) =>
    last(
      start()
        .addSubFlowChart(...mounted(way, 'a'))
        .addSubFlowChart(...mounted(way, 'b')),
    ),
  'beside another question, with catchError': (way) =>
    last(
      start()
        .addSubFlowChart(...mounted(way, 'a', keep))
        .addSubFlowChart(...mounted(way, 'b', keep)),
    ),
  'beside another question, in a step that touches an outside system': (way) => {
    const touches = (id: string) => (chart: any) => chart.touches('bank', { idempotencyKey: () => id });
    return last(
      start()
        .addSubFlowChart(...mounted(way, 'a', {}, touches('a')))
        .addSubFlowChart(...mounted(way, 'b', {}, touches('b'))),
    );
  },
  'in a chart mounted in a branch': (way) => {
    const inner = start()
      .addSubFlowChart(...mounted(way, 'a'))
      .addSubFlowChart(...mounted(way, 'b'))
      .addFunction('Both', () => undefined, 'both')
      .build();
    return last(
      start()
        .addSubFlowChart('outer', inner, 'Outer', { outputMapper: (out: S) => ({ a: out.a, b: out.b }) })
        .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
    );
  },
};

const isPaused = (result: any) => result?.paused === true;

/** The run up to its first question, and a way to answer a stop: on the same executor, or on a new one from JSON. */
async function open(chart: FlowChart, mode: ResumeMode) {
  const errors: unknown[] = [];
  const reasons: string[] = [];
  const executorOf = () => {
    const executor = new FlowChartExecutor(chart);
    executor.attachFlowRecorder({
      id: 'errors',
      onError: (event) => {
        errors.push(event.message);
      },
      onAttempt: (event) => {
        reasons.push(event.record.reason);
      },
    });
    return executor;
  };
  let executor = executorOf();
  expect(isPaused(await executor.run())).toBe(true);
  return {
    errors,
    reasons,
    stop: () => executor.getCheckpoint()!,
    state: () => executor.getSnapshot().sharedState as S,
    failedAt: () => executor.getFailureContext()?.stage?.runtimeStageId.replace(/#.*/, ''),
    answer: (stop: FlowchartCheckpoint, answer: string) => {
      if (mode === 'cross') executor = executorOf();
      return executor.resume(mode === 'cross' ? JSON.parse(JSON.stringify(stop)) : stop, answer);
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return () => vi.restoreAllMocks();
});

describe.each(['same', 'cross'] as const)('refuseAnswer: %s', (mode) => {
  describe.each(WAYS)('%s', (way) => {
    it.each(Object.keys(PLACES))('%s: resume() rejects, and the same stop can be answered again', async (place) => {
      const run = await open(PLACES[place](way), mode);
      let result: any = { paused: true };
      while (isPaused(result)) {
        const stop = run.stop();
        const { reason } = stop.pauseData as { reason: string };
        for (const wrong of ['eve', 'mallory']) {
          await expect(run.answer(stop, wrong)).rejects.toThrow(new WrongPerson(`${wrong} may not answer ${reason}`));
          expect(run.state()).not.toHaveProperty('after');
          expect(run.state()).not.toHaveProperty('failure');
          expect(run.failedAt()).toMatch(new RegExp(`(^|/)ask-${reason}$`));
        }
        result = await run.answer(stop, reason);
      }
      expect(run.state().after).toBe(place.startsWith('beside') || place.includes('chart') ? 'a and b' : 'a');
      // Each refusal is told once.
      expect(run.errors).toHaveLength(run.state().after === 'a' ? 2 : 4);
    });
  });

  it("a later step of the resumed run refuses too: the answer it checks may be the earlier step's", async () => {
    const asked = flowChart<S>('Ask', ASKS['interrupt()']('a') as never, 'ask')
      .addFunction('Check', () => refuseAnswer(new WrongPerson('checked later')), 'check')
      .build();
    const chart = last(
      start()
        .addSubFlowChart('a', asked, 'A')
        .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
    );
    const run = await open(chart, mode);
    await expect(run.answer(run.stop(), 'a')).rejects.toThrow('checked later');
    expect(run.state()).not.toHaveProperty('after');
  });

  it('is not retried: another attempt would be given the same answer', async () => {
    const retryOn = vi.fn(() => true);
    let attempts = 0;
    const chart = flowChart<S>(
      'Ask',
      (s) => {
        const answer = interrupt<string>(s, { reason: 'a' });
        attempts += 1;
        accept('a', answer);
      },
      'ask',
      { retry: { attempts: 3, retryOn } },
    ).build();
    const run = await open(chart, mode);
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(WrongPerson);
    expect(attempts).toBe(1);
    expect(retryOn).not.toHaveBeenCalled();
    expect(run.reasons).toEqual(['paused', 'refused']);
  });
});

it('any other error a step throws after its answer is still a failed branch', async () => {
  const pays = flowChart<S>(
    'Ask',
    { execute: () => 'a', resume: () => Promise.reject(new Error('no')) } as never,
    'ask',
  );
  const chart = last(
    start()
      .addSubFlowChart('a', pays.build(), 'A')
      .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
  );
  const run = await open(chart, 'same');
  await run.answer(run.stop(), 'a');
  expect(run.state()).toHaveProperty('after');
});

describe('in a run() there is no answer to refuse', () => {
  const error = new WrongPerson('nobody asked');
  const refuses = flowChart('Refuse', () => refuseAnswer(error), 'refuse').build();

  it('a branch that calls it is a failed branch, and catchError keeps it', async () => {
    const chart = last(start().addSubFlowChart('a', refuses, 'A').addSubFlowChart('b', refuses, 'B', keep));
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(executor.getSnapshot().sharedState).toMatchObject({ after: 'nobody asked' });
  });

  it('a step in a row fails the run with it', async () => {
    await expect(new FlowChartExecutor(refuses).run()).rejects.toBe(error);
  });

  it('and the same error object, thrown later by another run, is an ordinary one', async () => {
    const chart = last(
      start()
        .addSubFlowChart('a', refuses, 'A')
        .addSubFlowChart('b', flowChart('Throw', () => Promise.reject(error), 'throw').build(), 'B'),
    );
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(executor.getSnapshot().sharedState).toHaveProperty('after');
  });
});

it.each(['Not the right person', undefined, null, 42])(
  '%j given from plain JavaScript becomes an error, so the question stays open',
  async (given) => {
    const ask = { execute: () => 'a', resume: () => refuseAnswer(given as never) };
    const chart = last(
      start()
        .addSubFlowChart('a', flowChart('Ask', ask as never, 'ask').build(), 'A')
        .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
    );
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(new Error(String(given)));
  },
);

it('a frozen error is refused as it is', async () => {
  const error = Object.freeze(new Error('frozen'));
  const chart = flowChart('Ask', { execute: () => 'a', resume: () => refuseAnswer(error) } as never, 'ask').build();
  const run = await open(chart, 'same');
  await expect(run.answer(run.stop(), 'eve')).rejects.toBe(error);
});

it("the package's two builds in one process know each other's refusals", async () => {
  vi.resetModules();
  const other = await import('../../../src/index.js');
  expect(other.refuseAnswer).not.toBe(refuseAnswer);
  const ask = { execute: () => 'a', resume: () => other.refuseAnswer(new WrongPerson('from the other build')) };
  const chart = last(
    start()
      .addSubFlowChart('a', flowChart('Ask', ask as never, 'ask').build(), 'A')
      .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
  );
  const run = await open(chart, 'same');
  await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('from the other build');
});
