/**
 * `refuseAnswer(scope, error)` — a step does not accept the answer it was given.
 *
 * A step that throws in a branch is a failed branch: the run goes on, and the question is closed. That is right for a
 * payment that failed. An answer that was not accepted must leave the question open. So `resume()` rejects with the
 * step's own error wherever the step is, nothing after it runs, no other question is asked, and the checkpoint the
 * caller holds can be answered again. It ends the run as a cancellation does, so whoever catches the error on its way up
 * (the step, a rule of `decide()`, a retry loop) cannot let the run go on.
 *
 * Every nesting of forks, selectors and deciders is covered by resume-in-branch.property.test.ts (its `refused`).
 *
 * Test type: scenario (both resume modes), boundary, security.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ScopeFactory } from '../../../src/advanced.js';
import { registerScopeRuntime, ScopeFacade } from '../../../src/advanced.js';
import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import {
  decide,
  decideFromFacts,
  flowChart,
  FlowChartExecutor,
  interrupt,
  refuseAnswer,
  select,
} from '../../../src/index.js';
import type { ResumeMode } from './resume-real-chart-fixture.js';

type S = Record<string, any>;

class WrongPerson extends Error {}

const accept = (s: S, id: string, answer: string): string =>
  answer === id ? answer : refuseAnswer(s, new WrongPerson(`${answer} may not answer ${id}`));

/** The two ways a step gets an answer. `id` is the only answer it accepts. */
const ASKS = {
  'a resume handler': (id: string) => ({
    execute: () => ({ reason: id }),
    resume: (s: S, answer: string) => {
      s.by = accept(s, id, answer);
    },
  }),
  'interrupt()': (id: string) => (s: S) => {
    s.by = accept(s, id, interrupt<string>(s, { reason: id }));
  },
  // Any other failure in there would reject with an `UnknownEffectError`: the outside system may have been changed.
  'a call to an outside system': (id: string) => async (s: S) => {
    const answer = interrupt<string>(s, { reason: id });
    const effect = { touches: 'bank', idempotencyKey: id };
    s.by = await s.$call('bank', () => accept(s, id, answer), { attempts: 3 }, effect);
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
async function open(chart: FlowChart, mode: ResumeMode, options: object = {}) {
  const errors: unknown[] = [];
  const reasons: string[] = [];
  const asked: unknown[] = [];
  const ended: (string | undefined)[] = [];
  const executorOf = () => {
    const executor = new FlowChartExecutor(chart, options);
    executor.attachFlowRecorder({
      id: 'errors',
      onError: (event) => {
        errors.push(event.message);
      },
      onAttempt: (event) => {
        reasons.push(event.record.reason);
      },
      onRunFailed: (event) => {
        ended.push(event.structuredError?.message);
      },
    });
    // On both channels: the step tells it, and then the run.
    const told = (event: { pauseData?: unknown }) => {
      asked.push(event.pauseData);
    };
    executor.attachFlowRecorder({ id: 'asked by the run', onPause: told });
    executor.attachScopeRecorder({ id: 'asked by the step', onPause: told });
    return executor;
  };
  let executor = executorOf();
  expect(isPaused(await executor.run())).toBe(true);
  return {
    errors,
    reasons,
    /** Every question that anybody was told of, and forget them. */
    asked: () => asked.splice(0),
    ended: () => ended,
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
      .addFunction('Check', (s) => refuseAnswer(s, new WrongPerson('checked later')), 'check')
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

  // Graphs that are not in the chart as built: each is walked by a traverser of its own.
  const LATER: Record<string, (asked: any, inner: () => FlowChart) => any> = {
    'a chart loaded when it is reached': (asked, inner) =>
      asked.addLazySubFlowChartNext('later', async () => inner(), 'Later', { catchError: { into: 'kept' } }),
    'the chart of an item': (asked, inner) =>
      asked
        .addParallelForEach('Later', 'later', { maxBranches: 2, items: () => [1, 2], branch: inner, into: 'out' })
        .catchError({ into: 'kept' }),
    'a chart that a step returns': (asked, inner) =>
      asked.addFunction(
        'Later',
        () => ({ id: 'made', name: 'Made', isSubflowRoot: true, subflowId: 'made', subflowDef: inner() }),
        'later',
      ),
  };
  it.each(Object.keys(LATER))('a later step that refuses is in %s', async (place) => {
    const paid = vi.fn();
    const refused = new WrongPerson('no');
    const inner = () =>
      flowChart<S>(
        'Check',
        (s) => {
          try {
            refuseAnswer(s, refused);
          } catch {
            s.checked = true;
          }
        },
        'check',
      ).build();
    const asked = flowChart<S>('Ask', (s) => interrupt(s, 'who'), 'ask');
    const chart = LATER[place](asked, inner).addFunction('Pay', paid, 'pay').build();
    const first = new FlowChartExecutor(chart);
    await first.run();
    const second = mode === 'same' ? first : new FlowChartExecutor(chart);

    await expect(second.resume(first.getCheckpoint()!, 'eve')).rejects.toBe(refused);
    expect(paid).not.toHaveBeenCalled();
  });

  it('is not retried: another attempt would be given the same answer', async () => {
    const retryOn = vi.fn(() => true);
    let attempts = 0;
    const chart = flowChart<S>(
      'Ask',
      (s) => {
        const answer = interrupt<string>(s, { reason: 'a' });
        attempts += 1;
        accept(s, 'a', answer);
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

describe.each(['same', 'cross'] as const)('a refusal cannot get lost on its way: %s', (mode) => {
  const isMaya = (s: S, by: string) => by === 'maya' || refuseAnswer(s, new WrongPerson(`not ${by}`));
  const who = (s: S) => interrupt<string>(s, { reason: 'who?' });
  const pay = (b: any): FlowChart =>
    b
      .addFunction(
        'Pay',
        (s: S) => {
          s.paid = true;
        },
        'pay',
      )
      .build();
  const quiet = { execute: () => 'who?' };
  /** The step is a branch of a selector beside one that has nothing to ask. */
  const branch = (step: unknown) =>
    pay(
      start()
        .addSelectorFunction('Which', () => ['ask', 'idle'], 'which')
        [typeof step === 'function' ? 'addFunctionBranch' : 'addPausableFunctionBranch']('ask', 'Ask', step)
        .addFunctionBranch('idle', 'Idle', () => undefined)
        .end(),
    );
  const loop = (attempts: number, onStop: unknown, asksIn: 'attempt' | 'reconcile') =>
    pay(
      start().addRetryLoop('send', {
        touches: 'bank',
        idempotencyKey: () => 'k',
        retry: { attempts, backoffMs: 0 },
        ...(onStop !== undefined && { onStop }),
        attempt: (s: S) => {
          if (asksIn === 'reconcile') throw new Error('no answer from the bank');
          isMaya(s, who(s));
          return 'sent';
        },
        reconcile: (s: S) => {
          if (asksIn === 'reconcile') isMaya(s, who(s));
          return 'applied';
        },
      }),
    );
  const ruled = (rules: (s: S, by: string) => unknown, add: 'addDeciderFunction' | 'addSelectorFunction') =>
    pay(
      start()
        [add]('Rule', (s: S) => rules(s, who(s)), 'rule')
        .addFunctionBranch('yes', 'Yes', () => undefined)
        .addFunctionBranch('no', 'No', () => undefined)
        .end(),
    );
  const rule = (s: S, by: string) => [{ when: () => isMaya(s, by), then: 'yes' }];

  const SHAPES: Record<string, () => FlowChart> = {
    'the step catches it and goes on': () =>
      branch((s: S) => {
        const by = who(s);
        try {
          isMaya(s, by);
        } catch {
          s.by = 'nobody';
        }
      }),
    'the step catches it and asks again': () =>
      branch((s: S) => {
        let by = who(s);
        try {
          isMaya(s, by);
        } catch {
          by = interrupt<string>(s, { reason: 'who else?' });
        }
      }),
    'the step catches it and returns another question': () =>
      branch({
        ...quiet,
        resume: (s: S, by: string) => {
          try {
            isMaya(s, by);
          } catch {
            return 'who else?';
          }
        },
      }),
    'the step catches it and throws another error': () =>
      branch((s: S) => {
        const by = who(s);
        try {
          isMaya(s, by);
        } catch {
          throw new TypeError('wrapped');
        }
      }),
    'in a $call that the step catches': () =>
      branch(async (s: S) => {
        const by = who(s);
        await s.$call('people', () => isMaya(s, by), { attempts: 3 }).catch(() => undefined);
      }),
    'in a rule of decide()': () => ruled((s, by) => decide(s, rule(s, by), 'no'), 'addDeciderFunction'),
    'in a rule of select()': () => ruled((s, by) => select(s, rule(s, by)), 'addSelectorFunction'),
    'after a write that cannot be stored (a function)': () =>
      branch((s: S) => {
        const by = who(s);
        if (by !== 'maya') s.f = () => 1;
        isMaya(s, by);
      }),
    'after a write that cannot be stored (a response)': () =>
      branch({
        ...quiet,
        resume: (s: S, by: string) => {
          if (by !== 'maya') s.answer = new Response('no');
          isMaya(s, by);
        },
      }),
    'after such a write, on a step with catchError': () =>
      pay(
        start()
          .addPausableFunction(
            'Ask',
            {
              ...quiet,
              resume: (s: S, by: string) => {
                if (by !== 'maya') s.f = () => 1;
                isMaya(s, by);
              },
            },
            'ask',
          )
          .catchError({ into: 'failure' }),
      ),
    'in the items of a per-item step': () =>
      pay(
        start()
          .addFunction(
            'Ask',
            (s: S) => {
              s.by = who(s);
            },
            'ask',
          )
          .addParallelForEach('Each', 'each', {
            items: (s: S) => {
              try {
                isMaya(s, s.by);
              } catch {
                // It goes on with no items.
              }
              return [];
            },
            branch: () => flowChart('Item', () => undefined, 'item').build(),
            maxBranches: 2,
            into: 'results',
          }),
      ),
  };
  for (const attempts of [1, 3]) {
    for (const onStop of [undefined, 'continue']) {
      for (const asksIn of ['attempt', 'reconcile'] as const) {
        const name = `in \`${asksIn}\` of a retry loop: ${attempts} attempt(s), onStop ${onStop}`;
        SHAPES[name] = () => loop(attempts, onStop, asksIn);
      }
    }
  }

  it.each(Object.keys(SHAPES))('%s', async (name) => {
    const run = await open(SHAPES[name](), mode);
    const stop = run.stop();
    for (const wrong of ['eve', 'mallory']) {
      await expect(run.answer(stop, wrong)).rejects.toThrow(new WrongPerson(`not ${wrong}`));
      expect(run.state()).not.toHaveProperty('paid');
      expect(run.failedAt()).toBeDefined();
      expect(run.ended().at(-1)).toBe(`not ${wrong}`);
    }
    expect(isPaused(await run.answer(stop, 'maya'))).toBe(false);
    expect(run.state().paid).toBe(true);
  });
});

describe('what a refusal stops', () => {
  const beside = (ask: unknown, other: FlowChart, options: object = {}) =>
    last(
      start()
        .addPausableFunction('First', { execute: () => 'first', resume: () => undefined }, 'first')
        .addSubFlowChart('a', flowChart('Ask', ask as never, 'ask').build(), 'A', options)
        .addSubFlowChart('b', other, 'B'),
    );

  it('a step that runs beside it finishes, and the one after that does not start', async () => {
    const ran: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const other = flowChart(
      'One',
      () =>
        held.then(() => {
          ran.push('one');
        }),
      'one',
    )
      .addFunction(
        'Two',
        () => {
          ran.push('two');
        },
        'two',
      )
      .build();
    const refuses = async (s: S) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      setTimeout(release, 5);
      refuseAnswer(s, new WrongPerson('no'));
    };
    const run = await open(beside(refuses, other), 'same');
    await expect(run.answer(run.stop(), 'x')).rejects.toThrow('no');
    expect(ran).toEqual(['one']);
  });

  it('a refusal that comes after its time limit still counts while the run goes on', async () => {
    let refuse!: () => void;
    const slow = (s: S) =>
      new Promise<void>((_resolve, reject) => {
        refuse = () => {
          try {
            refuseAnswer(s, new WrongPerson('too late, but no'));
          } catch (error) {
            reject(error);
          }
        };
      });
    const other = flowChart('Wait', () => new Promise<void>((resolve) => setTimeout(resolve, 30)), 'wait')
      .addFunction('Tell', () => refuse(), 'tell')
      .build();
    const chart = last(
      start()
        .addPausableFunction('First', { execute: () => 'first', resume: () => undefined }, 'first')
        .addSubFlowChart('a', flowChart('Slow', slow, 'slow', { retry: { attempts: 1, timeoutMs: 5 } }).build(), 'A')
        .addSubFlowChart('b', other, 'B'),
    );
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'x')).rejects.toThrow('too late, but no');
    expect(run.state()).not.toHaveProperty('after');
  });

  it('a question of a step that runs beside it: nobody is told of it, and the step does not try again', async () => {
    const waits = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const refuses = async (s: S) => {
      await waits(1);
      refuseAnswer(s, new WrongPerson('no'));
    };
    let tries = 0;
    const asks: Record<string, unknown> = {
      'interrupt()': async (s: S) => {
        tries += 1;
        await waits(10);
        interrupt(s, { reason: 'late?' });
      },
      'a returned question': {
        execute: async () => {
          tries += 1;
          await waits(10);
          return 'late?';
        },
        resume: () => undefined,
      },
    };
    for (const [way, fn] of Object.entries(asks)) {
      tries = 0;
      const other = flowChart('Late', fn as never, 'late', { retry: { attempts: 3 } }).build();
      const run = await open(beside(refuses, other), 'same');
      expect(run.asked()).toEqual(['first', 'first']);
      await expect(run.answer(run.stop(), 'x'), way).rejects.toThrow(new WrongPerson('no'));
      expect([run.asked(), tries], way).toEqual([[], 1]);
      expect(run.errors.join(), way).toContain("stage 'b/late' asked a question after another step had refused");
      expect(run.failedAt(), way).toBe('a/ask');
    }
  });

  it('a question that already waits: it is not asked again', async () => {
    const waits = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const a = (flowChart('AskA', { execute: () => 'A?', resume: () => undefined } as never, 'ask-a') as any)
      // Its time limit has passed when it refuses, and `catchError` lets the branch go on.
      .addFunction(
        'Check',
        async (s: S) => {
          await waits(20);
          refuseAnswer(s, new WrongPerson('no'));
        },
        'check',
      )
      .retry({ attempts: 1, timeoutMs: 5 })
      .catchError({ into: 'late' })
      .addFunction('Last', () => waits(40).then(() => undefined), 'last')
      .build();
    const b = flowChart('AskB', { execute: () => 'B?', resume: () => undefined } as never, 'ask-b').build();
    const run = await open(last(start().addSubFlowChart('a', a, 'A').addSubFlowChart('b', b, 'B')), 'same');
    run.asked();
    await expect(run.answer(run.stop(), 'x')).rejects.toThrow(new WrongPerson('no'));
    expect(run.asked()).toEqual([]);
  });

  it('the next step of another branch: the failure is still that of the step that refused', async () => {
    const other = flowChart('One', () => new Promise<void>((resolve) => setTimeout(resolve, 5)), 'one')
      .addFunction('Two', () => undefined, 'two')
      .build();
    const chart = last(
      start()
        .addPausableFunction('First', { execute: () => 'first', resume: () => undefined }, 'first')
        .addSubFlowChart('b', other, 'B')
        .addSubFlowChart(
          'a',
          flowChart('Ask', ((s: S) => refuseAnswer(s, new WrongPerson('no'))) as never, 'ask').build(),
          'A',
        ),
    );
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'x')).rejects.toThrow(new WrongPerson('no'));
    expect(run.failedAt()).toBe('a/ask');
  });

  it('and also when nothing is left to run after it', async () => {
    let refuse!: () => void;
    const chart = flowChart<S>('Ask', { execute: () => 'a', resume: () => undefined }, 'ask')
      .addFunction(
        'Slow',
        (s) => {
          refuse = () => refuseAnswer(s, new WrongPerson('too late, but no'));
          return new Promise<void>(() => undefined);
        },
        'slow',
      )
      .retry({ attempts: 1, timeoutMs: 5 })
      .catchError({ into: 'kept' })
      // The last step of the run. It does not fail itself.
      .addFunction('Last', () => expect(refuse).toThrow('too late, but no'), 'last')
      .build();
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'x')).rejects.toThrow('too late, but no');
  });

  it('a question that the step asks after it: nobody is told of it, and the record says why the step ended', async () => {
    const chart = flowChart<S>(
      'Ask',
      (s) => {
        try {
          accept(s, 'a', interrupt<string>(s, { id: 'first' }));
        } catch (error) {
          if (error instanceof WrongPerson) interrupt(s, { id: 'second' });
          throw error;
        }
      },
      'ask',
      { retry: { attempts: 3 } },
    ).build();
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    const told: string[] = [];
    executor.attachCombinedRecorder({
      id: 'told',
      onPause: () => {
        told.push('pause');
      },
      onError: () => {
        told.push('error');
      },
      onAttempt: ({ record }: any) => {
        told.push(record.reason);
      },
    });

    await expect(executor.resume(executor.getCheckpoint()!, 'eve')).rejects.toThrow(WrongPerson);
    expect(told).toEqual(['refused', 'error']);
  });

  it('another try of the $call it came from', async () => {
    const asked = vi.fn((s: S) => refuseAnswer(s, new WrongPerson('no')));
    const chart = flowChart<S>(
      'Ask',
      { execute: () => 'a', resume: (s) => s.$call('people', () => asked(s), { attempts: 3 }) },
      'ask',
    ).build();
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('no');
    expect(asked).toHaveBeenCalledTimes(1);
    expect(run.reasons).toContain('refused');
  });

  it('a step that refuses twice fails with what it said first', async () => {
    const chart = flowChart<S>(
      'Ask',
      {
        execute: () => 'a',
        resume: (s) => {
          try {
            refuseAnswer(s, new WrongPerson('first'));
          } catch {
            refuseAnswer(s, new WrongPerson('second'));
          }
        },
      },
      'ask',
    ).build();
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('first');
    expect(run.errors).toEqual(['Error: first']);
  });

  it('a step whose earlier attempt refused does not try again', async () => {
    let attempts = 0;
    const ask = flowChart<S>(
      'Ask',
      async (s) => {
        interrupt(s, { reason: 'a' });
        attempts += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        refuseAnswer(s, new WrongPerson('no'));
      },
      'ask',
      { retry: { attempts: 3, timeoutMs: 5, backoffMs: 60 } },
    ).build();
    const run = await open(ask, 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('no');
    expect(attempts).toBe(1);
  });

  it('two runs that refuse with one and the same error object do not disturb each other', async () => {
    const shared = new WrongPerson('shared');
    const ask = { execute: () => 'a', resume: (s: S) => refuseAnswer(s, shared) };
    const chart = last(
      start()
        .addSubFlowChart('a', flowChart('Ask', ask as never, 'ask').build(), 'A')
        .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
    );
    const throws = last(
      start()
        .addSubFlowChart('a', flowChart('Throw', () => Promise.reject(shared), 'throw').build(), 'A')
        .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
    );
    const runs = [await open(chart, 'same'), await open(chart, 'same')];
    const ordinary = new FlowChartExecutor(throws);
    const [one, two, three] = await Promise.allSettled([
      runs[0].answer(runs[0].stop(), 'x'),
      runs[1].answer(runs[1].stop(), 'x'),
      ordinary.run(),
    ]);
    expect([one, two]).toEqual([
      { status: 'rejected', reason: shared },
      { status: 'rejected', reason: shared },
    ]);
    expect(three.status).toBe('fulfilled');
    expect(ordinary.getSnapshot().sharedState).toHaveProperty('after');
  });

  it('with a sink, the record is closed as failed, with that error', async () => {
    const closings: any[] = [];
    const nothing = () => undefined;
    const sink = {
      opened: nothing,
      commit: nothing,
      note: nothing,
      closed: (entry: any) => {
        closings.push(entry);
      },
    };
    const chart = last(
      start().addSubFlowChart('a', child('interrupt()', 'a'), 'A').addSubFlowChart('b', child('interrupt()', 'b'), 'B'),
    );
    const executor = new FlowChartExecutor(chart, { sink } as never);
    await executor.run();
    await expect(executor.resume(executor.getCheckpoint()!, 'eve')).rejects.toThrow('eve may not answer a');
    expect(JSON.stringify(closings.at(-1))).toMatch(/"failed".*eve may not answer a/);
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

describe('in a run() there is no answer to refuse: the error is an ordinary one', () => {
  const error = new WrongPerson('nobody asked');
  const refuses = flowChart('Refuse', (s) => refuseAnswer(s, error), 'refuse').build();

  it('a branch that calls it is a failed branch, and catchError keeps it', async () => {
    const chart = last(start().addSubFlowChart('a', refuses, 'A').addSubFlowChart('b', refuses, 'B', keep));
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    expect(executor.getSnapshot().sharedState).toMatchObject({ after: 'nobody asked' });
  });

  it('a step in a row fails the run with it', async () => {
    await expect(new FlowChartExecutor(refuses).run()).rejects.toBe(error);
  });

  it('a retry, a $call and the items of a per-item step treat it as one', async () => {
    let tries = 0;
    let calls = 0;
    const chart = start()
      .addFunction(
        'Retry',
        (s: S) => {
          if (++tries < 3) refuseAnswer(s, error);
        },
        'retry',
      )
      .retry({ attempts: 3 })
      .addFunction(
        'Call',
        (s: S) =>
          s.$call(
            'people',
            () => {
              if (++calls < 3) refuseAnswer(s, error);
            },
            { attempts: 3 },
          ),
        'call',
      )
      .addParallelForEach('Each', 'each', {
        items: (s: S) => refuseAnswer(s, error),
        branch: () => refuses,
        maxBranches: 1,
        into: 'results',
      })
      .catchError({ into: 'failure' });
    const executor = new FlowChartExecutor(last(chart));
    await executor.run();
    expect([tries, calls]).toEqual([3, 3]);
    expect(executor.getSnapshot().sharedState).toMatchObject({ after: 'nobody asked' });
  });
});

/** The chart in a branch, beside another one: a failure there is kept, and the run goes on. */
const withIdle = (chart: FlowChart, options: object = {}) =>
  last(
    start()
      .addSubFlowChart('a', chart, 'A', options)
      .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
  );

describe('any view of its scope speaks for a step', () => {
  const view = (s: S, target: any = s.$toRaw()): S =>
    registerScopeRuntime(new Proxy(s, {}), { target, handlesAssignments: true });
  /** The scope of `docs/guides/scope.md`: an object of the app over a facade. */
  const own =
    (portOf: (facade: ScopeFacade) => object): ScopeFactory =>
    (context, name, input, env) => {
      const facade = new ScopeFacade(context, name, input, env);
      const scope = { facade, refuse: (error: Error) => refuseAnswer(facade, error) };
      return registerScopeRuntime(scope, { target: portOf(facade), handlesAssignments: true }) as never;
    };

  it.each<[string, (s: S, error: Error) => unknown, ScopeFactory?]>([
    ['$toRaw()', (s, error) => refuseAnswer(s.$toRaw(), error)],
    ['a view that the app registered', (s, error) => refuseAnswer(view(s), error)],
    ['a view of such a view', (s, error) => refuseAnswer(view(view(s), view(s)), error)],
    ['a method of a custom scope', (s, error) => s.refuse(error), own((facade) => facade)],
    ['the facade of a scope with a port of its own', (s, error) => refuseAnswer(s.facade, error), own(() => ({}))],
  ])('%s', async (_name, refuse, scopeFactory) => {
    const error = new WrongPerson('no');
    const ask = { execute: () => 'a', resume: (s: S) => refuse(s, error) };
    // Not a mounted chart: that runs its steps with scopes of the library.
    const chart = last(
      start()
        .addSelectorFunction('Who', () => ['ask', 'idle'], 'who')
        .addPausableFunctionBranch('ask', 'Ask', ask)
        .addFunctionBranch('idle', 'Idle', () => undefined)
        .end(),
    );
    for (const mode of ['same', 'cross'] as const) {
      const run = await open(chart, mode, scopeFactory && { scopeFactory });
      await expect(run.answer(run.stop(), 'eve')).rejects.toBe(error);
      expect(run.failedAt()).toBe('ask');
    }
  });

  it('in a run() too the error is then an ordinary one', async () => {
    const asks = (s: S) => refuseAnswer(s.$toRaw(), new WrongPerson('nobody asked'));
    const executor = new FlowChartExecutor(withIdle(flowChart('Ask', asks as never, 'ask').build()));
    await executor.run();
    expect(executor.getSnapshot().sharedState).toHaveProperty('after');
  });
});

describe('a refusal ends its own run only, also when an app gives all its scopes one port', () => {
  const PORT = {};
  const overPort = (): S => registerScopeRuntime({}, { target: PORT, handlesAssignments: true });
  const scopeFactory: ScopeFactory = overPort as never;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  /** Eve's answer is refused while the step still works on every other one. */
  const paused = async (refuseWith: (s: S) => S = (s) => s) => {
    const ask = {
      execute: () => 'a',
      resume: async (s: S, by: unknown) => {
        if (by !== 'eve') return wait(40);
        await wait(10);
        refuseAnswer(refuseWith(s), new WrongPerson('eve'));
      },
    };
    const executor = new FlowChartExecutor(flowChart('Ask', ask as never, 'ask').build(), { scopeFactory });
    await executor.run();
    return (by: string) => executor.resume(executor.getCheckpoint()!, by);
  };

  it.each<[string, (s: S) => S]>([
    ['its own scope', (s) => s],
    ['another scope over that port, which speaks for no step', overPort],
  ])('several resumes at once, one refused with %s: only that one rejects', async (_name, refuseWith) => {
    const [maya, eve, noor] = await Promise.all([paused(), paused(refuseWith), paused()]);
    // One starts before hers and one after: neither the first nor the last to start may stand for another.
    const [before, refused, after] = await Promise.allSettled([maya('maya'), eve('eve'), noor('noor')]);
    expect(refused).toMatchObject({ status: 'rejected', reason: new WrongPerson('eve') });
    expect([before.status, after.status]).toEqual(['fulfilled', 'fulfilled']);
  });

  it('a run() beside a resume(): it has no answer to refuse, and gets its own error', async () => {
    const error = new WrongPerson('nobody asked');
    const check = async (s: S) => {
      await wait(10);
      refuseAnswer(s, error);
    };
    const run = new FlowChartExecutor(flowChart('Check', check as never, 'check').build(), { scopeFactory });
    const maya = await paused();
    const [resumed, own] = await Promise.allSettled([maya('maya'), run.run()]);
    expect(own).toEqual({ status: 'rejected', reason: error });
    expect(resumed.status).toBe('fulfilled');
  });
});

describe('a call that names no step ends the run: kept, the mistake would let it go past the question', () => {
  const noStep = /refuseAnswer\(scope, error\): the first argument is not the scope of a step/;

  it.each<[string, (s: S) => unknown]>([
    ['the error alone', () => (refuseAnswer as any)(new WrongPerson('no'))],
    ['nothing', () => (refuseAnswer as any)()],
    ['a value of the state', (s) => refuseAnswer(s.order, new WrongPerson('no'))],
    ['an object made from the scope', (s) => refuseAnswer(Object.create(s), new WrongPerson('no'))],
  ])('%s', async (_name, call) => {
    const ask = {
      execute: (s: S) => {
        s.order = { id: 1 };
        return 'a';
      },
      resume: call,
    };
    const run = await open(withIdle(flowChart('Ask', ask as never, 'ask').build()), 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(noStep);
    expect(run.state()).not.toHaveProperty('after');
  });

  const no = new WrongPerson('no');
  it.each<[string, (s: S) => unknown]>([
    ['decide()', (s) => decide(s, [{ when: (x: S) => refuseAnswer(x.order, no), then: 'yes' }], 'no')],
    ['select()', (s) => select(s, [{ when: (x: S) => refuseAnswer(x.order, no), then: 'yes' }])],
    [
      'decideFromFacts(), given its facts',
      () => decideFromFacts([{ when: (facts: object) => refuseAnswer(facts, no), then: 'yes' }], { by: 'eve' }, 'no'),
    ],
  ])('in a rule of %s, which takes any other error for "no match"', async (_name, call) => {
    const ask = {
      execute: (s: S) => {
        s.order = { id: 1 };
        return 'a';
      },
      resume: (s: S) => {
        call(s);
      },
    };
    const run = await open(withIdle(flowChart('Ask', ask as never, 'ask').build()), 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(noStep);
    expect(run.state()).not.toHaveProperty('after');
  });

  it('in an attempt of a retry loop, which goes on after any other error', async () => {
    let calls = 0;
    const chart = (flowChart('Ask', { execute: () => 'a', resume: () => undefined } as never, 'ask') as any)
      .addRetryLoop('send', {
        touches: 'bank',
        idempotencyKey: () => 'k',
        retry: { attempts: 3, backoffMs: 0 },
        reconcile: () => 'none',
        onStop: 'continue',
        attempt: (_s: S, context: object) => {
          calls += 1;
          refuseAnswer(context, no);
        },
      })
      .build();
    const run = await open(withIdle(chart), 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(noStep);
    expect([calls, run.state().after]).toEqual([1, undefined]);
  });

  it('with a scope from before the pause: of the run(), and of an earlier resume', async () => {
    let kept: S | undefined;
    const asks = (question: string, before: boolean) => ({
      execute: (s: S) => {
        if (before) kept = s;
        return question;
      },
      resume: () => {
        if (kept) refuseAnswer(kept, no);
      },
    });
    const chart = (secondKeeps: boolean) =>
      withIdle(
        (flowChart('One', asks('one', !secondKeeps) as never, 'one') as any)
          .addPausableFunction('Two', asks('two', secondKeeps), 'two')
          .build(),
      );
    const first = await open(chart(false), 'same');
    await expect(first.answer(first.stop(), 'eve')).rejects.toThrow(noStep);
    kept = undefined;
    const second = await open(chart(true), 'same');
    expect(isPaused(await second.answer(second.stop(), 'eve'))).toBe(true);
    await expect(second.answer(second.stop(), 'eve')).rejects.toThrow(noStep);
    expect(second.state()).not.toHaveProperty('after');
  });

  it("from the package's other build", async () => {
    vi.resetModules();
    const other = await import('../../../src/index.js');
    const ask = {
      execute: () => 'a',
      resume: (s: S) => {
        decide(s, [{ when: () => other.refuseAnswer({}, no), then: 'yes' }], 'no');
      },
    };
    const run = await open(withIdle(flowChart('Ask', ask as never, 'ask').build()), 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(noStep);
  });

  it('a mapper of a sub-flow, which has no step', async () => {
    const chart = withIdle(child('interrupt()', 'a'), {
      ...keep,
      outputMapper: (out: S) => refuseAnswer(out, new WrongPerson('no')),
    });
    const run = await open(chart, 'same');
    await expect(run.answer(run.stop(), 'a')).rejects.toThrow(noStep);
    expect(run.state()).not.toHaveProperty('after');
  });
});

it.each(['Not the right person', undefined, null, 42])(
  '%j given from plain JavaScript becomes an error, so the question stays open',
  async (given) => {
    const ask = { execute: () => 'a', resume: (s: S) => refuseAnswer(s, given as never) };
    const run = await open(flowChart('Ask', ask as never, 'ask').build(), 'same');
    await expect(run.answer(run.stop(), 'eve')).rejects.toThrow(new Error(String(given)));
  },
);

it('the signal of a question is no error of its own: it would ask instead', async () => {
  const ask = {
    execute: () => 'a',
    resume: (s: S) => {
      try {
        interrupt(s, { reason: 'again?' });
      } catch (signal) {
        refuseAnswer(s, signal as Error);
      }
    },
  };
  const run = await open(flowChart('Ask', ask as never, 'ask').build(), 'same');
  await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('Answer refused');
});

it('a frozen error is refused as it is', async () => {
  const error = Object.freeze(new Error('frozen'));
  const ask = { execute: () => 'a', resume: (s: S) => refuseAnswer(s, error) };
  const run = await open(flowChart('Ask', ask as never, 'ask').build(), 'same');
  await expect(run.answer(run.stop(), 'eve')).rejects.toBe(error);
});

it("the package's two builds in one process know each other's refusals", async () => {
  vi.resetModules();
  const other = await import('../../../src/index.js');
  expect(other.refuseAnswer).not.toBe(refuseAnswer);
  const ask = {
    execute: () => 'a',
    resume: (s: S) => other.refuseAnswer(s, new WrongPerson('from the other build')),
  };
  const chart = last(
    start()
      .addSubFlowChart('a', flowChart('Ask', ask as never, 'ask').build(), 'A')
      .addSubFlowChart('idle', flowChart('Idle', () => undefined, 'idle').build(), 'Idle'),
  );
  const run = await open(chart, 'same');
  await expect(run.answer(run.stop(), 'eve')).rejects.toThrow('from the other build');
});
