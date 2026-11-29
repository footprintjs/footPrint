import type { FlowChartExecutor } from '../../index.js';
import type { PauseResumeScenario, ResumeMode, ScenarioRun } from '../types.js';

export interface ComparisonContext<T> {
  scenario: Omit<PauseResumeScenario<T>, 'mode' | 'maxPauses'>;
  readonly mode: ResumeMode;
  readonly maxPauses: number;
  seen: WeakSet<FlowChartExecutor>;
  runs: Partial<Record<'direct' | 'pause', ScenarioRun>>;
  reference?: Awaited<T>;
  failure?: { error: unknown };
}
export interface ComparisonState {
  asserted: boolean;
}
