import { expect, it } from 'vitest';
import { admitScenario } from './policy.ts';

it('captures admitted mode and pause bound before an async factory can change the declaration', async () => {
  const options = {
    mode: 'same',
    maxPauses: 0,
    acceptPause: () => true,
    answer: () => true,
    async fresh() {
      await Promise.resolve();
      options.mode = 'cross';
      options.maxPauses = 1;
      return { executor: {} };
    },
  };
  const admitted = admitScenario(options);
  await options.fresh();
  expect(admitted.mode).toBe('same');
  expect(admitted.maxPauses).toBe(0);
  expect(options.mode).toBe('cross');
  expect(options.maxPauses).toBe(1);
});

it('keeps the admitted zero bound and valid direct declarations distinct', () => {
  expect(
    admitScenario({
      mode: 'direct',
      maxPauses: 0,
      fresh: () => ({ executor: {} }),
      answer: () => true,
      acceptPause: () => true,
    }),
  ).toMatchObject({ mode: 'direct', maxPauses: 0 });
});
