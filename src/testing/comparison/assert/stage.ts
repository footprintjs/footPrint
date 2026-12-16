import { assertObserved } from '../../assertion.js';
import { guardPort } from '../../call.js';
import { ScenarioUnavailableError } from '../../policy.js';
import type { ComparisonContext, ComparisonState } from '../context.js';

export function assertionStage<T>(context: ComparisonContext<T>) {
  return async (scope: ComparisonState) => {
    try {
      if (context.runs.pause!.pauses === 0) throw new ScenarioUnavailableError('pause-resume-not-witnessed');
      const reference = await guardPort(context.scenario.observe, context.runs.direct!.snapshot);
      context.reference = reference;
      const actual = await guardPort(context.scenario.observe, context.runs.pause!.snapshot);
      await assertObserved(context.scenario.assertEqual, actual, reference);
      scope.asserted = true;
    } catch (error) {
      context.failure = { error };
      scope.asserted = false;
    }
  };
}
