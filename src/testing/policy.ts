import type { RunScenarioOptions } from './types.js';

export const PAUSE_LIMITATIONS = {
  'lazy-subflow-pause': 'native-lazy-subflow-resume-unavailable',
  'parallel-for-each-pause': 'native-parallel-for-each-resume-unavailable',
  'parallel-stage-namespace': 'native-parallel-stage-namespace-differs',
  'resumed-fanout-failure-containment': 'native-resumed-fanout-containment-differs',
} as const;

export class ScenarioUnavailableError extends Error {
  readonly code = 'scenario-unavailable';
  constructor(readonly reason: string) {
    super('Scenario unavailable: ' + reason);
    this.name = 'ScenarioUnavailableError';
  }
}
export function admitScenario<T extends RunScenarioOptions>(input: T): Readonly<T> {
  const options = { ...input };
  if (options.limitation !== undefined) {
    throw new ScenarioUnavailableError(PAUSE_LIMITATIONS[options.limitation] ?? 'unknown-native-limitation');
  }
  if (
    !['same', 'cross', 'direct'].includes(options.mode) ||
    !Number.isSafeInteger(options.maxPauses) ||
    options.maxPauses < 0 ||
    typeof options.fresh !== 'function' ||
    typeof options.answer !== 'function' ||
    typeof options.acceptPause !== 'function'
  )
    throw new ScenarioUnavailableError('undeclared-or-unbounded-scenario');
  return options;
}
