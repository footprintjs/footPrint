import { expect, it } from 'vitest';
import { comparePauseResume } from '../testing.ts';
import { scenario } from './scenario/fixture.mjs';
it.each([true, false])('refuses a boolean comparator return (%s), which is not a throwing assertion', async (value) => {
  await expect(comparePauseResume(scenario({ assertEqual: () => value }))).rejects.toMatchObject({
    reason: 'boolean-comparator-is-not-an-assertion',
  });
});

it('awaits an async assertion and propagates its exact later rejection', async () => {
  const original = new Error('async mismatch');
  let calls = 0;
  await expect(
    comparePauseResume(
      scenario({
        async assertEqual() {
          calls++;
          await Promise.resolve();
          throw original;
        },
      }),
    ),
  ).rejects.toBe(original);
  expect(calls).toBe(1);
});
