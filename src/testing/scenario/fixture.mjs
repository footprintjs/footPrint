import { expect } from 'vitest';
import { decide, flowChart, FlowChartExecutor } from '../../index.js';

export function chart(mode, rounds = 2) {
  const answer = (s, value) => {
    s.answers = [...s.answers, value];
  };
  return flowChart(
    'Seed',
    (s) => {
      s.count = 0;
      s.answers = [];
    },
    'seed',
  )
    .addFunction(
      'Head',
      (s) => {
        s.count += 1;
      },
      'head',
    )
    .addPausableFunction(
      'Ask',
      {
        execute: (s) => {
          if (mode === 'pause') return { round: s.count };
          answer(s, s.count);
        },
        resume: answer,
      },
      'ask',
    )
    .addDeciderFunction(
      'Route',
      (s) => decide(s, [{ when: (v) => v.count < rounds, then: 'again', label: 'More declared rounds' }], 'done'),
      'route',
    )
    .addFunctionBranch('again', 'Again', () => undefined, 'again', { loopTo: 'head' })
    .addFunctionBranch('done', 'Done', () => undefined)
    .end()
    .build();
}
export function scenario(extra = {}) {
  return {
    fresh: (mode) => ({ executor: new FlowChartExecutor(chart(mode)) }),
    mode: 'cross',
    maxPauses: 2,
    answer: (n) => n,
    acceptPause: (checkpoint) => checkpoint.pausedStageId === 'ask',
    observe: (snapshot) => snapshot.sharedState,
    assertEqual: (actual, expected) => expect(actual).toEqual(expected),
    ...extra,
  };
}
