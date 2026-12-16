import { decide } from '../../../index.js';
import type { ComparisonContext, ComparisonState } from '../context.js';

export function verdictStage(scope: ComparisonState) {
  return decide(scope, [{ when: { asserted: { eq: true } }, then: 'checked', label: 'Caller assertion completed' }], {
    branch: 'unverified',
    label: 'Observation or assertion did not establish equality',
  });
}
export function propagateOriginal<T>(context: ComparisonContext<T>) {
  return () => {
    throw context.failure!.error;
  };
}
