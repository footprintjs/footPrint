import type { RunScenarioOptions } from './types.js';

export class ScenarioUnavailableError extends Error {
  readonly code = 'scenario-unavailable';
  constructor(readonly reason: string) {
    super('Scenario unavailable: ' + reason);
    this.name = 'ScenarioUnavailableError';
  }
}
export function admitScenario<T extends RunScenarioOptions>(input: T): Readonly<T> {
  const options = { ...input };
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
