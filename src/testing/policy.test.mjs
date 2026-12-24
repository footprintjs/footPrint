import { describe, expect, it } from 'vitest';
import { flowChart, FlowChartExecutor, interrupt } from '../index.js';
import { comparePauseResume } from '../testing.ts';

const noop = () => undefined;
/** What the step that asks does: it keeps the answer. `direct`: the answer is there already. */
const ask = (mode) => (s) => {
  s.answer = mode === 'direct' ? 'yes' : interrupt(s, { question: 'q' });
};
const child = (mode) => flowChart('In', noop, 'in').addFunction('Ask', ask(mode), 'ask').build();
const bringBack = { outputMapper: (out) => ({ answer: out.answer }) };

/** The four places that an older version of the kit named as impossible, each with a step after the question. */
const places = {
  'in a lazy sub-flow': (mode) =>
    flowChart('Seed', noop, 'seed').addLazySubFlowChartNext('lazy', async () => child(mode), 'Lazy', bringBack),
  'in an item of a per-item step': (mode) =>
    flowChart('Seed', noop, 'seed').addParallelForEach('Each', 'each', {
      items: () => ['one', 'two'],
      branch: () => child(mode),
      maxBranches: 2,
      into: 'results',
    }),
  'in a step of a parallel branch, which writes in a place of its own': (mode) =>
    flowChart('Seed', noop, 'seed').addListOfFunction([
      { id: 'asks', name: 'Asks', fn: ask(mode) },
      { id: 'beside', name: 'Beside', fn: noop },
    ]),
  'in a branch that fails after the answer': (mode) =>
    flowChart('Seed', noop, 'seed').addListOfFunction([
      {
        id: 'asks',
        name: 'Asks',
        fn: (s) => {
          ask(mode)(s);
          throw new Error('after the answer');
        },
      },
      { id: 'beside', name: 'Beside', fn: noop },
    ]),
};

describe.each(['same', 'cross'])('a question that can be resumed can be compared (%s)', (mode) => {
  it.each(Object.keys(places))('%s', async (place) => {
    const end = (s) => {
      s.end = 'reached';
    };
    const { run, reference } = await comparePauseResume({
      mode,
      maxPauses: 2,
      fresh: (arm) => ({ executor: new FlowChartExecutor(places[place](arm).addFunction('End', end, 'end').build()) }),
      answer: () => 'yes',
      acceptPause: () => true,
      observe: (snapshot) => snapshot.sharedState,
      assertEqual: (actual, expected) => expect(actual).toEqual(expected),
    });
    expect(run.pauses).toBeGreaterThan(0);
    expect(reference.end).toBe('reached');
    expect(JSON.stringify(reference)).toContain('"answer":"yes"');
  });
});
