import { expect, it } from 'vitest';
import { comparePauseResume } from '../../../testing.ts';
import { scenario, chart } from '../../scenario/fixture.mjs';
import { FlowChartExecutor } from '../../../index.js';

it('starts independent reference/paused arms and rebuilds each cross-executor leg', async () => {
  let calls = 0;
  const result = await comparePauseResume(
    scenario({
      fresh(mode) {
        calls++;
        return { executor: new FlowChartExecutor(chart(mode)) };
      },
    }),
  );
  expect(calls).toBe(4);
  expect(result.run.state).toMatchObject({ count: 2, answers: [1, 2] });
  expect(result.run.pauses).toBe(2);
});
it('refuses a reused executor before re-running another arm on it', async () => {
  const executor = new FlowChartExecutor(chart('direct'));
  await expect(comparePauseResume(scenario({ fresh: () => ({ executor }) }))).rejects.toMatchObject({
    reason: 'factory-reused-executor',
  });
});
