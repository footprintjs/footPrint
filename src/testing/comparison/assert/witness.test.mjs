import { expect, it } from 'vitest';
import { assertionStage } from './stage.ts';
function comparison(pauses) {
  const calls = [];
  return {
    calls,
    scope: { asserted: false },
    context: {
      scenario: {
        observe: (s) => {
          calls.push('observe');
          return s.sharedState.value;
        },
        assertEqual: (a, b) => {
          calls.push('assert');
          expect(a).toBe(b);
        },
      },
      runs: {
        direct: { snapshot: { sharedState: { value: 3 } } },
        pause: { pauses, snapshot: { sharedState: { value: 3 } } },
      },
    },
  };
}
it('refuses parity without a witnessed pause and completed resume, before observation', async () => {
  const { context, scope, calls } = comparison(0);
  await assertionStage(context)(scope);
  expect(scope.asserted).toBe(false);
  expect(context.failure.error).toMatchObject({ code: 'scenario-unavailable', reason: 'pause-resume-not-witnessed' });
  expect(calls).toEqual([]);
});
it('asserts the selected observations after the resumed arm completed', async () => {
  const { context, scope, calls } = comparison(1);
  await assertionStage(context)(scope);
  expect(scope.asserted).toBe(true);
  expect(calls).toEqual(['observe', 'observe', 'assert']);
});

it('does not expose the declaration as the receiver of observation methods', async () => {
  const { context, scope } = comparison(1);
  const receivers = [];
  context.scenario.maxPauses = 0;
  context.scenario.observe = async function (snapshot) {
    await Promise.resolve();
    receivers.push(this);
    if (this) this.maxPauses = 1;
    return snapshot.sharedState.value;
  };
  await assertionStage(context)(scope);
  expect(scope.asserted).toBe(true);
  expect(receivers).toEqual([undefined, undefined]);
  expect(context.scenario.maxPauses).toBe(0);
});
