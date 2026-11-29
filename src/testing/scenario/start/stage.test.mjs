import { expect, it } from 'vitest';
import { comparePauseResume } from '../../../testing.ts';
import { scenario } from '../fixture.mjs';
import { flowChart, FlowChartExecutor } from '../../../index.js';

it('preserves an original subject error rather than relabeling or retrying it', async () => {
  const original = new Error('subject failed');
  let calls = 0;
  const spec = scenario({
    fresh() {
      calls++;
      throw original;
    },
  });
  await expect(comparePauseResume(spec)).rejects.toBe(original);
  expect(calls).toBe(1);
});

it('keeps writes committed by a failing native stage and preserves its original rejection', async () => {
  const original = new Error('native stage failed');
  let calls = 0;
  let executor;
  await expect(
    comparePauseResume(
      scenario({
        fresh() {
          calls++;
          executor = new FlowChartExecutor(
            flowChart(
              'Write then fail',
              (s) => {
                s.before = true;
                throw original;
              },
              'fail',
            ).build(),
          );
          return { executor };
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(executor.getSnapshot().sharedState.before).toBe(true);
  expect(calls).toBe(1);
});

it('passes a real abort signal through without a timer, retry or second arm', async () => {
  const controller = new AbortController();
  const original = new Error('cancelled');
  let entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  let release;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const result = comparePauseResume(
    scenario({
      fresh() {
        calls++;
        const executor = new FlowChartExecutor(
          flowChart(
            'Pending',
            async () => {
              entered();
              await pending;
            },
            'pending',
          ).build(),
        );
        return { executor, options: { signal: controller.signal } };
      },
    }),
  );
  await started;
  controller.abort(original);
  release();
  await expect(result).rejects.toBe(original);
  expect(calls).toBe(1);
});
