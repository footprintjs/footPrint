/**
 * A question asked inside an item of a per-item step (`addParallelForEach`) can be answered.
 *
 * The chart of an item is made while the run goes on, so it is not in the chart a resume reads. The pause saves the
 * items that wait and what the finished ones gave. The resume makes the charts of the waiting items again, no finished
 * item runs twice, and after the last answer the step puts all results in their list.
 */
import { formatSlice, keysReadFromExecutionTree, sliceForKey } from 'foottrace';
import { describe, expect, it, vi } from 'vitest';

import type { FlowChart, FlowchartCheckpoint } from '../../../src/index.js';
import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from '../../../src/index.js';
import type { ResumeMode, S } from './resume-real-chart-fixture.js';

type Asks = 'returns' | 'interrupts' | 'never';
type Item = { name: string; asks?: boolean };

const noop = () => undefined;
const set = (key: string, value: (s: S) => unknown) => (s: S) => {
  s[key] = value(s);
};
const ITEMS: Item[] = [{ name: 'a' }, { name: 'b', asks: true }, { name: 'c' }, { name: 'd', asks: true }];

/** The steps of an item: before, a question when the item asks, after. `never`: the answer is there already. */
function itemChart(asks: Asks, item: Item, ran: string[] = []): FlowChart {
  const question = `${item.name}?`;
  const start = flowChart(
    'In',
    () => {
      ran.push(item.name);
    },
    'in',
  );
  const asked =
    asks === 'returns'
      ? start.addPausableFunction(
          'Ask',
          {
            execute: (s: S) => {
              if (item.asks) return { question };
              s.answer = question;
              return undefined;
            },
            resume: (s: S, by: unknown) => {
              s.answer = `${question} ${by}`;
            },
          },
          'ask',
        )
      : start.addFunction(
          'Ask',
          set('answer', (s) => {
            if (!item.asks) return question;
            return `${question} ${asks === 'never' ? 'maya' : interrupt(s, { question })}`;
          }),
          'ask',
        );
  return asked
    .addFunction(
      'Out',
      set('out', (s) => `${s.answer}!`),
      'out',
    )
    .build();
}

/** Ends as `run()` does, answering 'maya' to every question. A `cross` run hands each stop on as JSON. */
async function finish(chart: FlowChart, mode: ResumeMode) {
  let executor = new FlowChartExecutor(chart);
  const questions: unknown[] = [];
  let result: unknown = await executor.run();
  while ((result as { paused?: boolean } | undefined)?.paused) {
    let checkpoint = executor.getCheckpoint()!;
    questions.push((checkpoint.pauseData as { question?: string })?.question);
    if (questions.length > 40) throw new Error('the run never ends');
    if (mode === 'cross') {
      checkpoint = JSON.parse(JSON.stringify(checkpoint));
      executor = new FlowChartExecutor(chart);
    }
    result = await executor.resume(checkpoint, 'maya');
  }
  return { questions, result, state: executor.getSnapshot().sharedState };
}

/** Picks the items, and counts them: what it writes is a part of the step, as in a run that never pauses. */
const items = (s: S) => {
  s.picked = ((s.picked as number) ?? 0) + (s.items as Item[]).length;
  return s.items as Item[];
};
const lines = (s: S) => (s.results as S[]).map((r) => r.out ?? r).join(' ');
const each = (
  branch: (item: Item, index: number) => FlowChart,
  more: { concurrency?: 1; maxBranches?: number } = {},
) => ({
  items,
  branch,
  into: 'results',
  maxBranches: 10,
  ...more,
});
const carry = {
  inputMapper: (s: S) => ({ items: s.items }),
  outputMapper: (out: S) => ({ results: out.results, picked: out.picked }),
};

/** The step inside a sub-flow, with a step after it. */
function eachIn(asks: Asks): FlowChart {
  return flowChart('Mid', noop, 'mid')
    .addParallelForEach(
      'Each',
      'each',
      each((item) => itemChart(asks, item)),
    )
    .addFunction('Sum', set('sum', lines), 'sum')
    .build();
}

/** Each place of the step in a chart, and the questions it asks. */
const places: Record<string, [string[], (asks: Asks) => FlowChart]> = {
  'in a row': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item)),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'as the last step': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item)),
        )
        .build(),
  ],
  'one after another': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item), { concurrency: 1 }),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'with more items than it may run': [
    ['b?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item), { maxBranches: 3 }),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'as a branch of a decider': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addDeciderFunction('Pick', () => 'work', 'pick')
        .addSubFlowChartBranch('work', eachIn(asks), 'Work', carry)
        .addFunctionBranch('no', 'No', noop)
        .end()
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'in a branch of a fork, beside one that asks too': [
    ['b?', 'd?', 'beside?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addSubFlowChart('work', eachIn(asks), 'Work', carry)
        .addSubFlowChart('beside', itemChart(asks, { name: 'beside', asks: true }), 'Beside', {
          outputMapper: (out: S) => ({ beside: out.out }),
        })
        .addFunction(
          'End',
          set('end', (s) => `${lines(s)} ${s.beside}`),
          'end',
        )
        .build(),
  ],
  'in a batch': [
    ['x-a?', 'x-c?', 'y-a?', 'y-c?'],
    (asks) =>
      flowChart(
        'A',
        set('groups', () => ['x', 'y']),
        'a',
      )
        .addParallelForEach('Groups', 'groups', {
          items: (s: S) => s.groups as string[],
          branch: (group: string) =>
            flowChart(
              'G',
              set('items', () => ['a', 'b', 'c'].map((n) => ({ name: `${group}-${n}`, asks: n !== 'b' }))),
              'g',
            )
              .addParallelForEach(
                'Each',
                'each',
                each((item) => itemChart(asks, item)),
              )
              .addFunction('Sum', set('out', lines), 'sum')
              .build(),
          into: 'results',
          maxBranches: 10,
        })
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'in a lazy sub-flow': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addLazySubFlowChartNext('lz', async () => eachIn(asks), 'Lazy', carry)
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'with a lazy sub-flow in each item': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) =>
            flowChart('Wrap', noop, 'wrap')
              .addLazySubFlowChartNext('lz', async () => itemChart(asks, item), 'Lazy', {
                outputMapper: (out: S) => ({ out: out.out }),
              })
              .addFunction(
                'More',
                set('out', (s) => `${s.out}?`),
                'more',
              )
              .build(),
          ),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'with a fork in each item, both sides asking': [
    ['b1?', 'b2?', 'd1?', 'd2?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each(({ name, asks: ask }) =>
            flowChart('Wrap', noop, 'wrap')
              .addSubFlowChart('one', itemChart(asks, { name: `${name}1`, asks: ask }), 'One', {
                outputMapper: (out: S) => ({ one: out.out }),
              })
              .addSubFlowChart('two', itemChart(asks, { name: `${name}2`, asks: ask }), 'Two', {
                outputMapper: (out: S) => ({ two: out.out }),
              })
              .addFunction(
                'Both',
                set('out', (s) => `${s.one}${s.two}`),
                'both',
              )
              .build(),
          ),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
  'in a loop, asked on every pass': [
    ['b?', 'd?', 'b?', 'd?', 'b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        (s: S) => {
          s.items = ITEMS;
          s.pass = ((s.pass as number) ?? 0) + 1;
        },
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item)),
        )
        .addFunction(
          'Keep',
          set('all', (s) => `${s.all ?? ''}${s.pass}:${lines(s)};`),
          'keep',
        )
        .addDeciderFunction('Again', (s: S) => ((s.pass as number) < 3 ? 'more' : 'stop'), 'again')
        .addFunctionBranch('more', 'More', noop, undefined, { loopTo: 'a' })
        .addFunctionBranch('stop', 'Stop', noop)
        .end()
        .build(),
  ],
  'and then a step after it asks': [
    ['b?', 'd?', 'sure?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart(asks, item)),
        )
        .addFunction(
          'Sure',
          set('sure', (s) => (asks === 'never' ? 'maya' : interrupt(s, { question: 'sure?' }))),
          'sure',
        )
        .addFunction(
          'End',
          set('end', (s) => `${lines(s)} ${s.sure}`),
          'end',
        )
        .build(),
  ],
  'with a built sub-flow in each item': [
    ['b?', 'd?'],
    (asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item, index) =>
            flowChart(
              'Wrap',
              set('at', () => index),
              'wrap',
            )
              .addSubFlowChartNext('inner', itemChart(asks, item), 'Inner', {
                outputMapper: (out: S) => ({ out: out.out }),
              })
              .addFunction(
                'More',
                set('out', (s) => `${s.at}${s.out}`),
                'more',
              )
              .build(),
          ),
        )
        .addFunction('End', set('end', lines), 'end')
        .build(),
  ],
};

describe.each<ResumeMode>(['same', 'cross'])('a question inside an item — %s executor', (mode) => {
  describe.each(Object.keys(places))('%s', (place) => {
    it.each<Asks>(['returns', 'interrupts'])('%s its question: ends as the run that never asked', async (asks) => {
      const [questions, chart] = places[place];
      const straight = await finish(chart('never'), mode);
      const resumed = await finish(chart(asks), mode);

      expect(straight.questions).toEqual([]);
      expect(resumed.questions).toEqual(questions);
      expect(resumed.state).toEqual(straight.state);
      expect(resumed.result).toEqual(straight.result);
    });
  });

  /** Runs `chart` until it asks. `resume` goes on with a checkpoint, on the same or on a new executor. */
  async function paused(chart: FlowChart) {
    const first = new FlowChartExecutor(chart);
    await first.run();
    const checkpoint = first.getCheckpoint()!;
    const executor = mode === 'same' ? first : new FlowChartExecutor(chart);
    const stored = (from: FlowchartCheckpoint) => (mode === 'same' ? from : JSON.parse(JSON.stringify(from)));
    return {
      checkpoint,
      executor,
      resume: (from = checkpoint, answer: unknown = 'maya') => executor.resume(stored(from), answer),
      state: () => executor.getSnapshot().sharedState,
    };
  }

  it('picks the items once, and makes a chart again only for the items that wait', async () => {
    const picks = vi.fn(() => ITEMS);
    const ran: string[] = [];
    const branch = vi.fn((item: Item) => itemChart('returns', item, ran));
    const chart = flowChart('A', noop, 'a')
      .addParallelForEach('Each', 'each', { ...each(branch), items: picks })
      .build();
    const { resume, executor } = await paused(chart);
    expect(branch).toHaveBeenCalledTimes(4);
    branch.mockClear();

    await resume();
    expect(branch.mock.calls).toEqual([
      [ITEMS[1], 1],
      [ITEMS[3], 3],
    ]);
    branch.mockClear();
    await resume(executor.getCheckpoint()!);
    expect(branch.mock.calls).toEqual([[ITEMS[3], 3]]);
    expect(picks).toHaveBeenCalledTimes(1);
    expect(ran).toEqual(['a', 'b', 'c', 'd']);
  });

  describe('what the picking writes', () => {
    /** The step fans out over `queue`, two at a time, until it is empty. `pick` takes them. */
    const chart = (asks: Asks, pick: (s: S) => unknown) =>
      flowChart(
        'A',
        (s: S) => {
          s.queue = ITEMS;
          s.log = ['start'];
          s.scrap = 'old';
        },
        'a',
      )
        .addParallelForEach('Each', 'each', {
          items: (s: S) => {
            const page = (s.queue as Item[]).slice(0, 2);
            s.queue = (s.queue as Item[]).slice(2);
            pick(s);
            return page;
          },
          branch: (item: Item) => itemChart(asks, item),
          into: 'results',
          maxBranches: 10,
        })
        .addFunction(
          'Keep',
          set('done', (s) => [...((s.done as unknown[]) ?? []), ...(s.results as S[]).map((r) => r.out)]),
          'keep',
        )
        // The second number only ends a run that would never end.
        .addDeciderFunction(
          'Again',
          (s: S) => ((s.queue as Item[]).length > 0 && (s.done as unknown[]).length < 12 ? 'more' : 'stop'),
          'again',
        )
        .addFunctionBranch('more', 'More', noop, undefined, { loopTo: 'each' })
        .addFunctionBranch('stop', 'Stop', noop)
        .end()
        .build();

    it.each<[string, (s: S) => unknown]>([
      ['takes from a queue', noop],
      ['adds to a list', (s) => (s.$update as (key: string, value: unknown) => void)('log', ['picked'])],
      ['deletes a key', (s) => delete s.scrap],
    ])('%s: it lands once, with the question', async (_what, pick) => {
      const straight = await finish(chart('never', pick), mode);
      const resumed = await finish(chart('returns', pick), mode);

      expect(resumed.questions).toEqual(['b?', 'd?']);
      expect(resumed.state).toEqual(straight.state);
      expect(resumed.state!.done).toHaveLength(4);
      expect((await paused(chart('returns', pick))).checkpoint.sharedState.queue).toEqual(ITEMS.slice(2));
    });

    it('is in the record of the step that asked. The results are in the record of the step that stores them', async () => {
      const { resume, executor } = await paused(chart('returns', noop));
      const told = () =>
        executor
          .getSnapshot()
          .commitLog.filter((bundle) => bundle.stageId === 'each')
          .map(({ trace, phase }) => [trace.map(({ path }) => path), phase]);
      const asked = mode === 'same' ? [[['queue'], undefined]] : [];
      if (mode === 'same') expect(told()).toEqual(asked);
      await resume();
      expect(told()).toEqual([...asked, [['results'], undefined], [['queue'], undefined]]);
    });

    it('a walk back from the results says that it may miss what the picking read', async () => {
      const { resume, executor } = await paused(chart('returns', noop));
      const walk = () => {
        const { commitLog, executionTree } = executor.getSnapshot();
        return formatSlice(sliceForKey(commitLog, 'results', keysReadFromExecutionTree(executionTree)));
      };
      await resume();
      expect(walk()).toMatch(/Each \(each#\d+\).*\n.*also consumed silent — slice may be incomplete here/);

      const straight = new FlowChartExecutor(chart('never', noop));
      await straight.run();
      expect(straight.getSnapshot().commitLog.filter((bundle) => bundle.untrackedSources)).toEqual([]);
    });

    it('cannot be stored: the step fails, and no question is open', async () => {
      const spoils = (s: S) => {
        s.spoilt = noop;
      };
      const straight = await finish(chart('never', spoils), mode).catch((error: Error) => error);
      const executor = new FlowChartExecutor(chart('returns', spoils));
      const failed: string[] = [];
      executor.attachFlowRecorder({
        id: 'failed',
        onError: ({ stageName }) => {
          failed.push(stageName);
        },
      });
      await expect(executor.run()).rejects.toThrow((straight as Error).message);
      expect(failed).toEqual(['Each']);
      expect(executor.getCheckpoint()).toBeUndefined();
    });
  });

  it('a step after the answer still gets the item and its place as its input', async () => {
    const chart = (asks: Asks) =>
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) =>
            flowChart(
              'Ask',
              set('by', (s) => (item.asks && asks !== 'never' ? interrupt(s, { question: item.name }) : 'maya')),
              'ask',
            )
              .addFunction(
                'Out',
                set('out', (s) => (s.$getArgs as () => unknown)()),
                'out',
              )
              .build(),
          ),
        )
        .addFunction(
          'End',
          set('end', (s) => (s.results as S[]).map((r) => r.out)),
          'end',
        )
        .build();
    const inputs = ITEMS.map((item, index) => ({ item, index }));
    expect((await finish(chart('never'), mode)).state!.end).toEqual(inputs);
    const resumed = await finish(chart('interrupts'), mode);
    expect(resumed.questions).toEqual(['b', 'd']);
    expect(resumed.state!.end).toEqual(inputs);
  });

  it('what `branch` does to an item does not reach a checkpoint', async () => {
    const chart = flowChart(
      'A',
      set('items', () => ITEMS),
      'a',
    )
      .addParallelForEach(
        'Each',
        'each',
        each((item) => {
          const made = itemChart('returns', { ...item });
          item.name += '+';
          return made;
        }),
      )
      .build();
    const { checkpoint, resume, executor } = await paused(chart);
    const waits = () => executor.getCheckpoint()!.settledFanOuts![0].batch!.items;
    const stored = JSON.stringify(checkpoint);
    await resume();
    expect(JSON.stringify(checkpoint)).toBe(stored);
    const names = waits().map(({ item }) => (item as Item).name);
    await resume(executor.getCheckpoint()!);
    expect(names).toEqual(['d+']); // once, by the run
  });

  it('an item that refuses its answer: the resume rejects, no other item is asked, and the question stays open', async () => {
    const ended = vi.fn();
    const guarded = (item: Item) =>
      flowChart<S>(
        'Ask',
        {
          execute: () => (item.asks ? { question: `${item.name}?` } : undefined),
          resume: (s, by) => {
            if (by !== 'maya') refuseAnswer(s, new Error(`not ${by}`));
            s.out = by;
          },
        },
        'ask',
      ).build();
    const chart = flowChart(
      'A',
      set('items', () => ITEMS),
      'a',
    )
      .addParallelForEach('Each', 'each', each(guarded))
      .catchError({ into: 'kept' })
      .addFunction('End', ended, 'end')
      .build();
    const { checkpoint, resume, executor } = await paused(chart);
    const stored = JSON.stringify(checkpoint);

    await expect(resume(checkpoint, 'eve')).rejects.toThrow('not eve');
    expect(ended).not.toHaveBeenCalled();
    expect(JSON.stringify(checkpoint)).toBe(stored);

    await resume(checkpoint, 'maya');
    await resume(executor.getCheckpoint()!, 'maya');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  describe('an item that fails', () => {
    const broken = (item: Item, when: 'before' | 'after') =>
      flowChart('In', noop, 'in')
        .addPausableFunction(
          'Ask',
          {
            execute: () => {
              if (item.name === 'c' && when === 'before') throw new Error('c broke');
              return item.asks ? { question: `${item.name}?` } : undefined;
            },
            resume: (s: S, by: unknown) => {
              if (item.name === 'b' && when === 'after') throw new TypeError('b broke');
              s.out = by;
            },
          },
          'ask',
        )
        .build();
    const failing = (when: 'before' | 'after', failFast?: boolean, kept?: string) => {
      const step = flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      ).addParallelForEach('Each', 'each', {
        ...each((item) => broken(item, when)),
        ...(failFast !== undefined && { failFast }),
      });
      return (kept ? step.catchError({ into: kept }) : step)
        .addFunction(
          'End',
          set('end', (s) => (s.results as S[] | undefined)?.map((r) => r?.out ?? null) ?? 'none'),
          'end',
        )
        .build();
    };

    it.each(['before', 'after'] as const)('%s the pause: its place in the results is empty', async (when) => {
      const { questions, state } = await finish(failing(when), mode);
      expect(questions).toEqual(['b?', 'd?']);
      expect(state.end).toEqual(when === 'before' ? [null, 'maya', null, 'maya'] : [null, null, null, 'maya']);
      expect(state.results).toHaveLength(4);
    });

    it('the checkpoint does not hold its error: the results never do', async () => {
      const { checkpoint } = await paused(failing('before'));
      expect(checkpoint.settledFanOuts).toHaveLength(1);
      expect(JSON.stringify(checkpoint)).not.toContain('broke');
    });

    it('under failFast the answer that fails fails the step, and nobody else is asked', async () => {
      const { resume, executor } = await paused(failing('after', true));
      const told: string[] = [];
      executor.attachFlowRecorder({
        id: 'told',
        onError: ({ stageName }) => {
          told.push(stageName);
        },
      });
      await expect(resume()).rejects.toThrow(new TypeError('b broke'));
      expect(executor.getSnapshot().sharedState).not.toHaveProperty('end');
      // The step of the item failed, not the per-item step.
      expect(told).toEqual(['each~1/Ask']);
    });

    it('under failFast the step keeps the error when it says so, as a run does', async () => {
      const chart = failing('after', true, 'kept');
      const { questions, state } = await finish(chart, mode);
      expect(questions).toEqual(['b?']);
      expect(state).toMatchObject({ end: 'none', kept: { message: 'b broke', name: 'TypeError' } });
      expect(state).not.toHaveProperty('results');

      // The same failure in a run that does not ask first.
      const straight = flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach('Each', 'each', {
          ...each((item) =>
            flowChart(
              'In',
              () => {
                if (item.name === 'b') throw new TypeError('b broke');
              },
              'ask',
            ).build(),
          ),
          failFast: true,
        })
        .catchError({ into: 'kept' })
        .build();
      const direct = await finish(straight, mode);
      expect(state.kept).toEqual(direct.state.kept);
    });
  });

  it.each([true, false])('an item can give a part of its state back (asks: %s)', async (asks) => {
    const chart = flowChart(
      'A',
      set('items', () => ITEMS),
      'a',
    )
      .addParallelForEach(
        'Each',
        'each',
        each((item) =>
          flowChart(
            'In',
            set('who', () => ({ name: item.name })),
            'in',
          )
            .addPausableFunction(
              'Ask',
              {
                execute: () => (asks && item.asks ? { question: `${item.name}?` } : undefined),
                resume: (s: S, by: unknown) => {
                  (s.who as S).by = by;
                },
              },
              'ask',
            )
            .addFunction('Out', (s: S) => s.who, 'out')
            .build(),
        ),
      )
      .build();
    const { questions, state } = await finish(chart, mode);
    expect(questions).toEqual(asks ? ['b?', 'd?'] : []);
    const by = asks && { by: 'maya' };
    expect(state.results).toEqual([{ name: 'a' }, { name: 'b', ...by }, { name: 'c' }, { name: 'd', ...by }]);
  });

  it('the resumed run shows the items and tells once that the step ran, as a run does', async () => {
    const chart = flowChart(
      'A',
      set('items', () => ITEMS),
      'a',
    )
      .addParallelForEach(
        'Each',
        'each',
        each((item) => itemChart('returns', item)),
      )
      .build();
    const { checkpoint, resume, executor } = await paused(chart);
    const executed: string[] = [];
    executor.attachFlowRecorder({
      id: 'executed',
      onStageExecuted: ({ stageName, stageType }) => {
        if (stageName === 'Each') executed.push(stageType ?? '');
      },
    });
    await resume(checkpoint);
    await resume(executor.getCheckpoint()!);
    expect(executed).toEqual(['fork']);
    const shown = executor.getRuntimeStructure()!.next!.children!.map(({ id }) => id);
    expect(shown).toEqual(['each~0', 'each~1', 'each~2', 'each~3']);
  });

  it.each(['ends', 'fails'] as const)('a step after it asks: nothing of the step that %s is kept', async (how) => {
    const chart = flowChart(
      'A',
      set('items', () => ITEMS),
      'a',
    )
      .addParallelForEach('Each', 'each', {
        ...each((item) =>
          flowChart('In', noop, 'in')
            .addPausableFunction(
              'Ask',
              {
                execute: () => (item.name === 'b' ? { question: 'b?' } : undefined),
                resume: () => {
                  if (how === 'fails') throw new Error('b broke');
                },
              },
              'ask',
            )
            .build(),
        ),
        failFast: true,
      })
      .catchError({ into: 'kept' })
      .addPausableFunction('Last', { execute: () => ({ question: 'last?' }), resume: set('last', () => true) }, 'last')
      .build();
    const { resume, executor, state } = await paused(chart);
    await resume();
    const next = executor.getCheckpoint()!;
    expect(next.pauseData).toEqual({ question: 'last?' });
    expect(next).not.toHaveProperty('settledFanOuts');
    await resume(next);
    expect(state()).toMatchObject({ last: true, ...(how === 'fails' ? { kept: { message: 'b broke' } } : {}) });
  });

  describe('an item whose result cannot be stored', () => {
    const gives = (item: Item) =>
      flowChart('In', noop, 'in')
        .addPausableFunction(
          'Ask',
          {
            execute: () => (item.asks ? { question: `${item.name}?` } : undefined),
            resume: () => (item.name === 'b' ? noop : 1) as never,
          },
          'ask',
        )
        .addFunction('Out', () => (item.name === 'b' ? noop : undefined) as never, 'out')
        .build();
    const chart = (asked: string[], kept?: string) => {
      const step = flowChart(
        'A',
        set('items', () => ITEMS.map(({ name }) => ({ name, asks: asked.includes(name) }))),
        'a',
      ).addParallelForEach('Each', 'each', each(gives));
      return (kept ? step.catchError({ into: kept }) : step)
        .addFunction(
          'End',
          set('end', () => true),
          'end',
        )
        .build();
    };

    it('fails the step at once, so nobody is asked for nothing', async () => {
      const straight = await finish(chart([]), mode).catch((error: Error) => error);
      expect(straight).toBeInstanceOf(Error);
      const executor = new FlowChartExecutor(chart(['d']));
      await expect(executor.run()).rejects.toThrow((straight as Error).message);
      expect(executor.getCheckpoint()).toBeUndefined();
    });

    it('fails the step when it comes after the answer, and the other items are not asked', async () => {
      const straight = await finish(chart([]), mode).catch((error: Error) => error);
      const { resume } = await paused(chart(['b', 'd']));
      await expect(resume()).rejects.toThrow((straight as Error).message);
    });

    it.each([[[]], [['d']], [['b', 'd']]])(
      'is not kept by the step, as in a run that never paused (asked: %j)',
      async (asked) => {
        await expect(finish(chart(asked, 'kept'), mode)).rejects.toThrow('could not be cloned');
      },
    );
  });

  describe('a checkpoint that does not fit is refused, and nothing runs', () => {
    type Edit = (checkpoint: any) => void;
    it.each<[string, Edit, RegExp]>([
      ['of 16.0.0, without the items', (c) => delete c.settledFanOuts, /does not hold the items of 'each'.*Run the/],
      ['without the half that waits', (c) => delete c.settledFanOuts[0].batch, /does not hold the items of 'each'/],
      ['without the asked item', (c) => c.settledFanOuts[0].batch.items.shift(), /does not hold item 1 of 'each'/],
      ['without a waiting item', (c) => c.settledFanOuts[0].batch.items.pop(), /does not hold item 3 of 'each'/],
      ['without a finished item', (c) => c.settledFanOuts[0].branches.pop(), /what became of each of the 4 items/],
      ['with a place that no item has', (c) => (c.settledFanOuts[0].branches[0].id = 'each~9'), /what became of each/],
      ['without a waiting question', (c) => delete c.pendingPauses, /what became of each of the 4 items/],
      ['with another count', (c) => (c.settledFanOuts[0].batch.count = 5), /what became of each of the 5 items/],
      [
        'with an item that waits and has finished',
        (c) => c.settledFanOuts[0].branches.push({ id: 'each~1', isError: false }),
        /what became of each of the 4 items/,
      ],
      [
        'whose count is no number',
        (c) => (c.settledFanOuts[0].batch.count = '4'),
        /^Invalid checkpoint: settledFanOuts/,
      ],
      ['whose items are no list', (c) => (c.settledFanOuts[0].batch.items = {}), /^Invalid checkpoint: settledFanOuts/],
      [
        'with an item without a place',
        (c) => delete c.settledFanOuts[0].batch.items[0].index,
        /^Invalid checkpoint: settledFanOuts/,
      ],
      ['with an item of another step', (c) => (c.subflowPath[0] = 'other~1'), /Cannot resume: /],
    ])('%s', async (_what, edit, message) => {
      const ran: string[] = [];
      const chart = flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach(
          'Each',
          'each',
          each((item) => itemChart('returns', item, ran)),
        )
        .build();
      const { checkpoint, resume, executor, state } = await paused(chart);
      const edited = structuredClone(checkpoint);
      edit(edited);
      await expect(resume(edited)).rejects.toThrow(message);

      // The question is still open.
      await resume();
      await resume(executor.getCheckpoint()!);
      expect(lines(state())).toBe('a?! b? maya! c?! d? maya!');
      expect(ran).toHaveLength(4);
    });
  });

  it('a fork around the step whose finished branches are missing is refused', async () => {
    const steps = flowChart('In', noop, 'in')
      .addParallelForEach('Each', 'each', { ...each((item) => itemChart('returns', item)), items: () => ITEMS })
      .build();
    const chart = flowChart('A', noop, 'a')
      .addListOfFunction([
        { id: 'left', name: 'Left', fn: noop },
        { id: 'right', name: 'Right', fn: noop },
      ])
      .build();
    // By hand: the builder makes no branch of two steps, a caller can.
    chart.root.children![0].next = steps.root.next;
    const { checkpoint, resume } = await paused(chart);
    const edited = structuredClone(checkpoint) as any;
    edited.settledFanOuts = edited.settledFanOuts.filter((saved: { batch?: unknown }) => saved.batch);
    expect(edited.settledFanOuts).toHaveLength(checkpoint.settledFanOuts!.length - 1);
    await expect(resume(edited)).rejects.toThrow("what the finished branches of 'a' gave");
    await resume();
  });

  it('a `branch` that throws refuses the resume, and the question stays open', async () => {
    const branch = vi.fn((item: Item) => itemChart('returns', item));
    const { resume, executor, state } = await paused(
      flowChart(
        'A',
        set('items', () => ITEMS),
        'a',
      )
        .addParallelForEach('Each', 'each', each(branch))
        .build(),
    );
    branch.mockImplementationOnce(() => {
      throw new Error('no template');
    });
    await expect(resume()).rejects.toThrow('no template');
    await resume();
    await resume(executor.getCheckpoint()!);
    expect(lines(state())).toBe('a?! b? maya! c?! d? maya!');
  });

  it('a `branch` that cancels the resume: the run does not start, and the question stays open', async () => {
    const cancel = new AbortController();
    let made = 0;
    const chart = flowChart('A', noop, 'a')
      .addParallelForEach('Each', 'each', {
        ...each((item) => {
          if (++made === 5) cancel.abort(new Error('not now'));
          return itemChart('returns', item);
        }),
        items: () => ITEMS,
      })
      .build();
    const { checkpoint, resume, executor } = await paused(chart);
    const heard = vi.fn();
    executor.attachFlowRecorder({ id: 'heard', onResume: heard, onRunStart: heard, onRunFailed: heard });
    const stored = mode === 'same' ? checkpoint : JSON.parse(JSON.stringify(checkpoint));
    await expect(executor.resume(stored, 'maya', { signal: cancel.signal })).rejects.toThrow(/^not now$/);
    expect(heard).not.toHaveBeenCalled();

    await resume();
    await resume(executor.getCheckpoint()!);
    expect(executor.isPaused()).toBe(false);
  });

  it('a hidden item and its hidden result stay hidden in what the resumed run serves', async () => {
    const chart = flowChart(
      'A',
      set('secrets', () => ITEMS),
      'a',
    )
      .addParallelForEach('Each', 'each', {
        ...each((item) => itemChart('returns', item)),
        items: (s: S) => s.secrets as Item[],
      })
      .build();
    const policy = { keys: ['secrets'] };
    const first = new FlowChartExecutor(chart);
    first.setRedactionPolicy(policy);
    await first.run();
    let checkpoint: FlowchartCheckpoint = JSON.parse(JSON.stringify(first.getCheckpoint()));
    let executor = first;
    for (let i = 0; i < 2; i++) {
      if (mode === 'cross') executor = new FlowChartExecutor(chart);
      executor.setRedactionPolicy(policy);
      await executor.resume(checkpoint, 'maya');
      checkpoint = JSON.parse(JSON.stringify(executor.getCheckpoint() ?? null));
    }
    const { commitLog, sharedState } = executor.getSnapshot({ redact: true });
    expect(sharedState.results).toBe('REDACTED');
    expect(JSON.stringify(commitLog)).not.toMatch(/maya|a\?/);
    expect(lines(executor.getSnapshot().sharedState)).toBe('a?! b? maya! c?! d? maya!');
  });
});

it('two resumes of one chart at once do not share the charts of their items', async () => {
  const chart = flowChart(
    'A',
    set('items', () => ITEMS),
    'a',
  )
    .addParallelForEach(
      'Each',
      'each',
      each((item) => itemChart('returns', item)),
    )
    .build();
  const first = new FlowChartExecutor(chart);
  await first.run();
  const checkpoint = first.getCheckpoint()!;
  const answers = ['maya', 'noor'];
  const states = await Promise.all(
    answers.map(async (answer) => {
      const executor = new FlowChartExecutor(chart);
      await executor.resume(structuredClone(checkpoint), answer);
      await executor.resume(executor.getCheckpoint()!, answer);
      return lines(executor.getSnapshot().sharedState);
    }),
  );
  expect(states).toEqual(['a?! b? maya! c?! d? maya!', 'a?! b? noor! c?! d? noor!']);
  expect(chart.subflows ?? {}).toEqual({});
});
