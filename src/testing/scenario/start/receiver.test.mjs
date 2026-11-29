import { expect, it } from 'vitest';
import { admitScenario } from '../../policy.ts';
import { startStage } from './stage.ts';

it('never lends the admitted declaration to an async factory method', async () => {
  let receiver,
    runs = 0;
  const subject = {
    async run() {
      runs++;
    },
  };
  const input = {
    mode: 'same',
    maxPauses: 0,
    answer: () => true,
    acceptPause: () => true,
    async fresh() {
      await Promise.resolve();
      receiver = this;
      if (this) this.maxPauses = 1;
      return { executor: subject };
    },
  };
  const context = {
    options: admitScenario(input),
    freshExecutor: (arm) => arm.executor,
    pauses: 0,
    checkpoints: [],
    legs: [],
  };
  await startStage(context)();
  expect(receiver).toBeUndefined();
  expect(context.options.maxPauses).toBe(0);
  expect(input.maxPauses).toBe(0);
  expect(runs).toBe(1);
});
it('preserves a factory method rejection without a subject run', async () => {
  const error = new Error('factory rejected');
  let runs = 0;
  const input = {
    mode: 'same',
    maxPauses: 0,
    answer: () => true,
    acceptPause: () => true,
    async fresh() {
      await Promise.resolve();
      throw error;
    },
  };
  const context = {
    options: admitScenario(input),
    freshExecutor: () => {
      runs++;
    },
    pauses: 0,
    checkpoints: [],
    legs: [],
  };
  await expect(startStage(context)()).rejects.toBe(error);
  expect(runs).toBe(0);
});
