/**
 * One stage, more than one `interrupt()`. The stage runs from its top for every
 * answer, so each call must get the answer to ITS question (`pause/answers.ts`).
 *
 * Through 15.3.0 the new answer went to the first call the stage reached. A
 * stage with two questions put the second answer in the first field and asked
 * the second question for ever. The patterns that worked then (a question
 * skipped by the stage's own state, one question asked in a loop) are pinned
 * here too.
 */
import * as fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { disableDevMode, enableDevMode, flowChart, FlowChartExecutor, interrupt } from '../../../src/index.js';
import { StageAnswers } from '../../../src/lib/pause/answers.js';

type S = Record<string, any>;
type Store = (checkpoint: FlowchartCheckpoint) => FlowchartCheckpoint;

const live: Store = (checkpoint) => checkpoint;
const json: Store = (checkpoint) => JSON.parse(JSON.stringify(checkpoint)) as FlowchartCheckpoint;

const stage = (fn: (scope: S) => unknown) => flowChart<S>('Ask', fn as never, 'ask').build();

/** Run, then answer each pause in turn on a fresh executor, until the run ends or the answers do. */
async function answerAll(chart: FlowChart, answers: unknown[], store: Store = json, options = {}) {
  let executor = new FlowChartExecutor(chart, options);
  await executor.run();
  const checkpoints: FlowchartCheckpoint[] = [];
  for (const answer of answers) {
    if (!executor.isPaused()) break;
    checkpoints.push(executor.getCheckpoint()!);
    const stored = store(executor.getCheckpoint()!);
    executor = new FlowChartExecutor(chart, options);
    await executor.resume(stored, answer);
  }
  return {
    asked: checkpoints.map((c) => (c.pauseData as { reason: string }).reason),
    checkpoints,
    paused: executor.isPaused(),
    state: executor.getSnapshot().sharedState as S,
  };
}

afterEach(() => {
  disableDevMode();
  vi.restoreAllMocks();
});

describe('a stage that asks two questions', () => {
  const two = stage((s) => {
    s.a = interrupt(s, { reason: 'A' });
    s.b = interrupt(s, { reason: 'B' });
  });

  it.each([
    ['live', live, {}],
    ['JSON', json, {}],
    ['live, delta log', live, { commitValues: 'delta', writeProvenance: 'reads-prefix' }],
    ['JSON, delta log', json, { commitValues: 'delta', writeProvenance: 'reads-prefix' }],
  ])('%s: each answer reaches its own question, and the run ends', async (_name, store, options) => {
    const run = await answerAll(two, ['alpha', 'beta'], store, options);
    expect(run.asked).toEqual(['A', 'B']);
    expect(run.paused).toBe(false);
    expect(run.state).toEqual({ a: 'alpha', b: 'beta' });
  });

  it('works on one executor from pause to pause', async () => {
    const executor = new FlowChartExecutor(two);
    await executor.run();
    await executor.resume(executor.getCheckpoint()!, 'alpha');
    await executor.resume(executor.getCheckpoint()!, 'beta');
    expect(executor.isPaused()).toBe(false);
    expect(executor.getSnapshot().sharedState).toEqual({ a: 'alpha', b: 'beta' });
  });

  it('the checkpoint carries earlier answers only once a stage asks again', async () => {
    const { checkpoints } = await answerAll(two, ['alpha', 'beta']);
    expect(checkpoints[0]).not.toHaveProperty('answeredQuestions');
    expect(checkpoints[1].answeredQuestions).toEqual([{ question: { reason: 'A' }, answer: 'alpha' }]);
  });

  it.each([null, undefined, false, 0, ''])('an earlier answer of %j comes back as it was', async (first) => {
    const seen: unknown[] = [];
    const chart = stage((s) => {
      const a = interrupt(s, { reason: 'A' });
      const b = interrupt(s, { reason: 'B' });
      const c = interrupt(s, { reason: 'C' });
      seen.push([a, b, c]);
    });
    const run = await answerAll(chart, [first, 'beta', 'gamma']);
    expect(run.asked).toEqual(['A', 'B', 'C']);
    expect(seen).toEqual([[first, 'beta', 'gamma']]);
  });

  it('a checkpoint stored with its keys in another order and its dates as text still matches', async () => {
    const chart = stage((s) => {
      const due = new Date('2026-12-21T00:00:00Z');
      s.a = interrupt(s, { reason: 'A', expects: { due, ok: 'boolean' } });
      s.b = interrupt(s, { reason: 'B' });
    });
    const reversed = (value: any): any =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value)
              .reverse()
              .map(([k, v]) => [k, reversed(v)]),
          )
        : Array.isArray(value)
        ? value.map(reversed)
        : value;
    const run = await answerAll(chart, ['alpha', 'beta'], (c) => reversed(json(c)));
    expect(run.paused).toBe(false);
    expect(run.state).toEqual({ a: 'alpha', b: 'beta' });
  });

  it('a stage that edits its answers changes neither the stored checkpoint nor the next pass', async () => {
    const chart = stage((s) => {
      const list = interrupt<string[]>(s, { reason: 'A' });
      list.push('edited');
      s.a = list;
      s.b = interrupt(s, { reason: 'B' });
      s.c = interrupt(s, { reason: 'C' });
    });
    const run = await answerAll(chart, [['x'], 'beta', 'gamma'], live);
    const a = { question: { reason: 'A' }, answer: ['x'] };
    expect(run.state).toEqual({ a: ['x', 'edited'], b: 'beta', c: 'gamma' });
    expect(run.checkpoints[1].answeredQuestions).toEqual([a]);
    expect(run.checkpoints[2].answeredQuestions).toEqual([a, { question: { reason: 'B' }, answer: 'beta' }]);

    const again = new FlowChartExecutor(chart);
    await again.resume(run.checkpoints[2], 'other');
    expect(again.getSnapshot().sharedState).toEqual({ a: ['x', 'edited'], b: 'beta', c: 'other' });
  });

  it('an edit made by an attempt that failed is not recorded as the answer', async () => {
    let failures = 0;
    const chart = flowChart<S>(
      'Ask',
      (s) => {
        const list = interrupt<string[]>(s, { reason: 'A' });
        list.push('edited');
        if ((failures += 1) === 1) throw new Error('once');
        s.b = interrupt(s, { reason: 'B' });
      },
      'ask',
      { retry: { attempts: 2, backoffMs: 0 } } as never,
    ).build();
    const run = await answerAll(chart, [['given'], 'beta'], live);
    expect(failures).toBeGreaterThan(1);
    expect(run.checkpoints[1].answeredQuestions).toEqual([{ question: { reason: 'A' }, answer: ['given'] }]);
  });

  it('editing the checkpoint after resume() was called does not reach the run', async () => {
    const chart = stage(async (s) => {
      await Promise.resolve();
      s.a = interrupt(s, { reason: 'A' });
      s.b = interrupt(s, { reason: 'B' });
    });
    const { checkpoints } = await answerAll(chart, ['alpha', 'beta']);
    const checkpoint = checkpoints[1] as any;
    const executor = new FlowChartExecutor(chart);
    const resumed = executor.resume(checkpoint, 'beta');
    checkpoint.answeredQuestions[0].answer = 'edited';
    await resumed;
    expect(executor.getSnapshot().sharedState).toEqual({ a: 'alpha', b: 'beta' });
  });
});

describe('where the stage sits does not matter', () => {
  const both = (name: string) => (s: S) => {
    s[name] = [interrupt(s, { reason: `${name}1` }), interrupt(s, { reason: `${name}2` })];
  };

  it('a loop asks both questions again on its next pass', async () => {
    const chart = flowChart<S>(
      'Init',
      (s) => {
        s.rounds = [];
      },
      'init',
    )
      .addFunction(
        'Ask',
        (s) => {
          s.pair = [interrupt(s, { reason: 'A' }), interrupt(s, { reason: 'B' })];
        },
        'ask',
      )
      .addDeciderFunction(
        'More',
        (s) => {
          s.rounds = [...s.rounds, s.pair];
          return s.rounds.length < 2 ? 'again' : 'done';
        },
        'more',
      )
      .addFunctionBranch('again', 'Again', () => undefined, undefined, { loopTo: 'ask' })
      .addFunctionBranch('done', 'Done', () => undefined)
      .end()
      .build();
    const run = await answerAll(chart, [1, 2, 3, 4]);
    expect(run.asked).toEqual(['A', 'B', 'A', 'B']);
    expect(run.paused).toBe(false);
    expect(run.state.rounds).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('parallel children keep their own answers', async () => {
    const child = (name: string) => flowChart<S>('Ask', both(name) as never, 'ask').build();
    const out = (name: string) => ({ outputMapper: (sf: S) => ({ [name]: sf[name] }) });
    const chart = flowChart<S>('Pre', () => undefined, 'pre')
      .addSubFlowChart('left', child('left'), 'Left', out('left'))
      .addSubFlowChart('right', child('right'), 'Right', out('right'))
      .addFunction(
        'Join',
        (s) => {
          s.joined = [...s.left, ...s.right];
        },
        'join',
      )
      .build();
    const run = await answerAll(chart, ['l1', 'l2', 'r1', 'r2']);
    expect(run.asked).toEqual(['left1', 'left2', 'right1', 'right2']);
    expect(run.state.joined).toEqual(['l1', 'l2', 'r1', 'r2']);
  });

  it('a decider that asks twice still picks its branch', async () => {
    const chart = flowChart<S>('Init', () => undefined, 'init')
      .addDeciderFunction(
        'Route',
        (s) => (interrupt(s, { reason: 'A' }) === 'x' && interrupt(s, { reason: 'B' }) === 'y' ? 'yes' : 'no'),
        'route',
      )
      .addFunctionBranch('yes', 'Yes', (s) => {
        s.took = 'yes';
      })
      .addFunctionBranch('no', 'No', (s) => {
        s.took = 'no';
      })
      .setDefault('no')
      .end()
      .build();
    const run = await answerAll(chart, ['x', 'y']);
    expect(run.asked).toEqual(['A', 'B']);
    expect(run.state.took).toBe('yes');
  });

  it('a retried attempt gets the same answers', async () => {
    let failures = 0;
    const chart = flowChart<S>(
      'Ask',
      (s) => {
        s.pair = [interrupt(s, { reason: 'A' }), interrupt(s, { reason: 'B' })];
        if ((failures += 1) === 1) throw new Error('once');
      },
      'ask',
      { retry: { attempts: 2, backoffMs: 0 } } as never,
    ).build();
    const run = await answerAll(chart, ['alpha', 'beta']);
    expect(failures).toBe(2);
    expect(run.state.pair).toEqual(['alpha', 'beta']);
  });
});

describe('what worked through 15.3.0 still does', () => {
  it('a question the stage skips by its own state does not take the next answer', async () => {
    const chart = stage((s) => {
      if (s.name === undefined) s.name = interrupt(s, { reason: 'Name?' });
      s.city = interrupt(s, { reason: 'City?' });
    });
    const run = await answerAll(chart, ['Ada', 'Paris']);
    expect(run.asked).toEqual(['Name?', 'City?']);
    expect(run.state).toEqual({ name: 'Ada', city: 'Paris' });
  });

  it('one question in a loop over state collects every answer once', async () => {
    const chart = stage((s) => {
      s.items ??= [];
      while (s.items.length < 3) s.items = [...s.items, interrupt(s, { reason: 'Next?' })];
    });
    const run = await answerAll(chart, ['1', '2', '3']);
    expect(run.paused).toBe(false);
    expect(run.state.items).toEqual(['1', '2', '3']);
  });

  it('two questions in turn over state: one asked before is asked again, never answered from the past', async () => {
    const chart = stage((s) => {
      s.items ??= [];
      while (s.items.length < 4) s.items = [...s.items, interrupt(s, { reason: s.items.length % 2 ? 'B' : 'A' })];
    });
    const run = await answerAll(chart, ['1', '2', '3', '4']);
    expect(run.asked).toEqual(['A', 'B', 'A', 'B']);
    expect(run.state.items).toEqual(['1', '2', '3', '4']);
  });

  it('one call that collects whatever was asked gets the new answer each time', async () => {
    const chart = stage((s) => {
      s.heard ??= [];
      if (s.waiting) s.heard = [...s.heard, interrupt(s, { reason: 'the answer' })];
      s.waiting = s.heard.length < 3;
      if (s.waiting) interrupt(s, { reason: `ask ${s.heard.length + 1}` });
    });
    const run = await answerAll(chart, ['1', '2', '3']);
    expect(run.asked).toEqual(['ask 1', 'ask 2', 'ask 3']);
    expect(run.paused).toBe(false);
    expect(run.state.heard).toEqual(['1', '2', '3']);
  });

  it('an answer that cannot be copied still reaches its question', async () => {
    const chart = stage((s) => {
      if (s.a === undefined) s.a = interrupt<() => string>(s, { reason: 'A' })();
      s.b = interrupt(s, { reason: 'B' });
    });
    const run = await answerAll(chart, [() => 'called', 'beta'], live);
    expect(run.state).toEqual({ a: 'called', b: 'beta' });
  });

  it('a checkpoint written before this field existed resumes', async () => {
    const chart = stage((s) => {
      if (s.a === undefined) s.a = interrupt(s, { reason: 'A' });
      s.b = interrupt(s, { reason: 'B' });
    });
    const old: Store = (c) => {
      const { answeredQuestions: _dropped, ...rest } = json(c);
      return rest as FlowchartCheckpoint;
    };
    expect((await answerAll(chart, ['alpha', 'beta'], old)).state).toEqual({ a: 'alpha', b: 'beta' });
  });
});

describe('a stage that refuses an answer and asks again', () => {
  // Through 15.3.0 the first call returned the newest answer, so a stage could ignore the second call's result.
  it('the first call keeps returning the refused answer', async () => {
    const chart = stage((s) => {
      const amount = interrupt<number>(s, { reason: 'Amount?' });
      if (amount > 100) interrupt(s, { reason: 'Over the limit of 100. Amount?' });
      s.amount = amount;
    });
    expect((await answerAll(chart, [5000, 80])).state).toEqual({ amount: 5000 });
  });

  it.each([
    ['the same text each time', () => 'Over the limit of 100. Amount?'],
    ['a text that names the refused answer', (amount: number) => `${amount} is over the limit of 100. Amount?`],
  ])('using what each call returns ends with the accepted answer: %s', async (_case, reason) => {
    const chart = stage((s) => {
      let amount = interrupt<number>(s, { reason: 'Amount?' });
      while (amount > 100) amount = interrupt<number>(s, { reason: reason(amount) });
      s.amount = amount;
    });
    for (const answers of [[80], [5000, 80], [5000, 5000, 300, 80], [500, 400, 500, 400, 80]]) {
      const run = await answerAll(chart, answers);
      expect(run.asked).toHaveLength(answers.length);
      expect(run.paused).toBe(false);
      expect(run.state).toEqual({ amount: 80 });
    }
  });
});

describe('a question whose text repeats or changes', () => {
  it('an id tells two questions with the same text apart', async () => {
    const chart = stage((s) => {
      s.pair = [interrupt(s, { id: 'first', reason: 'Sure?' }), interrupt(s, { id: 'second', reason: 'Sure?' })];
    });
    const run = await answerAll(chart, ['yes', 'no']);
    expect(run.paused).toBe(false);
    expect(run.state.pair).toEqual(['yes', 'no']);
  });

  it('an id holds a question whose text changes, with no warning', async () => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let run = 0;
    const chart = stage((s) => {
      run += 1;
      s.pair = [interrupt(s, { id: 'a', reason: `A ${run}` }), interrupt(s, { id: 'b', reason: `B ${run}` })];
    });
    const done = await answerAll(chart, ['alpha', 'beta']);
    expect(done.state.pair).toEqual(['alpha', 'beta']);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['another id', { id: 'refund-10', reason: 'Refund?' }, { id: 'refund-500', reason: 'Refund?' }],
    ['no id', { id: 'refund-10', reason: 'Refund?' }, { reason: 'Refund?' }],
    ['an id where there was none', { reason: 'Refund?' }, { id: 'refund-500', reason: 'Refund?' }],
  ])('an answer never goes to a question with %s', async (_case, first, second) => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let run = 0;
    const chart = stage((s) => {
      s.approved = interrupt(s, (run += 1) === 1 ? first : second);
    });
    const done = await answerAll(chart, ['yes', 'no']);
    expect(done.checkpoints.map((c) => c.pauseData)).toEqual([first, second]);
    expect(done.state).toEqual({ approved: 'no' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('an answer whose question was not reached waits for it', async () => {
    let run = 0;
    const chart = stage((s) => {
      run += 1;
      if (run === 2) s.b = interrupt(s, { id: 'b', reason: 'B' });
      s.a = interrupt(s, { id: 'a', reason: 'A' });
      s.b = interrupt(s, { id: 'b', reason: 'B' });
    });
    const done = await answerAll(chart, ['alpha', 'beta', 'extra']);
    expect(done.asked).toEqual(['A', 'B']);
    expect(done.state).toEqual({ a: 'alpha', b: 'beta' });
  });

  it('an earlier answer is given once per pass: asking the same id again is a new question', async () => {
    let run = 0;
    const chart = stage((s) => {
      run += 1;
      s.a = interrupt(s, { id: 'a', reason: 'A' });
      if (run === 3) s.again = interrupt(s, { id: 'a', reason: 'A' });
      s.b = interrupt(s, { id: 'b', reason: 'B' });
    });
    const done = await answerAll(chart, ['one', 'two']);
    expect(done.asked).toEqual(['A', 'B']);
    expect(done.paused).toBe(true);
    expect(done.state).toEqual({ a: 'one' });
  });

  it.each([
    ['a BigInt', (n: number) => ({ reason: 'Sure?', expects: BigInt(n) })],
    [
      'a cycle',
      () => {
        const loop: Record<string, unknown> = {};
        loop.self = loop;
        return { reason: 'Sure?', expects: loop };
      },
    ],
  ])('a payload with no JSON text (%s) is never taken for another one, and dev mode says so', async (_case, ask) => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const chart = stage((s) => {
      s.a = interrupt(s, ask(1));
      s.b = interrupt(s, ask(2));
    });
    const run = await answerAll(chart, ['alpha', 'beta'], live);
    expect(run.checkpoints[1]).not.toHaveProperty('answeredQuestions');
    expect(run.paused).toBe(true);
    const warnings = warn.mock.calls.filter(([text]) => String(text).includes('could not be matched'));
    expect(warnings).toHaveLength(2);

    warn.mockClear();
    const named = stage((s) => {
      s.a = interrupt(s, { ...ask(1), id: 'a' });
      s.b = interrupt(s, { ...ask(2), id: 'b' });
    });
    expect((await answerAll(named, ['alpha', 'beta'], live)).state).toEqual({ a: 'alpha', b: 'beta' });
    expect(warn.mock.calls.filter(([text]) => String(text).includes('could not be matched'))).toEqual([]);
  });

  it('an answer another question took is not handed out a second time', async () => {
    const passes = [['A'], ['B', 'C'], ['A', 'C']];
    const seen: unknown[][] = [];
    const chart = stage((s) => {
      const got: unknown[] = [];
      seen.push(got);
      for (const reason of passes[seen.length - 1]) got.push(interrupt(s, { reason }));
    });
    await answerAll(chart, ['one', 'two']);
    expect(seen).toEqual([[], ['one'], ['two']]);
  });

  it('without an id a single changed question gets its answer, and dev mode says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let run = 0;
    const chart = stage((s) => {
      s.a = interrupt(s, { reason: `secret ${(run += 1)}` });
    });
    expect((await answerAll(chart, ['alpha'])).state).toEqual({ a: 'alpha' });
    expect(warn).not.toHaveBeenCalled();

    enableDevMode();
    expect((await answerAll(chart, ['alpha'])).state).toEqual({ a: 'alpha' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain("stage 'ask'");
    expect(warn.mock.calls[0][0]).not.toContain('secret');
  });
});

it('two questions that have no JSON text are not taken for the same one', () => {
  const earlier = [{ question: { n: 1n }, answer: 'one' }];
  const answers = new StageAnswers({ asked: { id: 'b' }, answer: 'bee', earlier } as never);
  expect(answers.take({ n: 2n })).toBeUndefined();
});

describe('a malformed record is refused', () => {
  it.each([['text'], [{}], [[1]], [[null]], [null]])('answeredQuestions: %j', async (bad) => {
    const chart = stage((s) => {
      s.a = interrupt(s, { reason: 'A' });
    });
    const executor = new FlowChartExecutor(chart);
    await executor.run();
    const checkpoint = { ...executor.getCheckpoint()!, answeredQuestions: bad } as never;
    await expect(new FlowChartExecutor(chart).resume(checkpoint, 1)).rejects.toThrow(
      'Invalid checkpoint: answeredQuestions must be an array of objects.',
    );
  });
});

it('any mix of plain, state-guarded and looped questions ends as if nobody had to wait', async () => {
  const step = fc.record({
    kind: fc.constantFrom('plain', 'guarded', 'looped'),
    times: fc.integer({ min: 1, max: 3 }),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 5 }), fc.boolean(), async (steps, stored) => {
      const asks = steps.flatMap(({ kind, times }, n) => Array(kind === 'looped' ? times : 1).fill(`q${n}`));
      const chart = stage((s) => {
        const heard: unknown[] = [];
        steps.forEach(({ kind, times }, n) => {
          const ask = () => interrupt(s, { reason: `q${n}` });
          if (kind === 'plain') heard.push(ask());
          else if (kind === 'guarded') heard.push(s[`g${n}`] === undefined ? (s[`g${n}`] = ask()) : s[`g${n}`]);
          else {
            const have = () => (s[`l${n}`] ?? []) as unknown[];
            while (have().length < times) s[`l${n}`] = [...have(), ask()];
            heard.push(...have());
          }
        });
        s.heard = heard;
      });
      const run = await answerAll(
        chart,
        asks.map((_, n) => n),
        stored ? json : live,
      );
      expect(run.asked).toEqual(asks);
      expect(run.paused).toBe(false);
      expect(run.state.heard).toEqual(asks.map((_, n) => n));
    }),
    { numRuns: 120 },
  );
});
