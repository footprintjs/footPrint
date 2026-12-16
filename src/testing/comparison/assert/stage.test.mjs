import { expect, it } from 'vitest';
import { comparePauseResume } from '../../../testing.ts';
import { scenario } from '../../scenario/fixture.mjs';

it('invokes the real equality assertion and preserves its mismatch', async () => {
  const mismatch = new Error('business mismatch');
  let checks = 0;
  await expect(
    comparePauseResume(
      scenario({
        assertEqual() {
          checks++;
          throw mismatch;
        },
      }),
    ),
  ).rejects.toBe(mismatch);
  expect(checks).toBe(1);
});
