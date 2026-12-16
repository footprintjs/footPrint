import { guardPort } from './call.js';
import { ScenarioUnavailableError } from './policy.js';

/** Await the caller's actual assertion; its success return may be a matcher object. */
export async function assertObserved<T>(
  assertion: (actual: T, expected: T) => unknown,
  actual: T,
  expected: T,
): Promise<void> {
  const result = await guardPort(assertion, actual, expected);
  if (typeof result === 'boolean') throw new ScenarioUnavailableError('boolean-comparator-is-not-an-assertion');
}
