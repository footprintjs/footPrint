import { expect, it } from 'vitest';
import { comparePauseResume } from '../../../testing.ts';
import { scenario, chart } from '../fixture.mjs';
import { FlowChartExecutor } from '../../../index.js';

it.each(['same', 'cross'])('answers each actual pause on the %s path', async (mode) => {
  const { run } = await comparePauseResume(scenario({ mode }));
  expect(run.state.answers).toEqual([1, 2]);
  expect(run.checkpoints).toHaveLength(2);
  expect(run.legs).toHaveLength(3);
});
it('keeps an answer-source failure original and supplies it only once', async () => {
  const original = new Error('answer unavailable');
  let calls = 0;
  await expect(
    comparePauseResume(
      scenario({
        answer() {
          calls++;
          throw original;
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(calls).toBe(1);
});

it.each([2, 20])('records exactly the declared N=%s pause answers, with no hidden attempts', async (rounds) => {
  let answers = 0;
  let factories = 0;
  const { run } = await comparePauseResume(
    scenario({
      fresh(mode) {
        factories++;
        return { executor: new FlowChartExecutor(chart(mode, rounds)) };
      },
      maxPauses: rounds,
      answer(n) {
        answers++;
        return n;
      },
      collectLegs: false,
    }),
  );
  expect({ answers, pauses: run.pauses, factories }).toEqual({
    answers: rounds,
    pauses: rounds,
    factories: rounds + 2,
  });
});
