import { expect, it } from 'vitest';
import { runScenario } from '../testing.ts';

it.each([
  ['lazy-subflow-pause', 'native-lazy-subflow-resume-unavailable'],
  ['parallel-for-each-pause', 'native-parallel-for-each-resume-unavailable'],
  ['parallel-stage-namespace', 'native-parallel-stage-namespace-differs'],
  ['resumed-fanout-failure-containment', 'native-resumed-fanout-containment-differs'],
])('names the declared %s limitation without running a misleading parity arm', async (limitation, reason) => {
  let calls = 0;
  await expect(
    runScenario({
      limitation,
      mode: 'cross',
      maxPauses: 1,
      answer: () => true,
      acceptPause: () => true,
      fresh() {
        calls++;
        throw new Error('must not run');
      },
    }),
  ).rejects.toMatchObject({ code: 'scenario-unavailable', reason });
  expect(calls).toBe(0);
});
import { flowChart, FlowChartExecutor } from '../index.js';

it.each(['same', 'cross'])('keeps the actual parallel-for-each native limitation pinned (%s)', async (mode) => {
  const ask = () =>
    flowChart('Seed', () => undefined, 'seed')
      .addPausableFunction(
        'Ask',
        {
          execute: () => ({ question: 'q' }),
          resume: (s, answer) => {
            s.answer = answer;
          },
        },
        'ask',
      )
      .build();
  const chart = flowChart('Seed', () => undefined, 'seed')
    .addParallelForEach('Each', 'each', {
      items: () => ['one'],
      branch: ask,
      maxBranches: 1,
      into: 'results',
    })
    .build();
  const first = new FlowChartExecutor(chart);
  await first.run();
  const checkpoint = JSON.parse(JSON.stringify(first.getCheckpoint()));
  const executor = mode === 'same' ? first : new FlowChartExecutor(chart);
  await expect(executor.resume(checkpoint, true)).rejects.toThrow(/Cannot resume: stage .*not found/);
});
