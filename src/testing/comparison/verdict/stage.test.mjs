import { expect, it } from 'vitest';
import { comparePauseResume } from '../../../testing.ts';
import { scenario } from '../../scenario/fixture.mjs';
it('keeps a falsy rejection and an inspectable metadata record', async () => {
  let controller;
  await expect(
    comparePauseResume(
      scenario({
        onController(value) {
          controller = value;
        },
        assertEqual() {
          throw undefined;
        },
      }),
    ),
  ).rejects.toBeUndefined();
  expect(controller.getSnapshot().sharedState.asserted).toBe(false);
});
