import { expect, it } from 'vitest';
import { comparePauseResume } from '../testing.ts';
import { scenario, chart } from './scenario/fixture.mjs';
import { flowChart, FlowChartExecutor } from '../index.js';

it('waits for each declared async port to settle before consuming its result', async () => {
  const events = [];
  const result = await comparePauseResume(
    scenario({
      async onController() {
        await Promise.resolve();
        events.push('configured');
      },
      async fresh(mode) {
        await Promise.resolve();
        events.push('factory-' + mode);
        return { executor: new FlowChartExecutor(chart(mode)) };
      },
      async acceptPause(_checkpoint, n) {
        await Promise.resolve();
        events.push('admit-' + n);
        return true;
      },
      async answer(n) {
        await Promise.resolve();
        events.push('answer-' + n);
        return n;
      },
      async observe(snapshot) {
        await Promise.resolve();
        return snapshot.sharedState;
      },
      async assertEqual(actual, expected) {
        await Promise.resolve();
        expect(actual).toEqual(expected);
      },
    }),
  );
  expect(result.run.state.answers).toEqual([1, 2]);
  expect(events[0]).toBe('configured');
  expect(events.indexOf('admit-1')).toBeLessThan(events.indexOf('answer-1'));
  expect(events.indexOf('admit-2')).toBeLessThan(events.indexOf('answer-2'));
});
it('does not treat an asynchronously refused pause as a truthy permission', async () => {
  let answers = 0;
  await expect(
    comparePauseResume(
      scenario({
        async acceptPause() {
          await Promise.resolve();
          return false;
        },
        answer() {
          answers++;
          return true;
        },
      }),
    ),
  ).rejects.toMatchObject({ reason: 'undeclared-pause-occurrence' });
  expect(answers).toBe(0);
});
it('compares the resolved business observation rather than two promise objects', async () => {
  let observations = 0;
  await comparePauseResume(
    scenario({
      async observe(snapshot) {
        observations++;
        await Promise.resolve();
        return snapshot.sharedState;
      },
      assertEqual(actual, expected) {
        expect(actual.count).toBe(2);
        expect(actual).toEqual(expected);
      },
    }),
  );
  expect(observations).toBe(2);
});

it('a rejected async controller setup performs no subject work', async () => {
  const original = new Error('configuration unavailable');
  let factories = 0;
  await expect(
    comparePauseResume(
      scenario({
        async onController() {
          await Promise.resolve();
          throw original;
        },
        fresh() {
          factories++;
          throw new Error('must not start');
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(factories).toBe(0);
});
it('an async observation rejection remains the original unknown read outcome', async () => {
  const original = new Error('read unavailable');
  await expect(
    comparePauseResume(
      scenario({
        async observe() {
          await Promise.resolve();
          throw original;
        },
      }),
    ),
  ).rejects.toBe(original);
});
it.each(['same', 'cross'])('passes declared native resume cancellation unchanged (%s)', async (mode) => {
  const controller = new AbortController();
  const original = new Error('cancelled resume');
  let resumed = 0;
  const fresh = (arm) => ({
    executor: new FlowChartExecutor(
      cancellationChart(arm, () => {
        resumed++;
      }),
    ),
  });
  await expect(
    comparePauseResume(
      scenario({
        mode,
        fresh,
        async resumeOptions() {
          await Promise.resolve();
          controller.abort(original);
          return { signal: controller.signal };
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(resumed).toBe(0);
});

function cancellationChart(mode, onResume) {
  return flowChart(
    'Seed',
    (s) => {
      s.answer = null;
    },
    'seed',
  )
    .addPausableFunction(
      'Ask',
      {
        execute: (s) => {
          if (mode === 'pause') return { question: 'q' };
          s.answer = true;
        },
        resume: (s, value) => {
          onResume();
          s.answer = value;
        },
      },
      'ask',
    )
    .build();
}
