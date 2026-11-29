import { expect, it } from 'vitest';
import { comparePauseResume, runScenario } from '../../../testing.ts';
import { flowChart, FlowChartExecutor } from '../../../index.js';
import { scenario } from '../fixture.mjs';

it('a pause cap is an unavailable scenario, never a truncated parity pass', async () => {
  let answers = 0;
  await expect(
    comparePauseResume(
      scenario({
        maxPauses: 0,
        answer() {
          answers++;
        },
      }),
    ),
  ).rejects.toMatchObject({ reason: 'declared-pause-limit-reached' });
  expect(answers).toBe(0);
});
it('rejects an undeclared real pause before supplying an answer', async () => {
  let answers = 0;
  await expect(
    comparePauseResume(
      scenario({
        acceptPause: () => false,
        answer() {
          answers++;
        },
      }),
    ),
  ).rejects.toMatchObject({ reason: 'undeclared-pause-occurrence' });
  expect(answers).toBe(0);
});

it('a real zero-pause scenario needs no answer budget', async () => {
  let answers = 0;
  const result = await runScenario(
    scenario({
      fresh: () => ({
        executor: new FlowChartExecutor(
          flowChart(
            'Only',
            (s) => {
              s.value = 0;
            },
            'only',
          ).build(),
        ),
      }),
      maxPauses: 0,
      answer() {
        answers++;
      },
    }),
  );
  expect(result.pauses).toBe(0);
  expect(answers).toBe(0);
  expect(result.state.value).toBe(0);
});
